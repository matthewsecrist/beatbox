import { expect, type Mock, test, vi } from 'vitest'

import type { SynthParams } from '../types.js'

import { setLowCpu } from '../playback_quality.js'
import { createSynth, DEFAULT_PARAMS } from './engine.js'
import { driftPattern } from './unison.js'

interface FakeNode {
  amount?: FakeParam
  buffer?: unknown
  connect(next: FakeNode | FakeParam): FakeNode | FakeParam
  curve?: Float32Array
  // A delay line's time (createDelay).
  delayTime?: FakeParam
  detune: FakeParam
  disconnect(): void
  frequency: FakeParam
  gain: FakeParam
  kind: string
  loop?: boolean
  offset: FakeParam
  onended?: () => void
  outputs: (FakeNode | FakeParam)[]
  oversample?: OverSampleType
  pan?: FakeParam
  Q: FakeParam
  start?: Mock<AudioScheduledSourceNode['start']>
  stop?: Mock<AudioScheduledSourceNode['stop']>
  type?: string
  warp?: FakeParam
}

interface FakeParam {
  cancelScheduledValues: Mock<AudioParam['cancelScheduledValues']>
  exponentialRampToValueAtTime: Mock<AudioParam['exponentialRampToValueAtTime']>
  linearRampToValueAtTime: Mock<AudioParam['linearRampToValueAtTime']>
  name: string
  setTargetAtTime: Mock<AudioParam['setTargetAtTime']>
  setValueAtTime: Mock<AudioParam['setValueAtTime']>
  value: number
}

// AudioContext stand-in that records what each node is connected to.
function fakeAudio() {
  const nodes: FakeNode[] = []
  const param = (name: string): FakeParam => ({
    cancelScheduledValues: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    name,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    value: 0
  })
  const node = (kind: string): FakeNode => {
    const n: FakeNode = {
      connect(next) {
        n.outputs.push(next)
        return next
      },
      detune: param(kind + '.detune'),
      disconnect() {
        n.outputs = []
      },
      frequency: param(kind + '.frequency'),
      gain: param(kind + '.gain'),
      kind,
      offset: param(kind + '.offset'),
      outputs: [],
      Q: param(kind + '.Q')
    }
    nodes.push(n)
    return n
  }
  const ctx = {
    audioWorklet: { addModule: vi.fn().mockResolvedValue(undefined) },
    createBiquadFilter: () => node('filter'),
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length)
    }),
    createBufferSource: () =>
      Object.assign(node('noise'), {
        buffer: null,
        loop: false,
        playbackRate: param('playbackRate'),
        start: vi.fn(),
        stop: vi.fn()
      }),
    createChannelMerger: () => node('merger'),
    createChannelSplitter: () => node('splitter'),
    createConstantSource: () => Object.assign(node('const'), { start: vi.fn(), stop: vi.fn() }),
    createConvolver: () => Object.assign(node('convolver'), { buffer: null }),
    createDelay: () => Object.assign(node('delay'), { delayTime: param('delay.delayTime') }),
    createGain: () => node('gain'),
    createOscillator: () => Object.assign(node('osc'), { start: vi.fn(), stop: vi.fn() }),
    createStereoPanner: () => Object.assign(node('stereo'), { pan: param('pan') }),
    createWaveShaper: () => node('shaper'),
    currentTime: 0,
    destination: {},
    sampleRate: 100
  }
  // `clock` is the same context, to move its time.
  class Worklet {
    constructor(_ctx: BaseAudioContext, name: string) {
      const pluck = node(
        name === 'beatbox-vocoder' ? 'vocoder' : name === 'beatbox-wavetable' ? 'table' : 'pluck'
      )
      pluck.warp = param('warp')
      pluck.amount = param('amount')
      Object.assign(this, pluck, {
        parameters: new Map([
          ['amount', pluck.amount],
          ['brightness', param('pluck.brightness')],
          ['decay', param('pluck.decay')],
          ['detune', pluck.detune],
          ['frequency', pluck.frequency],
          ['gate', pluck.offset],
          ['position', pluck.gain],
          ['warp', pluck.warp]
        ]),
        port: { close: vi.fn(), onmessage: null, postMessage: vi.fn() }
      })
    }
  }
  return { clock: ctx, ctx: ctx as unknown as BaseAudioContext, nodes, Worklet }
}

// Modulation oscillators feed a depth gain that drives AudioParams, not the audio path.
const modulationOscs = (nodes: FakeNode[]): FakeNode[] =>
  nodes.filter((node) => {
    const depth = node.outputs[0]
    return (
      node.kind === 'osc' &&
      depth &&
      'outputs' in depth &&
      depth.outputs.some((output) => 'name' in output)
    )
  })
const toneOscs = (nodes: FakeNode[]): FakeNode[] =>
  nodes.filter((node) => node.kind === 'osc' && !modulationOscs(nodes).includes(node))

function lfoDepth(nodes: FakeNode[], n: 1 | 2 = 1): FakeNode {
  const depth = modulationOscs(nodes)[n - 1]?.outputs[0]
  if (!depth || !('outputs' in depth)) throw new Error('LFO is not connected')
  return depth
}
const lfoTargets = (nodes: FakeNode[], n: 1 | 2 = 1): string[] =>
  lfoDepth(nodes, n).outputs.map((o) => ('name' in o ? o.name : o.kind))

function modulationAt(nodes: FakeNode[], target: FakeParam, t: number): number {
  return modulationOscs(nodes).reduce((sum, osc) => {
    const depth = osc.outputs[0]
    const start = osc.start?.mock.calls[0]?.[0]
    const stop = osc.stop?.mock.calls.at(-1)?.[0]
    if (
      !depth ||
      !('gain' in depth) ||
      !depth.outputs.includes(target) ||
      start === undefined ||
      t < start ||
      (stop !== undefined && t >= stop)
    )
      return sum
    return sum + Math.sin(2 * Math.PI * osc.frequency.value * (t - start)) * targetAt(depth.gain, t)
  }, 0)
}

// Model Web Audio's exponential target smoothing, then add a sine LFO's signal.
function targetAt(param: FakeParam, t: number): number {
  let value = param.value
  const calls = [
    ...param.setValueAtTime.mock.calls.map(([target, start]) => [target, start, 0] as const),
    ...param.setTargetAtTime.mock.calls
  ].sort((a, b) => a[1] - b[1])
  for (let i = 0; i < calls.length; i++) {
    const call = calls[i]
    if (!call) continue
    const [target, start, smoothing] = call
    if (start > t) break
    const end = Math.min(t, calls[i + 1]?.[1] ?? t)
    value =
      smoothing === 0 ? target : target + (value - target) * Math.exp(-(end - start) / smoothing)
  }
  return value
}

test.each([false, true])('held %s own sound enables LFO 2, retargets it and releases it', (own) => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ sub_level: 0.5 }, () => ctx)
  const key = own ? 'pad0:60' : 60
  synth.noteOn(60, undefined, key, own ? { sub_level: 0.5 } : null)
  const tones = toneOscs(nodes)
  const filter = voiceFilters(nodes)[0]
  if (!tones[0] || !tones[2] || !filter) throw new Error('missing voice')
  expect(modulationOscs(nodes)).toStrictEqual([]) // clean notes allocate no modulation nodes
  const edit = (p: Partial<SynthParams>) =>
    own ? synth.setOwnParams('pad0:', { sub_level: 0.5, ...p }) : synth.setParams(p)
  clock.currentTime = 1
  edit({ lfo2_depth: 30, lfo2_rate: 1 })
  const lfo = modulationOscs(nodes)[0]
  expect(modulationAt(nodes, tones[0].detune, 1)).toBe(0) // phase zero and faded from zero
  expect(modulationAt(nodes, tones[0].detune, 1.25)).toBeCloseTo(30)
  expect(modulationAt(nodes, tones[2].detune, 1.25)).toBeCloseTo(30) // sub follows pitch
  clock.currentTime = 1.5
  edit({ lfo2_depth: 1, lfo2_rate: 1, lfo2_target: 'filter' })
  expect(modulationAt(nodes, tones[0].detune, 1.75)).toBe(0)
  expect(modulationAt(nodes, filter.detune, 1.75)).toBeCloseTo(-1200)
  clock.currentTime = 2
  edit({ lfo2_depth: 0, lfo2_rate: 1, lfo2_target: 'filter' })
  expect(modulationAt(nodes, filter.detune, 2.25)).toBeCloseTo(0)
  expect(modulationOscs(nodes)).toStrictEqual([lfo]) // disabled LFO keeps its phase
  clock.currentTime = 2.5
  edit({ lfo2_depth: 1, lfo2_rate: 1, lfo2_target: 'amp' })
  const trem = nodes.find((node) => lfoDepth(nodes).outputs.includes(node.gain))
  if (!trem) throw new Error('missing tremolo')
  expect(targetAt(trem.gain, 2.75) + modulationAt(nodes, trem.gain, 2.75)).toBeCloseTo(0)
  synth.noteOff(key, 3)
  expect(modulationAt(nodes, trem.gain, 4.25)).toBe(0)
  tones[0].onended?.()
  expect(lfo?.outputs).toStrictEqual([])
})

