import type { DriveType, LfoNote, LfoTarget, NoteBend, Ramp, SynthParams, Wave } from '../types.js'
import type { SungSyllable } from '../vocals/singing.js'

import {
  type Chorus,
  createChorus,
  createCrusher,
  createPanner,
  type Crusher,
  getContext,
  noiseBuffer,
  type Panner,
  rampThrough,
  settle
} from '../audio.js'
import { DAMPING, DELAY_BEATS, impulse, MAX_DELAY } from '../effects.js'
import { lowCpu } from '../playback_quality.js'
import { DEFAULT_VOICE } from '../vocals/characters.js'
import { createSinger } from '../vocals/singer.js'
import { DEFAULT_BOW } from './bow.js'
import { DEFAULT_ENVELOPES, type EnvelopeId, type ModEnvelope, startEnvelope } from './envelopes.js'
import { createFormants, DEFAULT_FORMANTS, type Formants } from './formants.js'
import { activeRoutes, DEFAULT_MATRIX, routed } from './matrix.js'
import { bendDurations } from './notes.js'
import { createPluck, type PluckSource, preparePluck } from './pluck.js'
import { DEFAULT_UNISON, driftPattern, MAX_EXTRA_OSCILLATORS } from './unison.js'
import { createVocoder, prepareVocoder, vocoderReady } from './vocoder.js'
import { DEFAULT_VOCODER } from './vocoder_dsp.js'
import { createTable, prepareTables, type TableSource } from './wavetable.js'
import { DEFAULT_TABLES, direction } from './wavetable_dsp.js'

export const DEFAULT_PARAMS: SynthParams = {
  ...DEFAULT_UNISON,
  ...DEFAULT_BOW,
  ...DEFAULT_VOICE,
  ...DEFAULT_TABLES,
  ...DEFAULT_MATRIX,
  ...DEFAULT_ENVELOPES,
  ...DEFAULT_VOCODER,
  ...DEFAULT_FORMANTS,
  attack: 0.01,
  decay: 0.3,
  drive: 0,
  drive_mix: 1,
  drive_type: 'soft',
  // Filter envelope: sweeps the cutoff by up to `filter_env_amount` octaves
  // (negative sweeps down) with its own ADSR. 0 = off.
  filter_attack: 0.005,
  filter_cutoff: 2400,
  filter_decay: 0.3,
  filter_env_amount: 0,
  filter_release: 0.3,
  filter_resonance: 4,
  filter_sustain: 0,
  filter_type: 'lowpass',
  // How much a note's velocity scales its filter envelope, 0-1 (0: not at all).
  filter_velocity: 0,
  // The sound's own effects, all off: chorus, bitcrusher, echo and reverb.
  fx_chorus_depth: 0.5,
  fx_chorus_flanger: false,
  fx_chorus_mix: 0,
  fx_chorus_rate: 0.8,
  fx_crush: 0,
  fx_delay_feedback: 0.35,
  fx_delay_mix: 0,
  fx_delay_time: '1/8d',
  fx_reverb_mix: 0,
  fx_reverb_size: 2,
  // Glide: seconds a new note takes to slide from the last one's pitch (0 = off);
  // 'legato' only slides into a note played while the last one is still held.
  glide: 0,
  glide_mode: 'legato',
  // The sound's own volume, 0 (silent) to LEVEL_MAX; 1 leaves it as it is.
  level: 1,
  lfo1_depth: 0, // units follow the target (LFO_DEPTH_MAX)
  lfo1_note: '1/4', // one cycle per beat when synced
  lfo1_rate: 4,
  lfo1_sync: false,
  lfo1_target: 'filter',
  lfo2_depth: 0,
  lfo2_note: '1/4',
  lfo2_rate: 5,
  lfo2_sync: false,
  lfo2_target: 'pitch',
  // Extra sources, 0 = off: white noise, and a sine one octave below osc 1.
  noise_level: 0,
  osc1_detune: 0,
  osc1_level: 0.6,
  osc1_octave: 0,
  osc1_wave: 'sawtooth',
  osc2_detune: 7,
  osc2_level: 0.4,
  osc2_octave: -1,
  osc2_wave: 'square',
  // Left (-1) to right (1); 0 is the middle.
  pan: 0,
  // Pitch envelope: semitones each note starts off by (0 = off), and seconds
  // to fall back to its pitch.
  pitch_env_amount: 0,
  pitch_env_decay: 0.1,
  pluck_brightness: 0.5,
  pluck_decay: 2,
  release: 0.5,
  sound_mode: 'synth',
  sub_level: 0,
  sustain: 0.6,
  volume: 0.7
}

// How far a sound's level turns it up: half as loud again.
export const LEVEL_MAX = 1.5

// Deepest LFO per target: octaves of cutoff, cents of pitch, share of level or vowel range.
export const LFO_DEPTH_MAX: Record<LfoTarget, number> = {
  amp: 1,
  filter: 4,
  morph: 1,
  pitch: 100,
  table1: 1,
  table2: 1
}

// Synced LFO note values, slowest first.
export const LFO_NOTES: LfoNote[] = [1, 2, 4, 8, 16, 32].flatMap((d) => [
  `1/${d}d` as LfoNote,
  `1/${d}` as LfoNote,
  `1/${d}t` as LfoNote
])

// A note value's length in beats (quarter notes): 1/1 is four, dotted is half as
// long again, a triplet two thirds as long.
export function noteBeats(note: LfoNote): number {
  const straight = 4 / Number(note.slice(2).replace(/[dt]$/, ''))
  return note.endsWith('d') ? straight * 1.5 : note.endsWith('t') ? (straight * 2) / 3 : straight
}

const LFOS = [1, 2] as const

// `beats` is the synced cycle length, null when the LFO runs free at `rate` Hz.
const lfoParams = (p: SynthParams, n: 1 | 2) => ({
  beats: p[`lfo${n}_sync`] ? noteBeats(p[`lfo${n}_note`]) : null,
  depth: p[`lfo${n}_depth`],
  rate: p[`lfo${n}_rate`],
  target: p[`lfo${n}_target`]
})

// An LFO's speed in Hz: free, or one cycle per `beats` at `bpm`.
const lfoHz = (rate: number, beats: null | number, bpm: number): number =>
  beats === null ? rate : bpm / 60 / beats

// Resonance is in dB, as low- and high-pass filters take their Q; band-pass and
// notch take Q as a plain ratio (how narrow the band is), so it's converted and
// the slider feels the same for every type.
export function filterQ(p: SynthParams): number {
  const r = p.filter_resonance
  return p.filter_type === 'lowpass' || p.filter_type === 'highpass' ? r : 10 ** (r / 20)
}

// How far an LFO swings its target's AudioParam: filter and pitch in cents; amp
// down from full level, so full depth dips to silence.
function lfoSwing(p: SynthParams, n: 1 | 2): number {
  const { depth, target } = lfoParams(p, n)
  if (target === 'table1' || target === 'table2' || target === 'morph')
    return Math.min(1, Math.max(0, depth)) / 2
  return target === 'filter' ? depth * 1200 : target === 'pitch' ? depth : depth / 2
}

// Resting level of the tremolo stage: amp LFOs swing around it, and their
// dips add up (clamped at silence).
function tremLevel(p: SynthParams): number {
  let dip = 0
  for (const n of LFOS) if (lfoParams(p, n).target === 'amp') dip += lfoSwing(p, n)
  return Math.max(0, 1 - dip)
}

const chorusOf = (p: SynthParams) => ({
  depth: p.fx_chorus_depth,
  flanger: p.fx_chorus_flanger,
  rate: p.fx_chorus_rate
})

const MAX_VOICES = 16 // live playing + up to 8 loops share this pool
const HEADROOM = 0.3
const CHORD = 0.005 // s: notes starting this close together are one chord

