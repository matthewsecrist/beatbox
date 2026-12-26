import type { SynthParams } from '../types.js'

export const VOWELS = ['Ah', 'Eh', 'Ee', 'Oh', 'Oo'] as const
export type Vowel = (typeof VOWELS)[number]
export const DEFAULT_FORMANTS = {
  formant_a: 'Ah',
  formant_b: 'Ee',
  formant_mix: 0,
  formant_morph: 0.5
} as const

// Three broad vocal resonances per vowel: centre Hz, bandwidth Hz, relative amplitude.
type Band = readonly [number, number, number]
const profiles: Record<Vowel, readonly [Band, Band, Band]> = {
  Ah: [
    [800, 120, 1],
    [1150, 140, 0.65],
    [2900, 200, 0.32]
  ],
  Ee: [
    [300, 70, 0.8],
    [2200, 150, 1],
    [3000, 210, 0.5]
  ],
  Eh: [
    [500, 90, 1],
    [1700, 160, 0.75],
    [2500, 180, 0.4]
  ],
  Oh: [
    [500, 100, 1],
    [800, 110, 0.65],
    [2600, 180, 0.25]
  ],
  Oo: [
    [350, 80, 1],
    [600, 100, 0.45],
    [2400, 170, 0.15]
  ]
}

export interface Formants {
  close(): void
  morph: AudioParam
  update(p: SynthParams, t: number, smooth: boolean): void
}

// Insert on demand before drive. Only the tone, noise and pluck paths enter here.
export function createFormants(
  ctx: BaseAudioContext,
  sources: AudioNode[],
  output: AudioNode,
  t: number
): Formants {
  const input = ctx.createGain()
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  wet.gain.value = 0
  input.connect(dry).connect(output)
  wet.connect(output)

  // Clamp the sum of manual morph and both LFOs to [0,1] at audio rate.
  const control = ctx.createConstantSource()
  const clamp = ctx.createWaveShaper()
  clamp.curve = new Float32Array([0, 0, 1])
  control.connect(clamp)
  const nodes: AudioNode[] = [control, clamp, input, dry, wet]
  function set(param: AudioParam, value: number, time: number, smooth: boolean) {
    if (smooth) param.setTargetAtTime(value, time, 0.01)
    else param.value = value
  }
  // AudioParam sums its base value with the connected signal: A + morph * (B - A).
  function interpolate(param: AudioParam) {
    const span = ctx.createGain()
    clamp.connect(span).connect(param)
    nodes.push(span)
    return (a: number, b: number, time: number, smooth: boolean) => {
      set(param, a, time, smooth)
      set(span.gain, b - a, time, smooth)
    }
  }
  const bands = ([0, 1, 2] as const).map((i) => {
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    const level = ctx.createGain()
    input.connect(filter).connect(level).connect(wet)
    nodes.push(filter, level)
    const frequency = interpolate(filter.frequency)
    const q = interpolate(filter.Q)
    const gain = interpolate(level.gain)
    return (p: SynthParams, time: number, smooth: boolean) => {
      const [fa, ba, ga] = profiles[p.formant_a][i]
      const [fb, bb, gb] = profiles[p.formant_b][i]
      frequency(fa, fb, time, smooth)
      q(fa / ba, fb / bb, time, smooth)
      gain(ga, gb, time, smooth)
    }
  })
  for (const source of sources) {
    source.disconnect(output)
    source.connect(input)
  }
  control.start(t)
  return {
    close() {
      control.stop()
      for (const node of nodes) node.disconnect()
    },
    morph: control.offset,
    update(p, time, smooth) {
      for (const band of bands) band(p, time, smooth)
      set(control.offset, p.formant_morph, time, smooth)
      set(dry.gain, 1 - p.formant_mix, time, smooth)
      set(wet.gain, p.formant_mix, time, smooth)
    }
  }
}