test('retargeting filter modulation to amplitude never carries cents into the output gain', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ lfo1_depth: 2, lfo1_rate: 1 }, () => ctx)
  synth.noteOn(60)
  clock.currentTime = 0.25 // the filter LFO is at its positive peak
  synth.setParams({ lfo1_depth: 0.5, lfo1_target: 'amp' })
  const trem = nodes.find((node) => lfoDepth(nodes).outputs.includes(node.gain))
  if (!trem) throw new Error('missing tremolo')
  for (const dt of [0, 0.001, 0.005, 0.01, 0.02, 0.03]) {
    const t = clock.currentTime + dt
    const gain = targetAt(trem.gain, t) + modulationAt(nodes, trem.gain, t)
    expect(gain).toBeGreaterThanOrEqual(0.5)
    expect(gain).toBeLessThanOrEqual(1)
  }
})

test.each(['cancel', 'close'] as const)(
  'a future note fades in its new LFO at note start, then %s silences it',
  (end) => {
    const { ctx, nodes } = fakeAudio()
    const synth = createSynth(null, () => ctx)
    synth.noteOn(60, 2, 'pad0:60', {})
    synth.setOwnParams('pad0:', { lfo1_depth: 1, lfo1_rate: 1 })
    const filter = voiceFilters(nodes)[0]
    if (!filter) throw new Error('missing filter')
    expect(modulationAt(nodes, filter.detune, 1.25)).toBe(0)
    expect(modulationAt(nodes, filter.detune, 2)).toBe(0)
    expect(modulationAt(nodes, filter.detune, 2.25)).toBeCloseTo(1200)
    if (end === 'cancel') synth.cancelPending((key) => key === 'pad0:60')
    else synth.close()
    expect(modulationAt(nodes, filter.detune, 2.25)).toBe(0)
  }
)

test('a held plucked note can enable vibrato, then closing silences its modulation', async () => {
  const { clock, ctx, nodes, Worklet } = fakeAudio()
  vi.stubGlobal('AudioWorkletNode', Worklet)
  const synth = createSynth({ sound_mode: 'pluck' }, () => ctx)
  try {
    await synth.ready()
    synth.noteOn(60)
    const pluck = nodes.find((node) => node.kind === 'pluck')
    if (!pluck) throw new Error('missing plucked voice')
    expect(modulationOscs(nodes)).toStrictEqual([])
    clock.currentTime = 1
    synth.setParams({ lfo2_depth: 30, lfo2_rate: 1 })
    expect(modulationAt(nodes, pluck.detune, 1.25)).toBeCloseTo(30)
    synth.close()
    expect(modulationAt(nodes, pluck.detune, 1.25)).toBe(0)
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
})

test('LFO 1 sweeps the filter by default, in octaves; LFO 2 is vibrato', () => {
  const { ctx, nodes } = fakeAudio()
  createSynth({ lfo1_depth: 2, lfo2_depth: 30 }, () => ctx).noteOn(60)

  expect(lfoTargets(nodes, 1)).toStrictEqual(['filter.detune'])
  expect(lfoDepth(nodes, 1).gain.value).toBe(2400)
  const [osc1, osc2] = nodes.filter((n) => n.kind === 'osc')
  expect(lfoDepth(nodes, 2).outputs).toStrictEqual([osc1?.detune, osc2?.detune])
  expect(lfoDepth(nodes, 2).gain.value).toBe(30)
})

test('each LFO runs at its own rate', () => {
  const { ctx, nodes } = fakeAudio()
  createSynth({ lfo1_depth: 1, lfo1_rate: 0.5, lfo2_depth: 1, lfo2_rate: 6 }, () => ctx).noteOn(60)

  const [lfo1, lfo2] = modulationOscs(nodes)
  expect([lfo1?.frequency.value, lfo2?.frequency.value]).toStrictEqual([0.5, 6])
})

test('a synced LFO lasts its note value at the tempo, and follows tempo changes', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      lfo1_depth: 1,
      lfo1_note: '1/8',
      lfo1_sync: true,
      lfo2_depth: 1,
      lfo2_note: '1/1d',
      lfo2_rate: 6
    },
    () => ctx
  )
  synth.setTempo(120) // 2 beats a second
  synth.noteOn(60)
  // A loop pad's own sound, synced to triplet sixteenths.
  synth.noteOn(64, 0, 'pad0:64', { lfo1_depth: 1, lfo1_note: '1/16t', lfo1_sync: true })

  const [lfo1, lfo2, padLfo1] = modulationOscs(nodes)
  expect(lfo1?.frequency.value).toBe(4) // 1/8 notes: 4 a second
  expect(lfo2?.frequency.value).toBe(6) // free: its own Hz, whatever its note
  expect(padLfo1?.frequency.value).toBeCloseTo(12) // 1/16 triplets: 12 a second

  // A section at 90 BPM: synced LFOs slow down, free ones don't move.
  synth.setTempo(90)
  expect(lfo1?.frequency.setTargetAtTime).toHaveBeenLastCalledWith(3, 0, 0.01)
  expect(padLfo1?.frequency.setTargetAtTime).toHaveBeenLastCalledWith(9, 0, 0.01)
  expect(lfo2?.frequency.setTargetAtTime).not.toHaveBeenCalled()

  // Syncing LFO 2 to a dotted whole note (6 beats) at 90 BPM: a quarter cycle a second.
  synth.setParams({ lfo2_sync: true })
  expect(lfo2?.frequency.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 0, 0.01)
  synth.setParams({ lfo1_sync: false })
  expect(lfo1?.frequency.setTargetAtTime).toHaveBeenLastCalledWith(4, 0, 0.01) // back to its 4 Hz
  synth.setTempo(60)
  expect(lfo1?.frequency.setTargetAtTime).toHaveBeenLastCalledWith(4, 0, 0.01)
})

test('amp tremolo swings a gain after the envelope', () => {
  const { ctx, nodes } = fakeAudio()
  createSynth({ lfo1_depth: 0.5, lfo1_target: 'amp' }, () => ctx).noteOn(60)

  const trem = nodes.find((n) => lfoDepth(nodes).outputs.includes(n.gain))
  // Dips from full level to half: 0.75 ± 0.25.
  expect(trem?.gain.value).toBe(0.75)
  expect(lfoDepth(nodes).gain.value).toBe(0.25)
  expect(nodes.some((n) => trem && n.kind === 'gain' && n.outputs.includes(trem))).toBe(true)
})

test('the pitch envelope starts a note its amount off and falls onto its pitch over the decay', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ pitch_env_amount: 12, pitch_env_decay: 0.2 }, () => ctx)
  clock.currentTime = 1
  synth.noteOn(60)

  const [osc1, osc2] = nodes.filter((n) => n.kind === 'osc')
  const penv = nodes.find((n) => n.kind === 'const')
  // Both oscillators, in cents, on top of their own detune.
  expect(penv?.outputs).toStrictEqual([osc1?.detune, osc2?.detune])
  expect(penv?.offset.setValueAtTime).toHaveBeenCalledWith(1200, 1)
  expect(penv?.offset.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.2)

  // A loop pad's own sound brings its own envelope; off means no bend at all.
  synth.noteOn(62, undefined, 'pad0:62', { pitch_env_amount: -5 })
  expect(nodes.filter((n) => n.kind === 'const')[1]?.offset.setValueAtTime).toHaveBeenCalledWith(
    -500,
    1
  )
  synth.noteOn(64, undefined, 'pad1:64', { pitch_env_amount: 0 })
  expect(nodes.filter((n) => n.kind === 'const')).toHaveLength(2)
})