// A sound's own effects (the `fx_*` params), shared by the voices playing it:
// in -> crusher -> out, and from the crusher into a chorus, an echo and a reverb
// at their mixes, which join it at `out`, whose gain is the sound's level;
// the sound's pan then places them all together.
// Each echo comes back a little darker, as the song's delay does.
// Build sends and the pan on first use. Keep sends when muted so existing tails can finish.
interface SoundFx {
  // The chorus, then the gain blending it in.
  chorus: null | { mix: GainNode; unit: Chorus }
  crush: Crusher
  echo: null | { delay: DelayNode; feedback: GainNode; send: GainNode; time: number }
  input: GainNode
  // Everything the sound plays, at its level, on its way to the master (through `pan`, if any).
  out: GainNode
  // The params it was last set to (for the delay time when the tempo changes).
  p: SynthParams
  // Made once the sound is moved off the centre.
  pan: null | Panner
  room: null | { reverb: ConvolverNode; send: GainNode; size: number }
  vocoder?: { unit: ReturnType<typeof createVocoder>; users: number }
}

// Drive: the oscillators are scaled so their loudest possible peak sits at 1, pushed
// up by as much as DRIVE_MAX and bent by the character's curve, then scaled back.
// Every curve is a straight line up to 1, so drive 0 leaves the sound as it was;
// past 1 each bends its own way, and the harder a note is pushed the more it
// changes. A clean copy runs alongside for `drive_mix`. The filter after both can
// then tame the fizz.
const DRIVE_MAX = 40
// 100 points per unit, so ±1 (where every curve starts to bend) falls exactly on
// a point and the straight part stays exactly straight between them.
const CURVE_SIZE = DRIVE_MAX * 200 + 1

// Past 1, rounds off smoothly towards 1 + `bend`.
function round(x: number, bend: number): number {
  const over = Math.abs(x) - 1
  return over <= 0 ? x : Math.sign(x) * (1 + bend * Math.tanh(over / bend))
}

const DRIVE_SHAPES: Record<DriveType, (x: number) => number> = {
  // Folds back and forth between -1 and 1 (a triangle wave over x).
  fold: (x) => {
    const t = (((x + 1) % 4) + 4) % 4
    return t < 2 ? t - 1 : 3 - t
  },
  hard: (x) => Math.max(-1, Math.min(1, x)),
  soft: (x) => round(x, 0.5),
  // The top rounds off gently and the bottom sooner: the lopsided wave adds the
  // even harmonics that make a valve amp sound warm.
  tube: (x) => round(x, x > 0 ? 0.5 : 0.15)
}

const curves = new Map<DriveType, Float32Array<ArrayBuffer>>()

// The character's curve over inputs from -DRIVE_MAX to DRIVE_MAX (the shaper's -1..1).
function curve(type: DriveType): Float32Array<ArrayBuffer> {
  let c = curves.get(type)
  if (!c) {
    c = new Float32Array(CURVE_SIZE)
    for (let i = 0; i < CURVE_SIZE; i++) {
      c[i] = DRIVE_SHAPES[type](((2 * i) / (CURVE_SIZE - 1) - 1) * DRIVE_MAX)
    }
    curves.set(type, c)
  }
  return c
}

// The clean copy's curve: a straight line, there only so the clean copy goes
// through the same oversampling (and delay) as the driven one and lines up with it.
const STRAIGHT = new Float32Array([-1, 1])

// The notes a source last started together (one note, or a chord): where the
// next ones glide from, and when they were let go (Infinity while held).
interface LastNote {
  // Notes started together, in order.
  chord: number[]
  // The previous chord, which this one glides from (empty: no glide).
  from: number[]
  // The chord's last-started note; letting it go sets `off`.
  key: VoiceKey
  off: number
  t0: number
}

// Gains around the curves: `level` sets the sources' loudest peak at 1, `push`
// drives them into the curve, and `wet`/`dry` set the driven and clean copies'
// share. `wet` brings the driven copy's loudest peak back to where it was clean.
// Pushed into soft, tube or hard, a note becomes a fuller, squarer wave, so it also
// comes down a little more (push ** -0.1, about 3 dB at full drive) to stay about as
// loud as the clean sound; fold doesn't fill out, so it doesn't.
function driveGains(
  p: SynthParams,
  soundMode: SynthParams['sound_mode']
): { dry: number; level: number; push: number; wet: number } {
  const peak =
    soundMode !== 'synth'
      ? 1
      : Math.max(p.osc1_level + p.osc2_level + p.sub_level + p.noise_level, 0.01)
  const push = DRIVE_MAX ** p.drive
  const shape = DRIVE_SHAPES[p.drive_type]
  const top = Math.max(1, Math.abs(shape(push)), Math.abs(shape(-push)))
  const fuller = p.drive_type === 'fold' ? 1 : push ** -0.1
  return {
    dry: peak * (1 - p.drive_mix),
    level: 1 / peak,
    push: push / DRIVE_MAX,
    wet: (peak * p.drive_mix * fuller) / top
  }
}

// Below anything audible: clears the offset tube's lopsided wave leaves, which
// would otherwise thump as each note starts and stops. It follows both copies, so
// they stay lined up with each other.
const DC_BLOCK = 5 // Hz

// Keep the dry and wet paths phase-aligned whenever Drive is active.
interface DriveShape {
  push: GainNode
  shaper: WaveShaperNode
  type: DriveType
  wet: GainNode
}

interface DriveStage {
  bypass?: GainNode
  dc: BiquadFilterNode
  dry: GainNode
  level: GainNode
  light: boolean
  shape: DriveShape | null
  straight: null | WaveShaperNode
}

function addDriveShape(ctx: BaseAudioContext, stage: DriveStage, p: SynthParams): DriveShape {
  const shape: DriveShape = {
    push: ctx.createGain(),
    shaper: ctx.createWaveShaper(),
    type: p.drive_type,
    wet: ctx.createGain()
  }
  shape.shaper.curve = curve(p.drive_type)
  // Keeps the added harmonics from folding back as hiss.
  shape.shaper.oversample = stage.straight?.oversample ?? 'none'
  shape.push.gain.value = DRIVE_MAX ** p.drive / DRIVE_MAX
  shape.wet.gain.value = 0
  stage.level.connect(shape.push).connect(shape.shaper).connect(shape.wet).connect(stage.dc)
  stage.shape = shape
  return shape
}