test('the sub is a sine an octave below osc 1 that glides, bends and wobbles with it', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      glide: 0.1,
      lfo2_depth: 20,
      osc1_detune: 5,
      osc1_octave: 1,
      pitch_env_amount: 3,
      sub_level: 0.5
    },
    () => ctx
  )
  synth.noteOn(57, undefined, 1) // A3: osc 1 at 440 Hz, the sub at 220
  clock.currentTime = 1
  synth.noteOn(69, undefined, 2) // A4 a beat later, gliding while A3 is held

  const sub = toneOscs(nodes)[5]
  expect(sub?.type).toBe('sine')
  expect(sub?.detune.value).toBe(5)
  expect(sub?.frequency.setValueAtTime).toHaveBeenCalledWith(220, 1)
  expect(sub?.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(440, 1.1)
  const [penv] = nodes.filter((n) => n.kind === 'const').slice(1)
  expect(penv?.outputs).toContain(sub?.detune)
  expect(lfoDepth(nodes).outputs).toContain(toneOscs(nodes)[2]?.detune)
  const subGain = sub?.outputs[0]
  expect(subGain && 'gain' in subGain ? subGain.gain.value : null).toBe(0.5)

  // Turning the sub down follows on the sounding note.
  synth.setParams({ sub_level: 0.2 })
  expect(subGain && 'gain' in subGain ? subGain.gain.setTargetAtTime : null).toHaveBeenCalledWith(
    0.2,
    1,
    0.01
  )
})

test('noise loops one shared buffer, from its own point in it for each note', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ noise_level: 0.3 }, () => ctx)
  synth.noteOn(60)
  synth.noteOn(64)

  const [a, b] = nodes.filter((n) => n.kind === 'noise')
  expect(a?.buffer).toBeDefined()
  expect(a?.buffer).toBe(b?.buffer)
  expect(a?.loop).toBe(true)
  const level = a?.outputs[0]
  expect(level && 'gain' in level ? level.gain.value : null).toBe(0.3)

  // Off: a note gets no noise or sub nodes at all.
  const before = nodes.length
  createSynth(null, () => ctx).noteOn(67)
  const added = nodes.slice(before)
  expect(added.filter((n) => n.kind === 'noise')).toStrictEqual([])
})

// What a signal `x` from the oscillators comes out of the drive stage as: the
// driven copy (through the character's curve) plus the clean one (a straight line).
function driven(nodes: FakeNode[], x: number): number {
  const shapers = nodes.filter((n) => n.kind === 'shaper')
  const bent = shapers.find((n) => (n.curve?.length ?? 0) > 2)
  const straight = shapers.find((n) => n.curve?.length === 2)
  const feeding = (to: FakeNode | undefined) => nodes.find((n) => to && n.outputs.includes(to))
  const push = feeding(bent)
  if (!straight) {
    const dc = nodes.find((n) => n.kind === 'filter' && n.type === 'highpass')
    const dry = feeding(dc)
    const input = feeding(dry)
    if (!dry || !input || bent) throw new Error('Missing direct path')
    return x * input.gain.value * dry.gain.value
  }
  const level = feeding(straight)
  const [wet, dry] = [bent?.outputs[0], straight?.outputs[0]]
  if (!straight?.curve || !level || !dry || !('gain' in dry)) {
    throw new Error('drive stage is not connected')
  }
  // The settled signal after any smoothly applied parameter changes.
  const gain = (p: FakeParam) => p.setTargetAtTime.mock.calls.at(-1)?.[0] ?? p.value
  const x1 = x * gain(level.gain)
  const clean = gain(dry.gain) * shape(straight.curve, x1)
  if (!bent) return clean
  if (!bent.curve || !push || !wet || !('gain' in wet)) {
    throw new Error('distortion branch is not connected')
  }
  return clean + gain(wet.gain) * shape(bent.curve, x1 * gain(push.gain))
}

function driveNodes(params: Partial<SynthParams>): FakeNode[] {
  const { ctx, nodes } = fakeAudio()
  createSynth({ osc1_level: 0.6, osc2_level: 0.4, ...params }, () => ctx).noteOn(60)
  return nodes
}

// Reads a WaveShaper curve at `x` the way the Web Audio spec interpolates it.
function shape(curve: Float32Array, x: number): number {
  const pos = ((curve.length - 1) / 2) * (Math.max(-1, Math.min(1, x)) + 1)
  const k = Math.min(Math.floor(pos), curve.length - 2)
  return (curve[k] ?? 0) + (pos - k) * ((curve[k + 1] ?? 0) - (curve[k] ?? 0))
}

const LEVELS = [-1, -0.5, 0.1, 0.7, 1]

test('drive 0 leaves the sound untouched, whatever the character and mix', () => {
  for (const drive_type of ['soft', 'tube', 'hard', 'fold'] as const) {
    for (const drive_mix of [0, 0.5, 1]) {
      const nodes = driveNodes({ drive: 0, drive_mix, drive_type })
      for (const x of LEVELS) expect(driven(nodes, x)).toBeCloseTo(x, 5)
    }
  }
})

test('full drive squashes the wave flat, and mix 0 brings back the clean sound', () => {
  const pushed = driveNodes({ drive: 1, drive_mix: 1, drive_type: 'soft' })
  // A quarter-level signal comes out nearly as loud as a full one, and evenly
  // both ways.
  const full = driven(pushed, 1)
  expect(driven(pushed, 0.25) / full).toBeGreaterThan(0.95)
  expect(driven(pushed, -1)).toBeCloseTo(-full, 5)

  const clean = driveNodes({ drive: 1, drive_mix: 0, drive_type: 'soft' })
  for (const x of LEVELS) expect(driven(clean, x)).toBeCloseTo(x, 5)
})

test('a held clean note can enable drive, change character, and return to clean', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ drive: 1, drive_mix: 0 }, () => ctx)
  synth.noteOn(60)
  for (const x of LEVELS) expect(driven(nodes, x)).toBeCloseTo(x, 5)

  synth.setParams({ drive_mix: 1 })
  expect(driven(nodes, 0.25) / driven(nodes, 1)).toBeGreaterThan(0.95)
  synth.setParams({ drive: 0.5, drive_type: 'tube' })
  expect(driven(nodes, 1)).toBeGreaterThan(-driven(nodes, -1) * 1.1)
  synth.setParams({ drive: 0 })
  for (const x of LEVELS) expect(driven(nodes, x)).toBeCloseTo(x, 5)
})

test('tube bends the bottom of the wave harder than the top', () => {
  const nodes = driveNodes({ drive: 0.5, drive_mix: 1, drive_type: 'tube' })
  expect(driven(nodes, 1)).toBeGreaterThan(-driven(nodes, -1) * 1.1)
})

test('two LFOs on amp add their dips, down to silence at most', () => {
  const { ctx, nodes } = fakeAudio()
  const amp = { lfo1_target: 'amp', lfo2_target: 'amp' } as const
  createSynth({ ...amp, lfo1_depth: 0.4, lfo2_depth: 0.4 }, () => ctx).noteOn(60)
  createSynth({ ...amp, lfo1_depth: 1, lfo2_depth: 1 }, () => ctx).noteOn(60)

  // The gains an LFO drives are the two voices' tremolo stages.
  const trems = nodes.filter((n) => nodes.some((d) => d.outputs.includes(n.gain)))
  expect(trems.map((n) => n.gain.value)).toStrictEqual([0.6, 0])
})

test('a held note follows a change of target', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ lfo1_depth: 1 }, () => ctx)
  synth.noteOn(60)
  synth.setParams({ lfo1_depth: 50, lfo1_target: 'pitch' })

  expect(lfoTargets(nodes)).toStrictEqual(['osc.detune', 'osc.detune'])
  expect(lfoDepth(nodes).gain.setTargetAtTime).toHaveBeenLastCalledWith(50, 0, 0.01)
})

test("a loop's new sound reaches only that loop's sounding notes", () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ filter_cutoff: 1000 }, () => ctx)
  synth.noteOn(60) // keyboard
  synth.noteOn(62, 0, 'pad0:62', { filter_cutoff: 400 })
  synth.noteOn(64, 0, 'pad1:64', { filter_cutoff: 400 })
  synth.setOwnParams('pad0:', { filter_cutoff: 2000 })

  // Each voice builds the same nodes, so the second third of the filters are pad0's.
  const filters = nodes.filter((n) => n.kind === 'filter')
  const moved = filters.flatMap((f, i) =>
    f.frequency.setTargetAtTime.mock.calls.some(([v]) => v === 2000) ? [i / filters.length] : []
  )
  expect(moved).toHaveLength(1)
  expect(moved[0]).toBeGreaterThanOrEqual(1 / 3)
  expect(moved[0]).toBeLessThan(2 / 3)
})

test("the arranger's filter lane shifts every note's cutoff, sounding and new, in octaves", () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({}, () => ctx)
  synth.automateFilter(null, 0, 1) // nothing to undo yet: nothing is made
  expect(nodes.filter((n) => n.kind === 'const')).toStrictEqual([])

  synth.noteOn(60) // already sounding when the lane starts
  synth.automateFilter([-2, 1], 1, 5)
  synth.noteOn(64, undefined, 'pad0:64', {}) // a pad's note started during it
  const shift = nodes.find((n) => n.kind === 'const')
  expect(shift?.outputs.map((o) => ('name' in o ? o.name : o.kind))).toStrictEqual([
    'filter.detune',
    'filter.detune'
  ])
  expect(shift?.offset.setValueAtTime).toHaveBeenCalledWith(-2400, 1) // cents
  expect(shift?.offset.linearRampToValueAtTime).toHaveBeenCalledWith(1200, 5)

  // A section without the lane: back to no shift on its first beat.
  synth.automateFilter(null, 5, 9)
  expect(shift?.offset.setValueAtTime).toHaveBeenLastCalledWith(0, 5)
  // The song stopped mid-ramp: it glides back from where it is, now.
  clock.currentTime = 3
  synth.stopAutomation()
  expect(shift?.offset.cancelScheduledValues).toHaveBeenCalledWith(3)
  expect(shift?.offset.setTargetAtTime).toHaveBeenLastCalledWith(0, 3, 0.02)
})

test('the filter envelope sweeps the cutoff in octaves, and releases from where it is', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      filter_attack: 0.1,
      filter_decay: 0.2,
      filter_env_amount: 2,
      filter_release: 0.5,
      filter_sustain: 0.25
    },
    () => ctx
  )
  synth.noteOn(60)
  const detune = nodes.find((n) => n.kind === 'filter')?.detune

  expect(detune?.setValueAtTime.mock.calls).toStrictEqual([[0, 0]])
  const ramps = detune?.linearRampToValueAtTime.mock.calls.map(([v, t]) => [v, +t.toFixed(3)])
  // Two octaves up by the end of the attack, then down to a quarter of that.
  expect(ramps).toStrictEqual([
    [2400, 0.1],
    [600, 0.3]
  ])

  clock.currentTime = 0.05 // halfway up the attack
  synth.noteOff(60)
  expect(detune?.cancelScheduledValues).toHaveBeenCalledWith(0.05)
  expect(detune?.setValueAtTime).toHaveBeenLastCalledWith(1200, 0.05)
  expect(detune?.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 0.55)
})

// Each voice's filter, in order: the one feeding a gain (its amp) that feeds a gain
// (the tremolo). A voice's DC blocker feeds its filter, and a sound's echo damping
// feeds a gain into its delay line.
const isGain = (x: FakeNode | FakeParam | undefined): x is FakeNode =>
  x !== undefined && 'kind' in x && x.kind === 'gain'
const voiceFilters = (nodes: FakeNode[]): FakeNode[] =>
  nodes.filter(
    (n) => n.kind === 'filter' && isGain(n.outputs[0]) && isGain(n.outputs[0].outputs[0])
  )

test("velocity scales a note's level, and its filter sweep as far as filter_velocity says", () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth(
    { attack: 0.1, decay: 0.2, filter_env_amount: 2, filter_velocity: 0.5, sustain: 0.5 },
    () => ctx
  )
  synth.noteOn(60, 0, 'soft', null, 0.5)
  synth.noteOn(64, 0, 'hard') // full velocity

  const [soft, hard] = voiceFilters(nodes)
  const amp = (filter: FakeNode | undefined) => {
    const out = filter?.outputs[0]
    return out && 'gain' in out ? out.gain : undefined
  }
  const ramps = (param: FakeParam | undefined) =>
    param?.linearRampToValueAtTime.mock.calls.map(([v, t]) => [+v.toFixed(4), +t.toFixed(3)])

  // Half the level all through: peak, then sustain.
  expect(ramps(amp(soft))).toStrictEqual([
    [0.15, 0.1],
    [0.075, 0.3]
  ])
  expect(ramps(amp(hard))).toStrictEqual([
    [0.3, 0.1],
    [0.15, 0.3]
  ])
  // filter_velocity 0.5: a half-velocity note sweeps three quarters as far.
  expect(ramps(soft?.detune)?.[0]).toStrictEqual([1800, 0.005])
  expect(ramps(hard?.detune)?.[0]).toStrictEqual([2400, 0.005])

  // Letting go releases from the soft note's own level.
  clock.currentTime = 0.05 // halfway up the attack
  synth.noteOff('soft')
  expect(amp(soft)?.setValueAtTime).toHaveBeenLastCalledWith(0.075, 0.05)
})

test('with no envelope amount the cutoff is left alone', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ filter_env_amount: 0 }, () => ctx)
  synth.noteOn(60)
  synth.noteOff(60)

  const detune = nodes.find((n) => n.kind === 'filter')?.detune
  expect(detune?.setValueAtTime).not.toHaveBeenCalled()
  expect(detune?.linearRampToValueAtTime).not.toHaveBeenCalled()
})

test('each note takes the filter type, with resonance meaning the same for every type', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ filter_resonance: 20 }, () => ctx)
  synth.noteOn(60)
  synth.noteOn(64, undefined, 'pad0:64', { filter_resonance: 20, filter_type: 'bandpass' })

  const [low, band] = voiceFilters(nodes)
  expect([low?.type, low?.Q.value]).toStrictEqual(['lowpass', 20]) // dB
  expect([band?.type, band?.Q.value]).toStrictEqual(['bandpass', 10]) // 20 dB as a ratio
})

test('sounding notes switch to a new filter type', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  synth.noteOn(60)
  synth.setParams({ filter_type: 'highpass' })

  const filter = nodes.find((n) => n.kind === 'filter')
  expect(filter?.type).toBe('highpass')
  expect(filter?.Q.setTargetAtTime).toHaveBeenLastCalledWith(4, 0, 0.01)
})

// Voice `n`'s first tone oscillator (glide sounds have two, with no sub).
const osc1Of = (nodes: FakeNode[], n: number): FakeNode | undefined => toneOscs(nodes)[n * 2]

// Where voice `n` glides [from Hz, to Hz, over seconds], or null if it doesn't.
function glideOf(nodes: FakeNode[], n: number): null | number[] {
  const f = osc1Of(nodes, n)?.frequency
  const [from, t0] = f?.setValueAtTime.mock.calls[0] ?? []
  const [to, t1] = f?.exponentialRampToValueAtTime.mock.calls[0] ?? []
  if (from === undefined || to === undefined || t0 === undefined || t1 === undefined) return null
  return [Math.round(from), Math.round(to), +(t1 - t0).toFixed(3)]
}

test('legato glide slides into a note played while the last is held, not after it', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ glide: 0.1 }, () => ctx)
  synth.noteOn(60)
  clock.currentTime = 0.5
  synth.noteOn(67) // 60 still held
  synth.noteOff(60)
  synth.noteOff(67)
  clock.currentTime = 1
  synth.noteOn(72) // nothing held

  expect(glideOf(nodes, 0)).toBe(null) // the first note has nothing to glide from
  expect(glideOf(nodes, 1)).toStrictEqual([262, 392, 0.1]) // C4 -> G4 over 100 ms
  expect(glideOf(nodes, 2)).toBe(null)
  expect(osc1Of(nodes, 2)?.frequency.value).toBe(523.2511306011972)
})

test("'always' glides from the last note even after it was let go", () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ glide: 0.2, glide_mode: 'always' }, () => ctx)
  synth.noteOn(60)
  synth.noteOff(60)
  clock.currentTime = 1
  synth.noteOn(72)

  expect(glideOf(nodes, 1)).toStrictEqual([262, 523, 0.2])
})

test('a chord does not glide within itself; each source glides on its own; 0 is off', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ glide: 0.1, glide_mode: 'always' }, () => ctx)
  for (const midi of [60, 64, 67]) synth.noteOn(midi)
  clock.currentTime = 0.5
  synth.noteOn(62, undefined, 'pad0:62') // a loop pad: not after the keyboard's chord
  synth.noteOn(69) // the keyboard: from the chord's nearest note, G4

  expect([0, 1, 2, 3].map((n) => glideOf(nodes, n))).toStrictEqual([null, null, null, null])
  expect(glideOf(nodes, 4)).toStrictEqual([392, 440, 0.1])

  const off = fakeAudio()
  const plain = createSynth({ glide: 0 }, () => off.ctx)
  plain.noteOn(60)
  plain.noteOn(67)
  expect(glideOf(off.nodes, 1)).toBe(null)
})