function createDrive(ctx: BaseAudioContext, p: SynthParams, into: AudioNode): DriveStage {
  const light = lowCpu()
  const driven = wantsDrive(p)
  const stage: DriveStage = {
    dc: ctx.createBiquadFilter(),
    dry: ctx.createGain(),
    level: ctx.createGain(),
    light,
    shape: null,
    straight: driven || (!light && needsLimiter(p)) ? ctx.createWaveShaper() : null
  }
  if (stage.straight) {
    stage.straight.curve = STRAIGHT
    stage.straight.oversample = light ? '2x' : '4x'
    stage.level.connect(stage.straight).connect(stage.dry)
  } else stage.level.connect(stage.dry)
  stage.dc.type = 'highpass'
  stage.dc.frequency.value = DC_BLOCK
  stage.dc.Q.value = 0 // no bump at the corner
  stage.dry.connect(stage.dc)
  stage.dc.connect(into)
  const g = driveGains(p, p.sound_mode)
  stage.level.gain.value = g.level
  stage.dry.gain.value = 1 / g.level
  if (driven) {
    const shape = addDriveShape(ctx, stage, p)
    shape.push.gain.value = g.push
    shape.wet.gain.value = g.wet
    stage.dry.gain.value = g.dry
  }
  return stage
}
// Pure oscillator signals fit the normalized linear range. Keep the original
// oversampled limiter for sources that can exceed it, even with Drive at zero.
function needsLimiter(p: SynthParams) {
  return (
    p.sound_mode !== 'synth' ||
    p.unison_count > 1 ||
    p.formant_mix > 0 ||
    p.noise_level > 0 ||
    routed(p.routes, 'noise')
  )
}
// Follows changed params on a sounding voice, gliding the gains so it doesn't click.
function updateDrive(
  ctx: BaseAudioContext,
  stage: DriveStage,
  p: SynthParams,
  t: number,
  soundMode: SynthParams['sound_mode']
): void {
  const driven = wantsDrive(p)
  if (!stage.straight && !stage.light && (driven || needsLimiter(p))) {
    // Crossfade from direct audio rather than inserting oversampling latency
    // abruptly into a held note. Both new branches start muted.
    stage.bypass = stage.dry
    stage.bypass.gain.setTargetAtTime(0, t, 0.01)
    stage.straight = ctx.createWaveShaper()
    stage.straight.curve = STRAIGHT
    stage.straight.oversample = '4x'
    stage.dry = ctx.createGain()
    stage.dry.gain.value = 0
    stage.level.connect(stage.straight).connect(stage.dry).connect(stage.dc)
  }
  const shape = stage.shape ?? (driven ? addDriveShape(ctx, stage, p) : null)
  const g = driveGains(p, soundMode)
  stage.level.gain.setTargetAtTime(g.level, t, 0.01)
  stage.dry.gain.setTargetAtTime(shape ? g.dry : 1 / g.level, t, 0.01)
  if (!shape) return
  if (shape.type !== p.drive_type) {
    shape.type = p.drive_type
    shape.shaper.curve = curve(p.drive_type)
  }
  shape.push.gain.setTargetAtTime(g.push, t, 0.01)
  shape.wet.gain.setTargetAtTime(g.wet, t, 0.01)
}

function wantsDrive(p: SynthParams) {
  return p.drive_mix > 0 && (p.drive > 0 || routed(p.routes, 'drive'))
}

// Notes glide only from the same source's last note: the keyboard (numeric
// keys), the arpeggiator and each loop pad ("pad0:60" -> "pad0") glide on their own.
const source = (key: VoiceKey): string =>
  typeof key === 'number' ? 'live' : (key.split(':')[0] ?? key)

// Which sound's effects a voice plays through: a loop's own (by its source),
// or the live controls' for every voice that follows them.
const fxName = (key: VoiceKey, own: unknown): string => (own ? source(key) : 'live')

export interface Synth {
  allNotesOff(): void
  // Arranger automation: shifts every note's cutoff (octaves) along `ramp` from
  // audio time t0 to t1; null puts it back to none at t0.
  automateFilter(ramp: null | Ramp, t0: number, t1: number): void
  // Silences scheduled-but-unstarted voices whose key matches.
  cancelPending(match: (key: VoiceKey) => boolean): void
  close(): void
  noteOff(key: VoiceKey, at?: number): void
  // `velocity` (0-1) scales the note's level, and its filter envelope by `filter_velocity`.
  // Optional per-note bend; here its durations and the note's length are SECONDS.
  // With `sung`, the robot sings for `duration`. A vocoder uses the
  // oscillators of every note in the lyric chord as its carrier.
  noteOn(
    midi: number,
    at?: number,
    key?: VoiceKey,
    own?: null | Partial<SynthParams>,
    velocity?: number,
    bend?: NoteBend,
    duration?: number,
    sung?: SungSyllable,
    lyricChord?: boolean
  ): void
  now(): number
  // Warm the vocal cache before the note enters the playback window.
  prepareSung?(
    sung: SungSyllable,
    midi: number,
    duration: number,
    bend?: NoteBend
  ): Promise<unknown>
  // Load the plucked-string processor before enabling notes or starting a player.
  ready(): Promise<void>
  // A loop's changed sound, for its voices already sounding (keys starting `prefix`).
  setOwnParams(prefix: string, own: Partial<SynthParams>): void
  setParams(p: Partial<SynthParams>): void
  // The tempo playing, for synced LFOs (sounding notes follow it).
  setTempo(bpm: number): void
  speakThrough?(p: SynthParams): AudioNode | null
  // The song stopped: any cutoff shift glides back to none now.
  stopAutomation(): void
  stopSpeech?(): void
}

export type VoiceKey = number | string

interface FilterEnv {
  amount: number
  attack: number
  decay: number
  release: number
  sustain: number
}

interface Voice {
  amp: GainNode
  attack: number
  bowBody?: SynthParams['bow_body'] | undefined
  bowOff: number
  cleanup(): void
  connections: Map<
    string,
    { bias?: ConstantSourceNode; input: AudioNode; nodes: Map<number, GainNode> }
  >
  decay: number
  drift: null | { depth: GainNode; split: ChannelSplitterNode }
  // Drive stage between the oscillators and the filter (see driveGains).
  drive: DriveStage
  envelopes?: Map<EnvelopeId, ModEnvelope>
  // The filter envelope this note started with; amount in cents.
  fenv: FilterEnv
  filter: BiquadFilterNode
  formants: Formants | null
  key: VoiceKey
  layers: Layer[]
  lfos: VoiceLfo[]
  midi: number
  // The noise's level; null when the note started without noise.
  noise: GainNode | null
  one?: ConstantSourceNode
  own: boolean
  // The envelope's peak level: HEADROOM scaled by the note's velocity.
  peak: number
  pluck: null | PluckSource
  release: number
  srcs: (AudioScheduledSourceNode | TableSource)[]
  // The sub oscillator and its level; null when the note started without one.
  sub: null | { gain: GainNode; osc: OscillatorNode }
  sustain: number
  t0: number
  // Tremolo stage after the envelope; the LFO drives its gain when targeting amp.
  trem: GainNode
  velocity: number
}

// One of a voice's LFOs: the oscillator, the gain setting its depth, and where
// that gain is connected.
interface VoiceLfo {
  // Synced cycle length in beats; null while running free.
  beats: null | number
  depth: GainNode
  n: 1 | 2
  osc: OscillatorNode
  target: LfoTarget
}

const freq = (midi: number, octave: number): number => 440 * 2 ** ((midi - 69) / 12) * 2 ** octave

// A unison layer shares a stereo position and detune offset across both main oscillators.
interface Layer {
  pan: null | StereoPannerNode
  position: number
  tones: { gain: GainNode; id: 1 | 2; osc: OscillatorNode | TableSource }[]
}