test('a chord glides voice by voice, each note from the nearest note of the last chord', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth({ glide: 0.1, glide_mode: 'always' }, () => ctx)
  for (const midi of [60, 64, 67]) synth.noteOn(midi) // C major
  clock.currentTime = 0.5
  for (const midi of [60, 65, 69]) synth.noteOn(midi) // F major over C

  expect(glideOf(nodes, 3)).toBe(null) // C stays put
  expect(glideOf(nodes, 4)).toStrictEqual([330, 349, 0.1]) // E -> F
  expect(glideOf(nodes, 5)).toStrictEqual([392, 440, 0.1]) // G -> A
})

test("each sound plays through its own effects, the live controls' and each loop's, following their settings and the tempo", () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ fx_delay_mix: 0.4, fx_delay_time: '1/4' }, () => ctx)
  synth.setTempo(120)
  synth.noteOn(60)
  const own = { fx_crush: 1, fx_reverb_mix: 0.5 }
  synth.noteOn(64, 0, 'pad0:64', own)
  synth.noteOn(67, 0, 'pad0:67', own)

  // The node a node feeds first (a graph walk, so params are skipped).
  const next = (n: FakeNode | undefined, i = 0) => {
    const out = n?.outputs[i]
    return out && 'outputs' in out ? out : undefined
  }
  // A voice's filter -> amp -> tremolo -> its sound's effects.
  const fxOf = (filter: FakeNode | undefined) => next(next(next(filter)))
  const [live, pad, pad2] = voiceFilters(nodes).map(fxOf)
  expect(pad2).toBe(pad) // one per sound, shared by its notes
  expect(live).not.toBe(pad)

  // Only the active sends are connected after the dry output.
  const liveCrush = next(live)
  const padCrush = next(pad)
  expect(liveCrush?.curve).toBe(null)
  expect(new Set(padCrush?.curve).size).toBe(5)
  expect(liveCrush?.outputs).toHaveLength(2)
  expect(padCrush?.outputs).toHaveLength(2)
  expect(next(liveCrush, 1)?.gain.value).toBe(0.4)
  expect(next(next(liveCrush, 1))?.kind).toBe('delay')
  expect(next(padCrush, 1)?.gain.value).toBe(0.5)
  expect(next(next(padCrush, 1))?.buffer).toBeTruthy()

  // A quarter note at 120 BPM, then at 60.
  const line = nodes.find((n) => n.kind === 'delay') as
    (FakeNode & { delayTime: FakeParam }) | undefined
  expect(line?.delayTime.value).toBe(0.5)
  synth.setTempo(60)
  expect(line?.delayTime.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, 0.02)
})

test("a sound's chorus is only built once its mix is up, then follows the sound", () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  synth.noteOn(60)
  expect(nodes.filter((n) => n.kind === 'merger')).toStrictEqual([])

  synth.setParams({ fx_chorus_flanger: true, fx_chorus_mix: 0.5 })
  const merger = nodes.find((n) => n.kind === 'merger')
  const mix = merger?.outputs[0]
  const lines = nodes.filter((n) => n.kind === 'delay' && merger && n.outputs.includes(merger))
  if (!mix || !('gain' in mix)) throw new Error('no chorus')
  expect(mix.gain.value).toBe(0.5)
  expect(lines.map((l) => l.delayTime?.value)).toStrictEqual([0.003, 0.003]) // a flanger

  synth.setParams({ fx_chorus_flanger: false, fx_chorus_mix: 0.2 })
  expect(mix.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.2, 0, 0.02)
  expect(lines[0]?.delayTime?.setTargetAtTime).toHaveBeenLastCalledWith(0.015, 0, 0.02)
  expect(nodes.filter((n) => n.kind === 'merger')).toHaveLength(1) // built once
})

test("a sound's pan moves everything it plays, each sound on its own, and is only built once used", () => {
  const { ctx, nodes } = fakeAudio()
  const effects = { fx_chorus_mix: 0.5, fx_delay_mix: 0.4, fx_reverb_mix: 0.3 }
  const synth = createSynth(null, () => ctx)
  synth.noteOn(60)
  synth.noteOn(64, 0, 'pad0:64', effects)
  const splitters = () => nodes.filter((n) => n.kind === 'splitter')
  expect(splitters()).toStrictEqual([]) // centred: nothing in the way

  // A pad saved with a pan starts there: half left, the right side at cos(45°).
  synth.noteOn(67, 0, 'pad1:67', { pan: -0.5 })
  const levels = (n: FakeNode | undefined) =>
    n?.outputs.map((g) => ('gain' in g ? +g.gain.value.toFixed(3) : null))
  expect(splitters().map(levels)).toStrictEqual([[1, 0.707]])

  // Moving a sounding pad glides there from the middle, and leaves the others be.
  synth.setOwnParams('pad0:', { ...effects, pan: 1 })
  expect(splitters()).toHaveLength(2)
  const [, moved] = splitters()
  expect(levels(moved)).toStrictEqual([1, 1])
  const sides = moved?.outputs.map((g) => ('gain' in g ? targetAt(g.gain, 1) : null))
  expect(sides?.[0]).toBeCloseTo(0, 5)
  expect(sides?.[1]).toBeCloseTo(1, 5)

  // Its dry sound, chorus, echo and reverb all meet on the way into the pan.
  const input = nodes.find((n) => moved && n.outputs.includes(moved))
  const out = nodes.find((n) => input && n.outputs.includes(input))
  const feeds = nodes.filter((n) => out && n.outputs.includes(out)).map((n) => n.kind)
  expect(feeds.toSorted()).toStrictEqual(['convolver', 'filter', 'gain', 'shaper'])
  expect(out?.outputs).toStrictEqual([input]) // and nothing slips past it

  // Back in the middle, it stays built and glides to both sides full.
  synth.setOwnParams('pad0:', effects)
  expect(splitters()).toHaveLength(2)
  const centred = moved?.outputs.map((g) =>
    'gain' in g ? g.gain.setTargetAtTime.mock.lastCall?.[0] : null
  )
  expect(centred).toStrictEqual([1, 1])
})

test("a sound's level scales everything it plays, each sound on its own", () => {
  const { ctx, nodes } = fakeAudio()
  const effects = { fx_chorus_mix: 0.5, fx_delay_mix: 0.4, fx_reverb_mix: 0.3 }
  const synth = createSynth(null, () => ctx)
  synth.noteOn(60)
  // Where each sound's notes and effects meet: the only gains playing into the master.
  const [master] = nodes
  const outs = () => nodes.filter((n) => master && n !== master && n.outputs.includes(master))
  const levels = () => outs().map((n) => ('gain' in n ? n.gain.value : null))

  // A pad saved with a level starts there; one without plays as it always did.
  synth.noteOn(64, 0, 'pad0:64', { ...effects, level: 0.4 })
  synth.noteOn(67, 0, 'pad1:67', {})
  expect(levels()).toStrictEqual([1, 0.4, 1])

  // Its dry sound, chorus, echo and reverb all go through it.
  const [keyboard, pad, other] = outs()
  const feeds = nodes.filter((n) => pad && n.outputs.includes(pad)).map((n) => n.kind)
  expect(feeds.toSorted()).toStrictEqual(['convolver', 'filter', 'gain', 'shaper'])

  // Turning a sounding pad down glides there, and leaves the others be.
  synth.setOwnParams('pad0:', { ...effects, level: 0 })
  const glides = [keyboard, pad, other].map((n) =>
    n && 'gain' in n ? n.gain.setTargetAtTime.mock.calls.map(([value]) => value) : null
  )
  expect(glides).toStrictEqual([[], [0], []])
})

test.each([false, true])(
  'unchanged %s own notes leave shared FX alone; edits and tempo still change the sound',
  (own) => {
    const { clock, ctx, nodes } = fakeAudio()
    const settings = {
      fx_chorus_mix: 0.3,
      fx_delay_feedback: 0.2,
      fx_delay_mix: 0.4,
      fx_delay_time: '1/4',
      fx_reverb_mix: 0.2
    } as const
    const synth = createSynth(settings, () => ctx)
    synth.setTempo(120)
    const play = (midi: number, p: Partial<SynthParams> = settings) =>
      synth.noteOn(midi, undefined, own ? `pad0:${midi}` : midi, own ? { ...p } : null)
    play(60)
    const existing = [...nodes]
    const params = existing.flatMap((node) =>
      [node.gain, node.frequency, node.detune, node.delayTime].filter(
        (param): param is FakeParam => param !== undefined
      )
    )
    const before = params.map((param) => param.setTargetAtTime.mock.calls.length)
    play(64)
    play(67)
    synth.setTempo(120)
    expect(params.map((param) => param.setTargetAtTime.mock.calls.length)).toStrictEqual(before)

    const delay = existing.find(
      (node) =>
        node.kind === 'delay' &&
        node.outputs.some((output) => 'kind' in output && output.kind === 'filter')
    )
    const send = existing.find((node) => delay && node.outputs.includes(delay))
    const chorus = existing.find((node) => node.kind === 'merger')?.outputs[0]
    if (!delay?.delayTime || !send || !chorus || !('gain' in chorus))
      throw new Error('missing effects')
    expect(targetAt(send.gain, 0)).toBe(0.4)
    expect(targetAt(delay.delayTime, 0)).toBe(0.5)
    clock.currentTime = 1
    const edited = { ...settings, fx_chorus_mix: 0, fx_delay_mix: 0.8 }
    if (own) synth.setOwnParams('pad0:', edited)
    else synth.setParams(edited)
    expect(targetAt(send.gain, 1.2)).toBeCloseTo(0.8, 4)
    expect(targetAt(chorus.gain, 1.2)).toBeCloseTo(0, 4)
    play(69, edited)
    clock.currentTime = 2
    synth.setTempo(60)
    expect(targetAt(delay.delayTime, 2.2)).toBeCloseTo(1, 4)
    // A loop's replacement sound also reaches its shared effects through noteOn.
    if (own) play(72, { ...edited, fx_delay_time: '1/8' })
    else synth.setParams({ fx_delay_time: '1/8' })
    expect(targetAt(delay.delayTime, 2.2)).toBeCloseTo(0.5, 4)
  }
)

test('note bends add to pitch envelopes, detune, glide and vibrato, including the sub', () => {
  const { clock, ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  synth.noteOn(57, 0, 'pad0:57', { glide: 0.1 })
  clock.currentTime = 1
  const own = { glide: 0.1, osc1_detune: 5, pitch_env_amount: 3, sub_level: 0.5 }
  synth.noteOn(
    69,
    1,
    'pad0:69',
    own,
    1,
    { in: { duration: 0.25, semitones: -2 }, out: { duration: 0.5, semitones: 7 } },
    2
  )
  const [envelope, bend] = nodes.filter((n) => n.kind === 'const')
  const [osc1, osc2, sub] = toneOscs(nodes).slice(2)
  expect(bend?.outputs).toStrictEqual([osc1?.detune, osc2?.detune, sub?.detune])
  expect(envelope?.offset.setValueAtTime).toHaveBeenCalledWith(300, 1)
  expect(osc1?.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(440, 1.1)
  expect(osc1?.detune.value).toBe(5)
  expect(bend?.offset.setValueAtTime.mock.calls).toStrictEqual([
    [-200, 1],
    [0, 2.5]
  ])
  expect(bend?.offset.linearRampToValueAtTime.mock.calls).toStrictEqual([
    [0, 1.25],
    [700, 3]
  ])
  expect(bend?.start).toHaveBeenCalledWith(1)
  synth.setOwnParams('pad0:', { ...own, lfo2_depth: 30, osc1_detune: 10 })
  expect(osc1?.detune.setTargetAtTime).toHaveBeenCalledWith(10, 1, 0.01)
  const depth = modulationOscs(nodes).find((osc) => {
    const gain = osc.outputs[0]
    return gain && 'outputs' in gain && gain.outputs.includes(sub?.detune ?? osc.detune)
  })?.outputs[0]
  expect(depth && 'gain' in depth ? depth.gain.setTargetAtTime : undefined).toHaveBeenCalledWith(
    30,
    1,
    0.01
  )
  expect(bend?.offset.cancelScheduledValues).not.toHaveBeenCalled()
  synth.noteOff('pad0:69', 3)
  expect(bend?.stop).toHaveBeenCalledWith(3 + 0.5 + 0.05)
  osc1?.onended?.()
  expect(bend?.outputs).toStrictEqual([])
})

test('short-note bend ramps meet at zero without overwriting the incoming endpoint', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  synth.noteOn(
    60,
    1,
    'pad0:60',
    {},
    1,
    { in: { duration: 2, semitones: -12 }, out: { duration: 6, semitones: 7 } },
    0.5
  )
  const bend = nodes.find((n) => n.kind === 'const')
  expect(bend?.offset.setValueAtTime.mock.calls).toStrictEqual([[-1200, 1]])
  expect(bend?.offset.linearRampToValueAtTime.mock.calls).toStrictEqual([
    [0, 1.125],
    [700, 1.5]
  ])
})

test('single-ended bends stay on pitch outside their ramp; keyboard and zero bends add no source', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  synth.noteOn(60)
  synth.noteOn(62, 0, 'pad0:62', {}, 1, { in: { duration: 1, semitones: 0 } }, 2)
  expect(nodes.filter((n) => n.kind === 'const')).toStrictEqual([])
  synth.noteOn(64, 0, 'pad0:64', {}, 1, { in: { duration: 1, semitones: 2 } }, 2)
  synth.noteOn(67, 0, 'pad0:67', {}, 1, { out: { duration: 0.5, semitones: -12 } }, 2)
  const [into, out] = nodes.filter((n) => n.kind === 'const')
  expect(into?.offset.setValueAtTime.mock.calls).toStrictEqual([[200, 0]])
  expect(into?.offset.linearRampToValueAtTime.mock.calls).toStrictEqual([[0, 1]])
  expect(out?.offset.setValueAtTime.mock.calls).toStrictEqual([
    [0, 0],
    [0, 1.5]
  ])
  expect(out?.offset.linearRampToValueAtTime.mock.calls).toStrictEqual([[-1200, 2]])
})

test('eight dry pads skip idle sends and can enable them later at the current tempo', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({}, () => ctx)
  for (let i = 0; i < 8; i++) synth.noteOn(60, 0, `pad${i}:60`, {})
  const sends = () => nodes.filter((n) => n.kind === 'delay' || n.kind === 'convolver')
  expect(sends()).toHaveLength(0)
  expect(voiceFilters(nodes)).toHaveLength(8)
  synth.setTempo(120)
  const wet = { fx_delay_mix: 0.5, fx_delay_time: '1/4', fx_reverb_mix: 0.2 } as const
  synth.setOwnParams('pad0:', wet)
  expect(sends()).toHaveLength(2)
  expect(sends().find((n) => n.kind === 'delay')?.delayTime?.value).toBe(0.5)
  expect(sends().find((n) => n.kind === 'convolver')?.buffer).toBeTruthy()
  synth.setOwnParams('pad0:', {})
  synth.setOwnParams('pad0:', wet)
  expect(sends()).toHaveLength(2)
})

test('Low CPU keeps all eight pads, matching dry and wet processing for each note', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({}, () => ctx)
  const rates = () => nodes.filter((n) => n.kind === 'shaper' && n.curve).map((n) => n.oversample)
  try {
    setLowCpu(true)
    for (let i = 0; i < 8; i++) synth.noteOn(60, 0, `pad${i}:60`, {})
    expect(voiceFilters(nodes)).toHaveLength(8)
    expect(rates()).toStrictEqual([])
    synth.setOwnParams('pad0:', { drive: 0.5, drive_mix: 0.5 })
    expect(rates()).toStrictEqual(['none'])
    synth.noteOn(64, 0, 'pad0:64', { drive: 0.5, drive_mix: 0.5 })
    expect(rates()).toStrictEqual(['none', '2x', '2x'])
    setLowCpu(false)
    synth.noteOn(72)
    expect(rates()).toStrictEqual(['none', '2x', '2x'])
    synth.setParams({ drive: 0.5, drive_mix: 0.5 })
    expect(rates()).toStrictEqual(['none', '2x', '2x', '4x', '4x'])
    synth.close()
  } finally {
    setLowCpu(false)
  }
})

test('voice budget counts held notes separately from stolen and releasing voices', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(null, () => ctx)
  for (let i = 0; i < 20; i++) synth.noteOn(48 + i)
  expect(synth.voiceCounts()).toEqual({ alive: 20, extraOscillators: 0, held: 16 })
  synth.allNotesOff()
  expect(synth.voiceCounts()).toEqual({ alive: 20, extraOscillators: 0, held: 0 })
  for (const node of toneOscs(nodes)) node.onended?.()
  expect(synth.voiceCounts()).toEqual({ alive: 0, extraOscillators: 0, held: 0 })
  synth.noteOn(60)
  synth.close()
  expect(synth.voiceCounts()).toEqual({ alive: 0, extraOscillators: 0, held: 0 })
})