type OscId = 1 | 2 | 'sub'
// `output` is where the synth plays into (an effects channel); the speakers by default.
export function createSynth(
  initialParams: null | Partial<SynthParams>,
  getCtx: () => BaseAudioContext = getContext,
  output?: () => AudioNode
): Synth & { voiceCounts(): { alive: number; extraOscillators: number; held: number } } {
  let params: SynthParams = { ...DEFAULT_PARAMS, ...initialParams }
  let bpm = 110
  let ctx: BaseAudioContext | null = null
  let master: GainNode | null = null
  const voices = new Map<VoiceKey, Voice>() // key -> voice still held (not yet released)
  let extras = 0 // Includes release tails until cleanup, across keyboard and pads.
  const alive = new Set<Voice>() // every voice until its oscillators end, released or not
  // The last note each source played (see `source`), for glide.
  const lastNotes = new Map<string, LastNote>()
  // The arranger's cutoff shift (cents) on every note's filter; made on first use.
  let shift: ConstantSourceNode | null = null
  // Each sound's effects, by fxName; made on its first note.
  const fxs = new Map<string, SoundFx>()
  const singer = createSinger<VoiceKey>()

  function ensureContext(): { ctx: BaseAudioContext; master: GainNode } {
    ctx = getCtx()
    if (!master) {
      master = ctx.createGain()
      master.gain.value = params.volume
      master.connect(output?.() ?? ctx.destination)
    }
    return { ctx, master }
  }

  // A sound's effects, made the first time one of its notes plays.
  function soundFx(name: string, p: SynthParams): SoundFx {
    const existing = fxs.get(name)
    if (existing) return existing
    const { ctx, master } = ensureContext()
    const input = ctx.createGain()
    const crush = createCrusher(ctx, p.fx_crush)
    const out = ctx.createGain()
    out.connect(master)
    input.connect(crush.node).connect(out)
    const fx: SoundFx = { chorus: null, crush, echo: null, input, out, p, pan: null, room: null }
    applyFx(fx, p, true)
    fxs.set(name, fx)
    return fx
  }

  // Brings a sound's effects in line with `p`; `now` sets them outright (just made).
  function applyFx(fx: SoundFx, p: SynthParams, now = false) {
    if (!ctx) return
    const t = ctx.currentTime
    const to = (param: AudioParam, value: number) => {
      if (now) param.value = value
      else param.setTargetAtTime(value, t, 0.02)
    }
    const previous = fx.p
    if (
      fx.vocoder &&
      (Object.keys(DEFAULT_VOCODER) as (keyof typeof DEFAULT_VOCODER)[]).some(
        (k) => previous[k] !== p[k]
      )
    )
      fx.vocoder.unit.set(p)
    if (now || previous.fx_crush !== p.fx_crush) fx.crush.set(p.fx_crush)
    if (p.fx_chorus_mix > 0 && !fx.chorus) {
      const unit = createChorus(ctx, chorusOf(p))
      const mix = ctx.createGain()
      fx.crush.node.connect(unit.input)
      unit.output.connect(mix).connect(fx.out)
      fx.chorus = { mix, unit }
      mix.gain.value = p.fx_chorus_mix
    } else if (fx.chorus) {
      if (
        now ||
        previous.fx_chorus_depth !== p.fx_chorus_depth ||
        previous.fx_chorus_flanger !== p.fx_chorus_flanger ||
        previous.fx_chorus_rate !== p.fx_chorus_rate
      )
        fx.chorus.unit.set(chorusOf(p), now)
      if (now || previous.fx_chorus_mix !== p.fx_chorus_mix) to(fx.chorus.mix.gain, p.fx_chorus_mix)
    }
    if (p.fx_delay_mix > 0 && !fx.echo) {
      const send = ctx.createGain()
      const delay = ctx.createDelay(MAX_DELAY)
      const damping = ctx.createBiquadFilter()
      const feedback = ctx.createGain()
      damping.type = 'lowpass'
      damping.frequency.value = DAMPING
      const time = Math.min(MAX_DELAY, (DELAY_BEATS[p.fx_delay_time] * 60) / bpm)
      delay.delayTime.value = time
      feedback.gain.value = p.fx_delay_feedback
      send.gain.value = now ? p.fx_delay_mix : 0
      fx.crush.node.connect(send).connect(delay).connect(damping).connect(feedback).connect(delay)
      damping.connect(fx.out)
      fx.echo = { delay, feedback, send, time }
    }
    if (fx.echo) {
      const echo = fx.echo
      if (previous.fx_delay_mix !== p.fx_delay_mix) to(echo.send.gain, p.fx_delay_mix)
      if (previous.fx_delay_feedback !== p.fx_delay_feedback)
        to(echo.feedback.gain, p.fx_delay_feedback)
      const time = Math.min(MAX_DELAY, (DELAY_BEATS[p.fx_delay_time] * 60) / bpm)
      if (echo.time !== time) to(echo.delay.delayTime, time)
      echo.time = time
    }
    if (p.fx_reverb_mix > 0 && !fx.room) {
      const send = ctx.createGain()
      const reverb = ctx.createConvolver()
      send.gain.value = now ? p.fx_reverb_mix : 0
      fx.crush.node.connect(send).connect(reverb).connect(fx.out)
      fx.room = { reverb, send, size: 0 }
    }
    if (fx.room) {
      if (previous.fx_reverb_mix !== p.fx_reverb_mix) to(fx.room.send.gain, p.fx_reverb_mix)
      if (p.fx_reverb_mix > 0 && fx.room.size !== p.fx_reverb_size) {
        fx.room.size = p.fx_reverb_size
        fx.room.reverb.buffer = impulse(ctx, fx.room.size)
      }
    }
    if (now || previous.level !== p.level) to(fx.out.gain, p.level)
    if (p.pan !== 0 && !fx.pan) {
      // Starts where the sound is, so moving it while it plays doesn't jump.
      fx.pan = createPanner(ctx, now ? p.pan : 0)
      fx.out.disconnect()
      fx.out.connect(fx.pan.input)
      fx.pan.output.connect(ensureContext().master)
    }
    if (previous.pan !== p.pan) fx.pan?.set(p.pan)
    fx.p = p
  }

  // `from` (a MIDI note) slides the pitch from there over `glide` seconds.
  function applyOsc(
    t: number,
    osc: OscillatorNode | TableSource,
    gain: GainNode,
    n: OscId,
    midi: number,
    smooth: boolean,
    p = params,
    from?: number,
    offset = 0,
    scale = 1
  ) {
    const spec = oscSpec(p, n)
    const { octave, wave } = spec
    const detune = spec.detune + offset
    const level = spec.level * scale
    if ('position' in osc) {
      if (n !== 'sub') {
        const mode = direction(p[`osc${n}_warp`])
        const amount = p[`osc${n}_amount`]
        if (smooth) {
          osc.warp.setTargetAtTime(mode, t, 0.012)
          osc.amount.setTargetAtTime(amount, t, 0.012)
        } else {
          osc.warp.value = mode
          osc.amount.value = amount
        }
        const value = p[`osc${n}_position`]
        if (smooth) osc.position.setTargetAtTime(value, t, 0.012)
        else osc.position.value = value
      }
    } else osc.type = wave
    const f = freq(midi, octave)
    if (smooth) {
      osc.frequency.setTargetAtTime(f, t, 0.01)
      osc.detune.setTargetAtTime(detune, t, 0.01)
      gain.gain.setTargetAtTime(level, t, 0.01)
      return
    }
    if (from === undefined) {
      osc.frequency.value = f
    } else {
      osc.frequency.setValueAtTime(freq(from, octave), t)
      osc.frequency.exponentialRampToValueAtTime(f, t + p.glide)
    }
    osc.detune.value = detune
    gain.gain.value = level
  }

  // Keep the layer count fixed until note-off so edits never restart oscillators.
  function tuneLayers(
    layers: Layer[],
    p: SynthParams,
    midi: number,
    t: number,
    smooth: boolean,
    from?: number
  ) {
    for (const { pan, position, tones } of layers) {
      if (pan) {
        const value = position * p.unison_width
        if (smooth) pan.pan.setTargetAtTime(value, t, 0.01)
        else pan.pan.value = value
      }
      // A centred mono StereoPanner attenuates each channel by sqrt(1/2).
      const scale = (pan ? Math.SQRT2 : 1) / layers.length
      for (const { gain, id, osc } of tones)
        applyOsc(t, osc, gain, id, midi, smooth, p, from, position * p.unison_detune, scale)
    }
  }

  // Which note a new one glides from, remembering it with the source's last
  // notes. Notes starting together (a chord) glide from the previous chord, each
  // from the nearest of its notes, so the voices move instead of all sliding in
  // from one pitch; they never slide between each other.
  function glideFrom(key: VoiceKey, midi: number, t: number, p: SynthParams): number | undefined {
    const src = source(key)
    const last = lastNotes.get(src)
    let group: LastNote
    if (last && t - last.t0 < CHORD) {
      group = last
      group.chord.push(midi)
      group.key = key
    } else {
      const glides = !!last && (p.glide_mode === 'always' || last.off > t)
      group = { chord: [midi], from: glides ? last.chord : [], key, off: Infinity, t0: t }
      lastNotes.set(src, group)
    }
    let from: number | undefined
    for (const n of group.from) {
      if (from === undefined || Math.abs(n - midi) < Math.abs(from - midi)) from = n
    }
    return p.glide > 0 && from !== midi ? from : undefined
  }

  // Envelope level at time t (the amp's, or the filter's with `env`), computed
  // from the voice's start so releases can be scheduled in the future (the
  // looper) without reading the param's value.
  function envAt(
    v: Voice,
    t: number,
    env: Pick<Voice, 'attack' | 'decay' | 'sustain'> = v
  ): number {
    const x = t - v.t0
    if (x <= 0) return 0
    if (x < env.attack) return x / env.attack
    if (x < env.attack + env.decay) return 1 + (env.sustain - 1) * ((x - env.attack) / env.decay)
    return env.sustain
  }

  // Points one of the voice's LFOs at `target`.
  function routeLfo(v: Voice, lfo: VoiceLfo, target: LfoTarget) {
    lfo.depth.disconnect()
    lfo.target = target
    if (target === 'filter') lfo.depth.connect(v.filter.detune)
    else if (target === 'amp') lfo.depth.connect(v.trem.gain)
    else if (target === 'table1' || target === 'table2') {
      for (const layer of v.layers)
        for (const { id, osc } of layer.tones)
          if (target === `table${id}` && 'position' in osc) lfo.depth.connect(osc.position)
    } else if (target === 'morph') {
      if (v.formants) lfo.depth.connect(v.formants.morph)
    } else {
      if (v.pluck) lfo.depth.connect(v.pluck.detune)
      for (const layer of v.layers) for (const { osc } of layer.tones) lfo.depth.connect(osc.detune)
      if (v.sub) lfo.depth.connect(v.sub.osc.detune)
    }
  }

  // Each note starts enabled LFOs at phase zero; a held note adds one only when needed.
  function addLfo(ctx: BaseAudioContext, v: Voice, p: SynthParams, n: 1 | 2, smooth: boolean) {
    const osc = ctx.createOscillator()
    const depth = ctx.createGain()
    const { beats, rate, target } = lfoParams(p, n)
    const lfo: VoiceLfo = { beats, depth, n, osc, target }
    osc.frequency.value = lfoHz(rate, beats, bpm)
    depth.gain.value = smooth ? 0 : lfoSwing(p, n)
    osc.connect(depth)
    routeLfo(v, lfo, target)
    v.lfos.push(lfo)
    v.srcs.push(osc)
    if (smooth) {
      const t = Math.max(ctx.currentTime, v.t0)
      depth.gain.setTargetAtTime(lfoSwing(p, n), t, 0.01)
      osc.start(t)
    }
  }

  // Matrix LFOs tap the raw oscillator before the legacy depth control.
  // A route owns only its depth nodes. Editing it never restarts a note.
  function updateMatrix(ctx: BaseAudioContext, v: Voice, p: SynthParams, smooth: boolean) {
    if (!p.routes.length && !v.connections.size) return
    const stale = new Map(v.connections)
    const t = Math.max(ctx.currentTime, v.t0)
    const constant = () => {
      if (!v.one) {
        v.one = ctx.createConstantSource()
        v.one.offset.value = 1
        v.srcs.push(v.one)
        if (smooth) v.one.start(t)
      }
      return v.one
    }
    for (const [index, { amount, source, target }] of activeRoutes(p.routes).entries()) {
      const lfo = source === 'lfo1' || source === 'lfo2'
      function send(param: AudioParam, scale: number, positive = false, lane = 0) {
        const id = index + ':' + source + ':' + target
        let group = v.connections.get(id)
        if (!group) {
          let input: AudioNode
          if (source === 'velocity') input = constant()
          else if (source === 'env1' || source === 'env2') {
            const envs = (v.envelopes ??= new Map<EnvelopeId, ModEnvelope>())
            let env = envs.get(source)
            if (!env) {
              env = startEnvelope(ctx, p, source, v.t0, t)
              envs.set(source, env)
            }
            input = env.node
          } else {
            const n = source === 'lfo1' ? 1 : 2
            let unit = v.lfos.find((l) => l.n === n)
            if (!unit) {
              addLfo(ctx, v, p, n, smooth)
              unit = v.lfos.at(-1)
            }
            if (!unit) return
            input = unit.osc
          }
          group = { input, nodes: new Map() }
          v.connections.set(id, group)
        }
        stale.delete(id)
        // One depth can feed every layer with the same scale. Balance
        // needs two lanes and stereo spread needs one per pan position.
        let depth = group.nodes.get(lane)
        const bias = lfo && positive
        const value = amount * scale * (source === 'velocity' ? v.velocity : bias ? 0.5 : 1)
        if (!depth) {
          depth = ctx.createGain()
          group.nodes.set(lane, depth)
          depth.gain.value = smooth ? 0 : value
          group.input.connect(depth)
          if (bias) {
            group.bias = constant()
            group.bias.connect(depth)
          }
        }
        // Reconnecting the same pair is idempotent per Web Audio.
        depth.connect(param)
        if (smooth) depth.gain.setTargetAtTime(value, t, 0.01)
      }
      switch (target) {
        case 'drive':
          if (v.drive.shape && p.drive_mix) {
            const base = DRIVE_MAX ** p.drive / DRIVE_MAX
            send(v.drive.shape.push.gain, amount > 0 ? 1 - base : base - 1 / DRIVE_MAX, true)
          }
          break
        case 'filter':
          send(v.filter.detune, 4800)
          break
        case 'gain':
          send(v.trem.gain, Math.max(0, 2 * tremLevel(p) - 1))
          break
        case 'mix': {
          const room =
            amount > 0
              ? Math.min(p.osc1_level, 1 - p.osc2_level)
              : Math.min(p.osc2_level, 1 - p.osc1_level)
          for (const layer of v.layers)
            for (const { gain, id } of layer.tones)
              send(
                gain.gain,
                ((id === 1 ? -1 : 1) * room * (layer.pan ? Math.SQRT2 : 1)) / v.layers.length,
                true,
                id
              )
          break
        }
        case 'morph':
          if (v.formants && p.formant_mix) send(v.formants.morph, 1)
          break
        case 'noise':
          if (v.noise) send(v.noise.gain, amount > 0 ? 1 - p.noise_level : p.noise_level, true)
          break
        case 'pitch':
          for (const layer of v.layers) for (const { osc } of layer.tones) send(osc.detune, 100)
          if (v.sub) send(v.sub.osc.detune, 100)
          if (v.pluck) send(v.pluck.detune, 100)
          break
        case 'spread':
          for (const layer of v.layers)
            if (layer.pan)
              send(
                layer.pan.pan,
                layer.position * (amount > 0 ? 1 - p.unison_width : p.unison_width),
                true,
                layer.position
              )
          break
        case 'table1':
        case 'table2':
          for (const layer of v.layers)
            for (const { id, osc } of layer.tones)
              if (target === 'table' + id && 'position' in osc) send(osc.position, 1)
          break
        case 'warp1':
        case 'warp2':
          for (const layer of v.layers)
            for (const { id, osc } of layer.tones)
              if (target === 'warp' + id && 'amount' in osc && p[`osc${id}_warp`] !== 'off')
                send(osc.amount, 1)
          break
      }
    }
    for (const [id, group] of stale) {
      for (const depth of group.nodes.values()) {
        group.input.disconnect(depth)
        group.bias?.disconnect(depth)
        depth.disconnect()
      }
      v.connections.delete(id)
    }
    if (v.envelopes)
      for (const [id, env] of v.envelopes) {
        if ([...v.connections.values()].some((group) => group.input === env.node)) continue
        env.node.stop()
        env.node.disconnect()
        v.envelopes.delete(id)
      }
  }

  // `time` defaults to the voice's own release (its params may differ from the live ones).
  function release(key: VoiceKey, time: number | undefined, at: number) {
    const v = voices.get(key)
    if (!v || !ctx) return
    v.bowOff = at
    voices.delete(key)
    time ??= v.own ? v.release : params.release
    const t = Math.max(at, ctx.currentTime)
    // Replace any interrupted ramp with one ending at the exact note-off level.
    if (v.envelopes)
      for (const env of v.envelopes.values()) {
        const offset = env.node.offset
        offset.cancelScheduledValues(t)
        offset.linearRampToValueAtTime(envAt(v, t, env), t)
        offset.linearRampToValueAtTime(0, t + env.release)
        env.node.stop(t + Math.min(time, env.release) + 0.05)
      }
    const g = v.amp.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(v.peak * envAt(v, t), t)
    g.linearRampToValueAtTime(0, t + time)
    if (v.fenv.amount) {
      const d = v.filter.detune
      d.cancelScheduledValues(t)
      d.setValueAtTime(v.fenv.amount * envAt(v, t, v.fenv), t)
      d.linearRampToValueAtTime(0, t + v.fenv.release)
    }
    for (const s of v.srcs) s.stop(t + time + 0.05)
    v.pluck?.stop(t + time + 0.05)
  }

  // `at` is an AudioContext time (defaults to now); `key` lets loop voices coexist
  // with live ones on the same pitch; `own` pins the voice to its own params (a
  // recorded loop's sound) instead of following the live controls. Master volume
  // stays global. `velocity` is how hard the note is played, 0-1.
  function noteOn(
    midi: number,
    at?: number,
    key: VoiceKey = midi,
    own: null | Partial<SynthParams> = null,
    velocity = 1,
    bend?: NoteBend,
    duration?: number,
    sung?: SungSyllable,
    lyricChord?: boolean
  ): void {
    const { ctx } = ensureContext()
    const p = own ? { ...DEFAULT_PARAMS, ...own } : params
    const t = Math.max(at ?? 0, ctx.currentTime)
    const fx = soundFx(fxName(key, own), p)
    applyFx(fx, p)
    // Unlabelled notes on the same lyric pad are additional carrier pitches.
    const bus =
      (sung || lyricChord) && p.vocoder_mix > 0 && vocoderReady(ctx)
        ? (fx.vocoder ??= { unit: createVocoder(ctx, fx.input, p), users: 0 })
        : null
    if (sung) {
      singer.sing(ctx, bus?.unit.speech ?? fx.input, key, sung, {
        at: t,
        bend,
        duration,
        midi,
        velocity
      })
      if (!bus) return
    }
    if (bus) bus.users++
    // Scheduled note-offs leave voices in alive until their release ends.
    // Exclude simultaneous chord tones and release tails from bow contact.
    let connected = false
    if (p.sound_mode === 'bow' && p.bow_articulation === 'legato') {
      for (const voice of alive) {
        if (
          voice.bowBody === p.bow_body &&
          source(voice.key) === source(key) &&
          t - voice.t0 >= CHORD &&
          voice.bowOff > t
        ) {
          connected = true
          break
        }
      }
    }
    const pluck =
      p.sound_mode !== 'synth'
        ? createPluck(ctx, t, p.sound_mode === 'bow' ? p : undefined, connected)
        : null
    if (voices.has(key)) release(key, undefined, t)
    const oldest = voices.keys().next()
    if (voices.size >= MAX_VOICES && !oldest.done) release(oldest.value, 0.01, ctx.currentTime)

    const layers: Layer[] = []
    const count = pluck
      ? 0
      : lowCpu()
        ? 1
        : Math.min(p.unison_count, 1 + (MAX_EXTRA_OSCILLATORS - extras) / 2)
    const filter = ctx.createBiquadFilter()
    const amp = ctx.createGain()
    const trem = ctx.createGain()
    const drive = createDrive(ctx, p, filter)

    const from = glideFrom(key, midi, t, p)
    for (let i = 0; i < count; i++) {
      const position = count === 1 ? 0 : (2 * i) / (count - 1) - 1
      const pan = count === 1 ? null : ctx.createStereoPanner()
      if (pan) {
        pan.channelCount = 1
        pan.connect(drive.level)
      }
      const tones = ([1, 2] as const).map((id) => {
        const table =
          p[`osc${id}_mode`] === 'wavetable' ? createTable(ctx, p[`osc${id}_bank`], t) : null
        const osc = table ?? ctx.createOscillator()
        const gain = ctx.createGain()
        osc.connect(gain).connect(pan ?? drive.level)
        return { gain, id, osc }
      })
      layers.push({ pan, position, tones })
    }
    const extra = Math.max(0, layers.length - 1) * 2
    extras += extra
    tuneLayers(layers, p, midi, t, false, from)
    if (pluck) {
      pluck.frequency.setValueAtTime(freq(from ?? midi, 0), t)
      if (from !== undefined)
        pluck.frequency.exponentialRampToValueAtTime(freq(midi, 0), t + p.glide)
      pluck.brightness.value = p.pluck_brightness
      pluck.decay.value = p.pluck_decay
      pluck.node.connect(drive.level)
    }
    filter.type = p.filter_type
    filter.frequency.value = p.filter_cutoff
    filter.Q.value = filterQ(p)

    // The sub and the noise join only notes that start with them turned up, so
    // a sound without them costs no extra nodes.
    let sub: Voice['sub'] = null
    if (!pluck && p.sub_level) {
      sub = { gain: ctx.createGain(), osc: ctx.createOscillator() }
      applyOsc(t, sub.osc, sub.gain, 'sub', midi, false, p, from)
      sub.osc.connect(sub.gain).connect(drive.level)
    }
    let noise: GainNode | null = null
    let hiss: AudioBufferSourceNode | null = null
    if (!pluck && (p.noise_level || routed(p.routes, 'noise'))) {
      noise = ctx.createGain()
      noise.gain.value = p.noise_level
      hiss = ctx.createBufferSource()
      hiss.buffer = noiseBuffer(ctx)
      hiss.loop = true
      hiss.connect(noise).connect(drive.level)
    }
    const preview = !own || source(key) === 'speech' ? speech : null
    filter
      .connect(amp)
      .connect(trem)
      .connect(bus?.unit.carrier ?? preview?.carrier ?? fx.input)
    trem.gain.value = tremLevel(p)

    // Velocity scales the envelope's peak, so a softer note is quieter all through.
    const { decay, sustain } = p
    const short =
      p.sound_mode === 'bow' &&
      (p.bow_articulation === 'pizzicato' || p.bow_articulation === 'staccato')
    const attack = connected || short ? Math.min(0.006, p.attack) : p.attack
    const peak = HEADROOM * velocity
    amp.gain.setValueAtTime(0, t)
    amp.gain.linearRampToValueAtTime(peak, t + attack)
    amp.gain.linearRampToValueAtTime(peak * sustain, t + attack + decay)

    // The filter envelope moves the cutoff's detune; a filter LFO adds on top.
    // `filter_velocity` lets a softer note open it less: at 1, the sweep follows
    // velocity all the way; at 0, every note sweeps the full amount.
    const fenv: FilterEnv = {
      amount: p.filter_env_amount * 1200 * (1 - p.filter_velocity * (1 - velocity)),
      attack: p.filter_attack,
      decay: p.filter_decay,
      release: p.filter_release,
      sustain: p.filter_sustain
    }
    shift?.connect(filter.detune)
    if (fenv.amount) {
      filter.detune.setValueAtTime(0, t)
      filter.detune.linearRampToValueAtTime(fenv.amount, t + fenv.attack)
      filter.detune.linearRampToValueAtTime(
        fenv.amount * fenv.sustain,
        t + fenv.attack + fenv.decay
      )
    }

    // The pitch envelope: an offset on the oscillators' detune, falling in a
    // straight line of cents (a curve in pitch) from the amount to nothing.
    // Pitch LFOs and glide work on top of it.
    const srcs: (AudioScheduledSourceNode | TableSource)[] = layers.flatMap((layer) =>
      layer.tones.map((tone) => tone.osc)
    )
    if (sub) srcs.push(sub.osc)
    if (p.pitch_env_amount) {
      const penv = ctx.createConstantSource()
      penv.offset.setValueAtTime(p.pitch_env_amount * 100, t)
      penv.offset.linearRampToValueAtTime(0, t + p.pitch_env_decay)
      if (pluck) penv.connect(pluck.detune)
      for (const layer of layers) for (const { osc } of layer.tones) penv.connect(osc.detune)
      if (sub) penv.connect(sub.osc.detune)
      srcs.push(penv)
    }
    if (bend && duration !== undefined && duration > 0) {
      const [into, out] = bendDurations(bend, duration)
      if (into || out) {
        const pitch = ctx.createConstantSource()
        pitch.offset.setValueAtTime(into ? (bend.in?.semitones ?? 0) * 100 : 0, t)
        if (into) pitch.offset.linearRampToValueAtTime(0, t + into)
        if (out) {
          // Do not replace the in-ramp's endpoint when the two ramps meet.
          if (duration - out > into) pitch.offset.setValueAtTime(0, t + duration - out)
          pitch.offset.linearRampToValueAtTime((bend.out?.semitones ?? 0) * 100, t + duration)
        }
        if (pluck) pitch.connect(pluck.detune)
        for (const layer of layers) for (const { osc } of layer.tones) pitch.connect(osc.detune)
        if (sub) pitch.connect(sub.osc.detune)
        srcs.push(pitch)
      }
    }
    const v: Voice = {
      amp,
      attack,
      bowBody: p.sound_mode === 'bow' && !short ? p.bow_body : undefined,
      bowOff: Infinity,
      cleanup,
      connections: new Map(),
      decay,
      drift: null,
      drive,
      fenv,
      filter,
      formants: null,
      key,
      layers,
      lfos: [],
      midi,
      noise,
      own: !!own,
      peak,
      pluck,
      release: p.release,
      srcs,
      sub,
      sustain,
      t0: t,
      trem,
      velocity
    }
    updateFormants(ctx, v, p, t, false)
    for (const n of LFOS) if (lfoParams(p, n).depth !== 0) addLfo(ctx, v, p, n, false)
    updateMatrix(ctx, v, p, false)
    let cleaned = false
    function cleanup() {
      if (cleaned) return
      cleaned = true
      if (v.envelopes)
        for (const env of v.envelopes.values()) {
          env.node.stop()
          env.node.disconnect()
        }
      for (const group of v.connections.values())
        for (const depth of group.nodes.values()) depth.disconnect()
      if (bus && --bus.users === 0) {
        bus.unit.close()
        delete fx.vocoder
      }
      v.drift?.depth.disconnect()
      v.drift?.split.disconnect()
      v.formants?.close()
      extras -= extra
      alive.delete(v)
      if (voices.get(v.key) === v) voices.delete(v.key)
      for (const s of srcs) s.stop(ctx.currentTime)
      if (pluck) {
        pluck.stop(ctx.currentTime)
        pluck.node.disconnect()
        pluck.node.port.close()
      }
      ;[
        ...srcs,
        ...layers.flatMap(({ pan, tones }) => [
          ...tones.map((tone) => tone.gain),
          ...(pan ? [pan] : [])
        ]),
        ...(sub ? [sub.gain] : []),
        ...(v.noise ? [v.noise] : []),
        drive.level,
        ...(drive.shape ? [drive.shape.push, drive.shape.shaper, drive.shape.wet] : []),
        drive.dc,
        ...(drive.straight ? [drive.straight] : []),
        drive.dry,
        ...(drive.bypass ? [drive.bypass] : []),
        filter,
        amp,
        trem,
        ...v.lfos.map((l) => l.depth)
      ].forEach((n) => n.disconnect())
      shift?.disconnect(filter.detune)
    }
    const first = layers[0]?.tones[0]?.osc
    if (first) first.onended = cleanup
    if (pluck) pluck.onended = cleanup
    for (const s of srcs) if ('start' in s) s.start(t)
    updateDrift(ctx, v, p, t, false)
    if (hiss) {
      // From a random point in the shared second, so notes played together don't
      // hiss in step (which would comb-filter them).
      hiss.start(t, Math.random() * (hiss.buffer?.duration ?? 0))
      srcs.push(hiss)
    }

    alive.add(v)
    voices.set(key, v)
  }

  function noteOff(key: VoiceKey, at?: number): void {
    if (!ctx) return
    const t = Math.max(at ?? ctx.currentTime, ctx.currentTime)
    const last = lastNotes.get(source(key))
    if (last?.key === key) last.off = t
    release(key, undefined, t)
    singer.stop(t, (sung) => sung === key)
  }

  // Speak uses held keys, or a short-lived demonstration chord if none
  // are held. Never send another pad or an effect return into the carrier.
  let speech: null | ReturnType<typeof createVocoder> = null
  const demoKeys = ['speech:48', 'speech:55', 'speech:63']
  function stopSpeech() {
    if (!speech) return
    for (const key of demoKeys) if (voices.has(key)) release(key, 0.01, ctx?.currentTime ?? 0)
    speech.close()
    speech = null
    const live = fxs.get('live')
    if (live)
      for (const v of alive)
        if (!v.own) {
          v.trem.disconnect()
          v.trem.connect(live.input)
        }
  }
  function speakThrough(p: SynthParams) {
    stopSpeech()
    const { ctx } = ensureContext()
    if (!p.vocoder_mix || !vocoderReady(ctx)) return null
    const fx = soundFx('live', params)
    speech = createVocoder(ctx, fx.input, p)
    let held = false
    for (const v of voices.values())
      if (!v.own) {
        v.trem.disconnect()
        v.trem.connect(speech.carrier)
        held = true
      }
    if (!held) demoKeys.forEach((key, i) => noteOn([48, 55, 63][i] ?? 48, undefined, key, p))
    return speech.speech
  }

  function allNotesOff(): void {
    stopSpeech()
    if (ctx) singer.stop(ctx.currentTime)
    for (const key of [...voices.keys()]) noteOff(key)
  }

  // Silence voices matching `match(key)` that are scheduled but haven't started yet,
  // even if their release is already scheduled. Started voices are left alone.
  function cancelPending(match: (key: VoiceKey) => boolean): void {
    if (!ctx) return
    singer.cancelPending(ctx.currentTime, match)
    for (const v of alive) {
      if (v.t0 <= ctx.currentTime || !match(v.key)) continue
      v.cleanup()
    }
  }

  function now(): number {
    return ensureContext().ctx.currentTime
  }

  function updateDrift(
    ctx: BaseAudioContext,
    v: Voice,
    p: SynthParams,
    t: number,
    smooth: boolean
  ) {
    if (v.layers.length < 2) return
    if (!v.drift && p.unison_drift > 0) {
      const source = ctx.createBufferSource()
      source.buffer = driftPattern(ctx, v.layers.length)
      source.loop = true
      source.playbackRate.value = 1 / 16
      const depth = ctx.createGain()
      depth.gain.value = smooth ? 0 : p.unison_drift
      const split = ctx.createChannelSplitter(v.layers.length)
      source.connect(depth).connect(split)
      v.layers.forEach((layer, i) => {
        for (const { osc } of layer.tones) split.connect(osc.detune, i)
      })
      source.start(t, Math.random() * source.buffer.duration)
      v.srcs.push(source)
      v.drift = { depth, split }
    }
    if (smooth) v.drift?.depth.gain.setTargetAtTime(p.unison_drift, t, 0.02)
  }

  function updateFormants(
    ctx: BaseAudioContext,
    v: Voice,
    p: SynthParams,
    t: number,
    smooth: boolean
  ) {
    if (!v.formants && p.formant_mix > 0) {
      const sources: AudioNode[] = []
      for (const layer of v.layers) {
        if (layer.pan) sources.push(layer.pan)
        else for (const tone of layer.tones) sources.push(tone.gain)
      }
      if (v.noise) sources.push(v.noise)
      if (v.pluck) sources.push(v.pluck.node)
      v.formants = createFormants(ctx, sources, v.drive.level, t)
      for (const lfo of v.lfos) if (lfo.target === 'morph') routeLfo(v, lfo, 'morph')
    }
    v.formants?.update(p, t, smooth)
  }

  // Sounding voices take on changed settings, gliding so nothing clicks.
  function follow(ctx: BaseAudioContext, v: Voice, p: SynthParams, t: number): void {
    updateDrift(ctx, v, p, Math.max(t, v.t0), true)
    updateFormants(ctx, v, p, Math.max(t, v.t0), true)
    v.filter.frequency.setTargetAtTime(p.filter_cutoff, t, 0.01)
    v.filter.type = p.filter_type
    v.filter.Q.setTargetAtTime(filterQ(p), t, 0.01)
    for (const n of LFOS) {
      const { beats, depth, rate, target } = lfoParams(p, n)
      const lfo = v.lfos.find((l) => l.n === n)
      if (!lfo) {
        if (depth !== 0) addLfo(ctx, v, p, n, true)
        continue
      }
      if (lfo.target !== target) {
        // Targets use different units: cents must not become an amplitude gain.
        const at = Math.max(t, v.t0)
        lfo.depth.gain.cancelScheduledValues(at)
        lfo.depth.gain.setValueAtTime(0, at)
        routeLfo(v, lfo, target)
      }
      lfo.beats = beats
      lfo.osc.frequency.setTargetAtTime(lfoHz(rate, beats, bpm), t, 0.01)
      lfo.depth.gain.setTargetAtTime(lfoSwing(p, n), Math.max(t, v.t0), 0.01)
    }
    v.trem.gain.setTargetAtTime(tremLevel(p), t, 0.01)
    updateDrive(ctx, v.drive, p, t, v.pluck ? 'pluck' : 'synth')
    tuneLayers(v.layers, p, v.midi, t, true)
    if (v.pluck) {
      v.pluck.updateBow?.(p)
      v.pluck.brightness.setTargetAtTime(p.pluck_brightness, t, 0.01)
      v.pluck.decay.setTargetAtTime(p.pluck_decay, t, 0.01)
    }
    if (v.sub) applyOsc(t, v.sub.osc, v.sub.gain, 'sub', v.midi, true, p)
    if (!v.pluck && !v.noise && routed(p.routes, 'noise')) {
      const hiss = ctx.createBufferSource()
      v.noise = ctx.createGain()
      v.noise.gain.value = p.noise_level
      hiss.buffer = noiseBuffer(ctx)
      hiss.loop = true
      hiss.connect(v.noise).connect(v.drive.level)
      hiss.start(Math.max(t, v.t0))
      v.srcs.push(hiss)
    }
    updateMatrix(ctx, v, p, true)
    v.noise?.gain.setTargetAtTime(p.noise_level, t, 0.01)
  }

  function setParams(p: Partial<SynthParams>): void {
    params = { ...params, ...p }
    if (!ctx || !master) return
    const t = ctx.currentTime
    master.gain.setTargetAtTime(params.volume, t, 0.01)
    const live = fxs.get('live')
    if (live) applyFx(live, params)
    for (const v of voices.values()) if (!v.own) follow(ctx, v, params, t)
  }

  // A loop's new sound (`own`, as given to noteOn) for its voices already sounding:
  // those keyed with `prefix`.
  function setOwnParams(prefix: string, own: Partial<SynthParams>): void {
    if (!ctx) return
    const p = { ...DEFAULT_PARAMS, ...own }
    const fx = fxs.get(source(prefix))
    if (fx) applyFx(fx, p)
    for (const v of voices.values()) {
      if (!v.own || typeof v.key !== 'string' || !v.key.startsWith(prefix)) continue
      v.release = p.release
      follow(ctx, v, p, ctx.currentTime)
    }
  }

  // Synced LFOs on every sounding note (released ones too, while they ring) speed
  // up or slow down with the tempo; free ones don't change.
  function setTempo(next: number): void {
    bpm = next
    if (!ctx) return
    for (const fx of fxs.values()) applyFx(fx, fx.p)
    const t = ctx.currentTime
    for (const v of alive) {
      for (const lfo of v.lfos) {
        if (lfo.beats !== null) lfo.osc.frequency.setTargetAtTime(bpm / 60 / lfo.beats, t, 0.01)
      }
    }
  }

  // Detach from the shared AudioContext (it outlives this component).
  function close(): void {
    stopSpeech()
    for (const v of alive) v.cleanup()
    singer.close()
    master?.disconnect()
    master = null
    for (const fx of fxs.values()) {
      fx.input.disconnect()
      fx.chorus?.unit.stop()
    }
    fxs.clear()
    shift?.stop()
    shift = null
    ctx = null
    voices.clear()
    alive.clear()
  }

  // Arranger automation: shifts every sounding and new note's cutoff, in octaves,
  // along `ramp` from audio time t0 to t1; null puts it back to none at t0.
  function automateFilter(ramp: null | Ramp, t0: number, t1: number): void {
    if (!ramp && !shift) return
    const { offset } = filterShift()
    if (ramp) rampThrough(offset, [ramp[0] * 1200, ramp[1] * 1200], t0, t1)
    else offset.setValueAtTime(0, t0)
  }

  // The song stopped: the shift glides back to none now.
  function stopAutomation(): void {
    if (shift && ctx) settle(shift.offset, ctx.currentTime, 0)
  }

  // Made the first time a song automates the filter, and joined to every note alive.
  function filterShift(): ConstantSourceNode {
    if (!shift) {
      const { ctx } = ensureContext()
      const created = ctx.createConstantSource()
      created.offset.value = 0
      created.start()
      for (const v of alive) created.connect(v.filter.detune)
      shift = created
    }
    return shift
  }

  return {
    allNotesOff,
    automateFilter,
    cancelPending,
    close,
    noteOff,
    noteOn,
    now,
    prepareSung: (sung, midi, duration, bend) =>
      singer.prepare(ensureContext().ctx, sung, midi, duration, bend),
    ready: async () => {
      const context = ensureContext().ctx
      await Promise.all([
        preparePluck(context),
        prepareTables(context).catch(() => undefined),
        prepareVocoder(context)
      ])
    },
    setOwnParams,
    setParams,
    setTempo,
    speakThrough,
    stopAutomation,
    stopSpeech,
    voiceCounts: () => ({ alive: alive.size, extraOscillators: extras, held: voices.size })
  }
}

function oscSpec(
  p: SynthParams,
  n: OscId
): { detune: number; level: number; octave: number; wave: Wave } {
  if (n === 'sub') {
    return { detune: p.osc1_detune, level: p.sub_level, octave: p.osc1_octave - 1, wave: 'sine' }
  }
  return {
    detune: p[`osc${n}_detune`],
    level: p[`osc${n}_level`],
    octave: p[`osc${n}_octave`],
    wave: p[`osc${n}_wave`]
  }
}