test('unison spreads pairs symmetrically and routes pitch modulation to every copy', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      lfo1_depth: 4,
      lfo1_target: 'pitch',
      osc1_detune: 0,
      osc2_detune: 0,
      pitch_env_amount: 1,
      unison_count: 3,
      unison_detune: 20,
      unison_width: 0.7
    },
    () => ctx
  )
  synth.noteOn(60)
  const tones = toneOscs(nodes)
  expect(tones.map((o) => o.detune.value)).toEqual([-20, -20, 0, 0, 20, 20])
  const pans = nodes.filter((n) => n.kind === 'stereo')
  expect(pans.map((n) => n.pan?.value)).toEqual([-0.7, 0, 0.7])
  expect(lfoDepth(nodes).outputs).toEqual(tones.map((n) => n.detune))
  expect(nodes.find((n) => n.kind === 'const')?.outputs).toEqual(tones.map((n) => n.detune))
  synth.setParams({ unison_count: 1, unison_detune: 30, unison_width: 1 })
  expect(tones[0]?.detune.setTargetAtTime).toHaveBeenCalledWith(-30, 0, 0.01)
  expect(pans[2]?.pan?.setTargetAtTime).toHaveBeenCalledWith(1, 0, 0.01)
  synth.noteOn(61)
  expect(toneOscs(nodes)).toHaveLength(8)
  synth.close()
  expect(pans.every((n) => n.outputs.length === 0)).toBe(true)
})

test('pad and keyboard share the unison budget through release without dropping notes', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ unison_count: 7 }, () => ctx)
  synth.noteOn(60, 0, 'pad0:60', { unison_count: 7 })
  synth.noteOff('pad0:60')
  for (let i = 0; i < 16; i++) synth.noteOn(48 + i)
  expect(synth.voiceCounts().held).toBe(16)
  expect(nodes.filter((n) => n.kind === 'osc')).toHaveLength(17 * 2 + 24)
  nodes.find((n) => n.kind === 'osc')?.onended?.()
  synth.noteOn(80)
  expect(nodes.filter((n) => n.kind === 'osc')).toHaveLength(17 * 2 + 24 + 14)
})

test('Low CPU keeps a single pair even for a seven-way stack', () => {
  const { ctx, nodes } = fakeAudio()
  setLowCpu(true)
  try {
    createSynth({ unison_count: 7 }, () => ctx).noteOn(60)
    expect(toneOscs(nodes)).toHaveLength(2)
    expect(nodes.some((n) => n.kind === 'stereo')).toBe(false)
  } finally {
    setLowCpu(false)
  }
})

test('vowel bank is lazy, isolated from the sub and disconnected after release', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ formant_mix: 0, sub_level: 0.3 }, () => ctx)
  synth.noteOn(48)
  const bands = () => nodes.filter((n) => n.type === 'bandpass')
  expect(bands()).toHaveLength(0)
  const [main, , sub] = toneOscs(nodes)
  const gainOf = (osc?: FakeNode) => {
    const gain = osc?.outputs[0]
    if (!gain || !('outputs' in gain)) throw new Error('missing gain')
    return gain
  }
  const drive = gainOf(sub).outputs[0]
  synth.setParams({ formant_mix: 1 })
  expect(bands()).toHaveLength(3)
  expect(gainOf(sub).outputs[0]).toBe(drive)
  expect(gainOf(main).outputs[0]).not.toBe(drive)
  synth.setParams({ formant_a: 'Oo', formant_morph: 1 })
  expect(bands()[0]?.frequency.setTargetAtTime).toHaveBeenCalledWith(350, 0, 0.01)
  synth.noteOff(48)
  main?.onended?.()
  expect(bands().every((n) => n.outputs.length === 0)).toBe(true)
})

test('both synced LFOs move Morph through one clamped signal and follow tempo', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      formant_mix: 1,
      lfo1_depth: 1,
      lfo1_sync: true,
      lfo1_target: 'morph',
      lfo2_depth: 8,
      lfo2_sync: true,
      lfo2_target: 'morph'
    },
    () => ctx
  )
  synth.setTempo(120)
  synth.noteOn(52)
  const control = nodes.find((n) => n.kind === 'const')
  expect(control?.offset.value).toBe(0.5)
  for (const n of [1, 2] as const) {
    expect(lfoDepth(nodes, n).gain.value).toBe(0.5)
    expect(lfoDepth(nodes, n).outputs[0]).toBe(control?.offset)
  }
  const clamp = control?.outputs[0]
  expect(clamp && 'curve' in clamp && clamp.curve).toEqual(new Float32Array([0, 0, 1]))
  synth.setTempo(90)
  for (const osc of modulationOscs(nodes))
    expect(osc.frequency.setTargetAtTime).toHaveBeenCalledWith(1.5, 0, 0.01)
  synth.setParams({ lfo2_target: 'pitch' })
  expect(lfoDepth(nodes, 2).outputs[0]).not.toBe(control?.offset)
})

test('drift stays centred and bounded through every stack size and loop seam', () => {
  const ctx = {
    createBuffer: (count: number, length: number) => {
      const data = Array.from({ length: count }, () => new Float32Array(length))
      return { getChannelData: (i: number) => data[i], length }
    }
  } as unknown as BaseAudioContext
  for (let count = 2; count <= 7; count++) {
    const buffer = driftPattern(ctx, count)
    expect(driftPattern(ctx, count)).toBe(buffer)
    const channels = Array.from({ length: count }, (_, i) => buffer.getChannelData(i))
    let max = 0,
      offset = 0,
      step = 0
    for (let i = 0; i < buffer.length; i++) {
      let sum = 0
      for (const channel of channels) {
        const value = channel[i] ?? 0
        sum += value
        max = Math.max(max, Math.abs(value))
        step = Math.max(step, Math.abs(value - (channel[(i + 1) % buffer.length] ?? 0)))
      }
      offset = Math.max(offset, Math.abs(sum))
    }
    expect(max).toBeGreaterThan(0)
    expect(max).toBeLessThanOrEqual(1)
    expect(offset).toBeLessThan(0.000001)
    expect(step).toBeLessThan(0.007)
  }
})

test('drift can start on held unison and releases alongside pitch modulation', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ lfo2_depth: 5, lfo2_target: 'pitch', unison_count: 3 }, () => ctx)
  synth.noteOn(60)
  expect(nodes.some((n) => n.kind === 'noise')).toBe(false)
  synth.setParams({ unison_drift: 4 })
  const source = nodes.find((n) => n.kind === 'noise')
  const targets = nodes.find((n) => n.kind === 'splitter' && n.outputs.length === 6)
  expect(targets?.outputs).toEqual(lfoDepth(nodes).outputs)
  expect(source?.start).toHaveBeenCalledOnce()
  synth.setParams({ unison_drift: 0 })
  synth.noteOff(60)
  expect(source?.stop).toHaveBeenCalled()
  synth.close()
  expect(targets?.outputs).toHaveLength(0)
  expect(source?.outputs).toHaveLength(0)
})

test('wavetable scan targets are independent, smoothed and share the 16-note budget', async () => {
  const { ctx, nodes, Worklet } = fakeAudio()
  vi.stubGlobal('AudioWorkletNode', Worklet)
  const synth = createSynth(
    {
      lfo1_depth: 0.8,
      lfo1_rate: 1,
      lfo1_target: 'table2',
      lfo2_depth: 0.4,
      lfo2_rate: 1,
      lfo2_target: 'table1',
      osc1_mode: 'wavetable',
      osc2_mode: 'wavetable'
    },
    () => ctx
  )
  try {
    await synth.ready()
    synth.noteOn(60)
    const [a, b] = nodes.filter((n) => n.kind === 'table')
    if (!a || !b) throw new Error('Missing table')
    expect(modulationAt(nodes, a.gain, 0.25)).toBeCloseTo(0.2)
    expect(modulationAt(nodes, b.gain, 0.25)).toBeCloseTo(0.4)
    synth.setParams({
      osc1_amount: 0.3,
      osc1_position: 0.87,
      osc1_warp: 'bend',
      osc2_amount: 0.72,
      osc2_warp: 'asymmetric',
      routes: [{ amount: 0.6, bypass: false, source: 'lfo1', target: 'warp2' }]
    })
    expect(a.warp?.setTargetAtTime).toHaveBeenCalledWith(1, 0, 0.012)
    expect(b.warp?.setTargetAtTime).toHaveBeenCalledWith(-1, 0, 0.012)
    expect(a.amount?.setTargetAtTime).toHaveBeenCalledWith(0.3, 0, 0.012)
    expect(b.amount?.setTargetAtTime).toHaveBeenCalledWith(0.72, 0, 0.012)
    expect(nodes.filter((n) => n.outputs.some((o) => o === b.amount))).toHaveLength(1)
    expect(nodes.filter((n) => n.outputs.some((o) => o === a.amount))).toHaveLength(0)
    expect(a.gain.setTargetAtTime).toHaveBeenCalledWith(0.87, 0, 0.012)
    for (let i = 1; i < 20; i++) synth.noteOn(60 + i)
    expect(synth.voiceCounts().held).toBe(16)
    expect(a.offset.setValueAtTime).toHaveBeenCalled()
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
})

test('a failed table module leaves the classic fallback and plucked string playable', async () => {
  const { ctx, nodes, Worklet } = fakeAudio()
  vi.stubGlobal('AudioWorkletNode', Worklet)
  vi.spyOn(ctx.audioWorklet, 'addModule')
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('unavailable'))
  const synth = createSynth({ osc1_mode: 'wavetable' }, () => ctx)
  try {
    await synth.ready()
    synth.noteOn(60)
    expect(nodes.filter((n) => n.kind === 'osc')).toHaveLength(2)
    synth.setParams({ sound_mode: 'pluck' })
    synth.noteOn(62)
    expect(nodes.some((n) => n.kind === 'pluck')).toBe(true)
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
})

test('one vocoder per chord, isolated by pad, with live keys restored after Speak', async () => {
  const { ctx, nodes, Worklet } = fakeAudio()
  vi.stubGlobal('AudioWorkletNode', Worklet)
  const patch = { ...DEFAULT_PARAMS, vocoder_mix: 1 }
  const synth = createSynth(patch, () => ctx)
  try {
    await synth.ready()
    for (const key of ['a:48', 'a:55', 'b:55'])
      synth.noteOn(55, 0, key, patch, 1, undefined, 1, undefined, true)
    const units = () => nodes.filter((n) => n.kind === 'vocoder')
    expect(units()).toHaveLength(2)
    synth.noteOn(60)
    synth.noteOn(64)
    const last = voiceFilters(nodes).at(-1)
    const next = (node: FakeNode | undefined) => {
      const result = node?.outputs[0]
      if (!result || !('outputs' in result)) throw new Error('Disconnected voice')
      return result
    }
    const trem = next(next(last))
    const dry = next(trem)
    const speech = synth.speakThrough?.(patch)
    expect(next(next(trem))).toBe(speech)
    expect(synth.voiceCounts().held).toBe(5)
    synth.stopSpeech?.()
    expect(next(trem)).toBe(dry)
    synth.close()
    expect(units()).toHaveLength(3)
    for (const unit of units()) expect(unit.outputs).toHaveLength(0)
    expect(synth.voiceCounts().alive).toBe(0)
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
})

test('matrix shares a legacy LFO, bounds summed amounts and removes held routes', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(
    {
      lfo1_depth: 1,
      routes: [
        { amount: 1, bypass: false, source: 'lfo1', target: 'filter' },
        { amount: -1, bypass: false, source: 'velocity', target: 'filter' },
        { amount: 1, bypass: true, source: 'lfo2', target: 'filter' },
        { amount: 1, bypass: false, source: 'lfo2', target: 'table2' }
      ]
    },
    () => ctx
  )
  synth.noteOn(60, 0, 60, null, 0.5)
  const param = voiceFilters(nodes)[0]?.detune
  if (!param) throw new Error('No filter')
  const depths = () => nodes.filter((n) => n.outputs.includes(param)).map((n) => n.gain.value)
  expect(depths()).toEqual([1200, 2400, -1200])
  expect(modulationOscs(nodes)).toHaveLength(1)
  synth.setParams({ routes: [] })
  expect(depths()).toEqual([1200])
  expect(synth.voiceCounts().held).toBe(1)
  synth.close()
})

test('envelopes are per note, shared between routes and stop on bypass, retrigger or stealing', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth({ env1_attack: 1, env1_release: 0.25, env2_attack: 2 }, () => ctx)
  const envs = () => nodes.filter((n) => n.kind === 'const')
  synth.noteOn(50)
  expect(envs()).toHaveLength(0)
  synth.setParams({
    routes: [
      { amount: 1, bypass: false, source: 'env1', target: 'filter' },
      { amount: -1, bypass: false, source: 'env1', target: 'pitch' },
      { amount: -0.5, bypass: false, source: 'env2', target: 'gain' }
    ]
  })
  synth.noteOn(52)
  expect(envs()).toHaveLength(4)
  synth.noteOff(50, 0.5)
  expect(envs()[0]?.offset.linearRampToValueAtTime).toHaveBeenCalledWith(0.5, 0.5)
  expect(envs()[0]?.offset.linearRampToValueAtTime).toHaveBeenCalledWith(0, 0.75)
  expect(envs()[1]?.offset.linearRampToValueAtTime).toHaveBeenCalledWith(0.25, 0.5)
  expect(envs()[2]?.stop).not.toHaveBeenCalled()
  synth.noteOn(52)
  expect(envs()[2]?.stop).toHaveBeenCalled()
  for (let n = 60; n < 76; n++) synth.noteOn(n)
  expect(envs()[4]?.stop).toHaveBeenCalled()
  synth.setParams({ routes: [] })
  expect(envs().at(-1)?.stop).toHaveBeenCalled()
  synth.close()
})

test('unison shares one pitch route across all tones and keeps its oversampled limiter', () => {
  const { ctx, nodes } = fakeAudio()
  const synth = createSynth(
    { routes: [{ amount: 0.25, bypass: false, source: 'lfo1', target: 'pitch' }], unison_count: 3 },
    () => ctx
  )
  synth.noteOn(60)
  const tones = toneOscs(nodes)
  expect(tones).toHaveLength(6)
  const depths = nodes.filter(
    (n) => n.kind === 'gain' && tones.some((o) => n.outputs.includes(o.detune))
  )
  expect(depths).toHaveLength(1)
  expect(depths[0]?.outputs).toHaveLength(6)
  expect(nodes.filter((n) => n.kind === 'shaper' && n.oversample === '4x')).toHaveLength(1)
  synth.close()
})

test('bowed voices share the live limit and release on close', async () => {
  const { ctx, Worklet } = fakeAudio()
  vi.stubGlobal('AudioWorkletNode', Worklet)
  const synth = createSynth({ sound_mode: 'bow' }, () => ctx)
  try {
    await synth.ready()
    for (let i = 0; i < 20; i++) synth.noteOn(48 + i)
    expect(synth.voiceCounts()).toEqual({ alive: 20, extraOscillators: 0, held: 16 })
    synth.allNotesOff()
    expect(synth.voiceCounts().held).toBe(0)
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
  expect(synth.voiceCounts().alive).toBe(0)
})

test('legato connects only overlaps on the same source, excluding chords and releases', async () => {
  const { ctx, Worklet } = fakeAudio()
  const connected: boolean[] = []
  class Capture extends Worklet {
    constructor(
      context: BaseAudioContext,
      name: string,
      options: { processorOptions: { connected: boolean } }
    ) {
      super(context, name)
      connected.push(options.processorOptions.connected)
    }
  }
  vi.stubGlobal('AudioWorkletNode', Capture)
  const synth = createSynth({ bow_articulation: 'legato', sound_mode: 'bow' }, () => ctx)
  try {
    await synth.ready()
    synth.noteOn(60, 0, 'pad0:60')
    synth.noteOff('pad0:60', 1)
    synth.noteOn(64, 0, 'pad0:64')
    synth.noteOff('pad0:64', 0.4)
    synth.noteOn(62, 0.5, 'pad1:62')
    synth.noteOn(67, 0.6, 'pad0:67')
    synth.noteOff('pad0:67', 0.9)
    synth.setTempo(140)
    synth.noteOn(69, 1, 'pad0:69')
    expect(connected).toEqual([false, false, false, true, false])
    synth.cancelPending(() => true)
    synth.allNotesOff()
    expect(synth.voiceCounts().held).toBe(0)
  } finally {
    synth.close()
    vi.unstubAllGlobals()
  }
})
