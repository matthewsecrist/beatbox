import { DEFAULT_VOICE, ratios, type VoiceSettings } from './characters.js'
import { type LyricToken, type Phoneme, type Syllable, VOWELS } from './lyrics.js'

// A formant speech synthesizer: a buzz (voicing) and noise (breath) shaped by the
// moving resonances of a vocal tract, plus separately coloured noise for the hiss of
// fricatives and the bursts of stops. Pure maths on arrays, so it runs anywhere.
// Vowel and consonant resonances start from the published measurements in Klatt,
// "Software for a cascade/parallel formant synthesizer" (JASA, 1980).

// Enough for the hiss of S; the audio context resamples on playback.
export const SPEECH_RATE = 22050
// Longest text the preview takes, which bounds the time and memory of a render.
export const MAX_SPEECH_CHARS = 200

const PITCH = 112 // Hz, an unstressed syllable
const FRAME = 0.002 // s between updates of the vocal tract
const PAUSE = { long: 0.42, short: 0.2 } // s

// Noise colour: two peaks (centre Hz, bandwidth Hz, level), then unfiltered level.
type Noise = readonly [number, number, number, number, number, number, number]
// First three resonances and their bandwidths, in Hz.
type Tract = readonly [number, number, number, number, number, number]

const SILENT: Noise = [2000, 1000, 0, 5000, 1000, 0, 0]

export interface Segment {
  breath: number
  duration: number // s
  // How long its sound takes to come in, in seconds: instant for a burst.
  fade: number
  // How strongly its tract pulls on a neighbour's at the join (vowels yield).
  firmness: number
  nasal: number
  noise: Noise
  phoneme: null | Phoneme // null: a pause
  pitch: number // Hz
  tract: Tract
  voice: number
}

const TRACTS: Record<Phoneme, Tract> = {
  AA: [710, 1150, 2600, 100, 70, 160],
  AE: [660, 1700, 2450, 70, 110, 220],
  AH: [620, 1220, 2550, 80, 60, 140],
  AO: [580, 900, 2570, 90, 80, 80],
  AW: [660, 1230, 2550, 80, 70, 140],
  AY: [680, 1200, 2550, 90, 70, 180],
  B: [200, 900, 2150, 60, 110, 130],
  CH: [300, 1800, 2700, 150, 90, 250],
  D: [200, 1700, 2600, 60, 100, 170],
  DH: [270, 1290, 2540, 60, 80, 170],
  EH: [550, 1720, 2500, 60, 90, 200],
  ER: [470, 1270, 1600, 90, 60, 110],
  EY: [480, 1800, 2520, 70, 100, 200],
  F: [340, 1100, 2080, 200, 120, 150],
  G: [200, 1990, 2600, 60, 150, 280],
  HH: [500, 1500, 2500, 150, 120, 200],
  IH: [420, 1900, 2570, 50, 100, 140],
  IY: [290, 2200, 2980, 50, 150, 300],
  JH: [260, 1800, 2700, 60, 80, 250],
  K: [250, 1990, 2600, 200, 160, 330],
  L: [340, 1050, 2880, 50, 100, 280],
  M: [300, 1100, 2130, 50, 200, 200],
  N: [280, 1700, 2650, 60, 120, 160],
  NG: [300, 2000, 2700, 50, 250, 300],
  OW: [540, 1000, 2350, 80, 70, 70],
  OY: [550, 900, 2400, 80, 50, 130],
  P: [300, 900, 2150, 250, 150, 220],
  R: [330, 1060, 1400, 70, 100, 120],
  S: [320, 1600, 2580, 200, 80, 200],
  SH: [300, 1840, 2700, 200, 100, 300],
  T: [300, 1700, 2600, 250, 120, 250],
  TH: [320, 1290, 2540, 200, 90, 200],
  UH: [460, 1120, 2350, 70, 90, 80],
  UW: [330, 1050, 2230, 65, 110, 140],
  V: [230, 1100, 2080, 60, 90, 120],
  W: [290, 640, 2200, 50, 80, 60],
  Y: [270, 2250, 3020, 45, 200, 400],
  Z: [240, 1600, 2580, 70, 60, 180],
  ZH: [270, 1840, 2700, 70, 80, 250]
}

// Where the diphthongs glide to.
const GLIDES: Partial<Record<Phoneme, Tract>> = {
  AW: [400, 860, 2350, 80, 70, 80],
  AY: [380, 2050, 2600, 70, 100, 180],
  EY: [330, 2200, 2700, 55, 100, 200],
  OW: [390, 780, 2300, 70, 70, 70],
  OY: [360, 1950, 2500, 60, 80, 160]
}

const NOISES: Partial<Record<Phoneme, Noise>> = {
  CH: [2700, 500, 0.8, 4300, 1200, 0.5, 0],
  DH: [1400, 900, 0.05, 6000, 3000, 0.08, 0.01],
  F: [1400, 1500, 0.08, 6000, 6000, 0.1, 0.05],
  JH: [2700, 500, 0.6, 4300, 1200, 0.35, 0],
  S: [5200, 900, 0.5, 7800, 1600, 0.6, 0],
  SH: [2650, 450, 0.75, 4200, 1300, 0.45, 0],
  TH: [1500, 1200, 0.05, 6200, 3500, 0.12, 0.02],
  V: [1500, 1500, 0.02, 7500, 4000, 0.05, 0.01],
  Z: [5200, 900, 0.3, 7800, 1600, 0.35, 0],
  ZH: [2650, 450, 0.45, 4200, 1300, 0.25, 0]
}
// The bursts of stops. K and G ring near the next vowel's second resonance instead.
const BURSTS: Partial<Record<Phoneme, Noise>> = {
  B: [700, 700, 0.35, 2500, 2500, 0.08, 0.02],
  D: [3600, 1200, 0.5, 5500, 2000, 0.3, 0],
  P: [800, 800, 0.4, 2500, 2500, 0.12, 0.04],
  T: [3500, 1500, 1.2, 5500, 2500, 1, 0]
}

const DURATIONS: Record<Phoneme, number> = {
  AA: 0.19,
  AE: 0.18,
  AH: 0.13,
  AO: 0.19,
  AW: 0.23,
  AY: 0.22,
  B: 0.07,
  CH: 0.05,
  D: 0.06,
  DH: 0.055,
  EH: 0.14,
  ER: 0.17,
  EY: 0.19,
  F: 0.11,
  G: 0.065,
  HH: 0.07,
  IH: 0.12,
  IY: 0.16,
  JH: 0.045,
  K: 0.07,
  L: 0.075,
  M: 0.08,
  N: 0.075,
  NG: 0.09,
  OW: 0.2,
  OY: 0.24,
  P: 0.08,
  R: 0.08,
  S: 0.12,
  SH: 0.125,
  T: 0.07,
  TH: 0.1,
  UH: 0.12,
  UW: 0.17,
  V: 0.07,
  W: 0.075,
  Y: 0.065,
  Z: 0.09,
  ZH: 0.09
}

const VOWEL_SET: ReadonlySet<string> = new Set(VOWELS)
export const isVowel = (phoneme: Phoneme): boolean => VOWEL_SET.has(phoneme)
export const STOPS: ReadonlySet<Phoneme> = new Set(['B', 'CH', 'D', 'G', 'JH', 'K', 'P', 'T'])
const VOICED_STOPS: ReadonlySet<Phoneme> = new Set(['B', 'D', 'G', 'JH'])
const NASALS: ReadonlySet<Phoneme> = new Set(['M', 'N', 'NG'])
const SONORANTS: ReadonlySet<Phoneme> = new Set(['L', 'R', 'W', 'Y'])

interface Sound {
  nucleus: boolean
  phoneme: Phoneme
  stress: 0 | 1 | 2
}

// By stress: none, primary, secondary.
const STRESS = {
  0: { length: 0.7, level: 0.8 },
  1: { length: 1.1, level: 1 },
  2: { length: 0.95, level: 0.9 }
} as const

const NEUTRAL: Tract = [500, 1500, 2500, 80, 100, 160]

// What surrounds a timeline, and what it's sung on.
export interface Voicing {
  // The sounds it runs on from and into without a breath, which its ends bend towards.
  after?: Segment | undefined
  before?: Segment | undefined
  character?: undefined | VoiceSettings
  // Hz at a time in seconds, in place of the segments' own pitches.
  pitchAt?: (time: number) => number
  // Seconds it rings on past its last segment.
  tail?: number
}

// Noise through a band-pass whose peak keeps the same level at any width.
class Band {
  private a1 = 0
  private a2 = 0
  private gain = 0
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0

  next(x: number): number {
    const y = this.gain * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    return y
  }

  tune(hz: number, bandwidth: number): void {
    const w = (2 * Math.PI * hz) / SPEECH_RATE
    const alpha = (Math.sin(w) * bandwidth) / (2 * hz)
    this.gain = alpha / (1 + alpha)
    this.a1 = (-2 * Math.cos(w)) / (1 + alpha)
    this.a2 = (1 - alpha) / (1 + alpha)
  }
}

// A two-pole resonance (unity gain at DC), or with `notch` its inverse.
class Resonator {
  private a = 1
  private b = 0
  private c = 0
  private y1 = 0
  private y2 = 0

  constructor(private readonly notch = false) {}

  next(x: number): number {
    const y = this.notch
      ? (x - this.b * this.y1 - this.c * this.y2) / this.a
      : this.a * x + this.b * this.y1 + this.c * this.y2
    this.y2 = this.y1
    this.y1 = this.notch ? x : y
    return y
  }

  tune(hz: number, bandwidth: number): void {
    const r = Math.exp((-Math.PI * bandwidth) / SPEECH_RATE)
    this.c = -r * r
    this.b = 2 * r * Math.cos((2 * Math.PI * hz) / SPEECH_RATE)
    this.a = 1 - this.b - this.c
  }
}

// The timeline of a phrase: what the voice does, for how long, in order. Pauses at
// either end are dropped.
export function planSpeech(tokens: LyricToken[]): Segment[] {
  const out: Segment[] = []
  let phrase: Sound[] = []
  let pause: 'long' | 'short' | null = null
  const flush = () => {
    if (!phrase.length) return
    if (pause && out.length)
      out.push(segment(null, NEUTRAL, PITCH, { duration: PAUSE[pause], firmness: 0 }))
    out.push(...planPhrase(phrase))
    phrase = []
    pause = null
  }
  for (const token of tokens) {
    if (token.kind === 'pause') {
      flush()
      if (pause !== 'long') pause = token.length
      continue
    }
    for (const { phonemes, stress } of token.syllables)
      for (const phoneme of phonemes) phrase.push({ nucleus: isVowel(phoneme), phoneme, stress })
  }
  flush()
  return out
}

// The timeline of one syllable on its own, at the lengths it's spoken with.
export const planSyllable = ({ phonemes, stress }: Syllable): Segment[] =>
  planPhrase(phonemes.map((phoneme) => ({ nucleus: isVowel(phoneme), phoneme, stress })))

function planPhrase(sounds: Sound[]): Segment[] {
  const lastNucleus = sounds.findLastIndex((s) => s.nucleus)
  return sounds.flatMap((sound, i) => {
    const { phoneme, stress } = sound
    const before = sounds[i - 1]
    const after = sounds[i + 1]
    // A robot's melody: a step up on stressed syllables, a step down to finish.
    const pitch = PITCH * (i >= lastNucleus ? 0.88 : 1) * (stress === 1 ? 1.14 : 1)
    const duration = DURATIONS[phoneme]
    const tract = TRACTS[phoneme]
    const make = (rest: Partial<Segment> & { duration: number }, shape = tract) =>
      segment(phoneme, shape, pitch, rest)

    if (sound.nucleus) {
      const long = duration * STRESS[stress].length * (i === lastNucleus ? 1.35 : 1)
      const glide = GLIDES[phoneme]
      const vowel = { fade: 0.008, firmness: 1, voice: STRESS[stress].level }
      if (!glide) return [make({ ...vowel, duration: long })]
      return [
        make({ ...vowel, duration: long * 0.5 }),
        make({ ...vowel, duration: long * 0.5 }, glide)
      ]
    }
    if (NASALS.has(phoneme))
      return [make({ duration: duration * (after ? 1 : 1.4), firmness: 4, nasal: 1, voice: 0.55 })]
    if (SONORANTS.has(phoneme))
      return [make({ duration: duration * (after ? 1 : 1.3), fade: 0.02, firmness: 2, voice: 0.7 })]
    // Breath takes the shape of the vowel it leads into.
    if (phoneme === 'HH')
      return [make({ breath: 0.5, duration, firmness: 0.2 }, after ? TRACTS[after.phoneme] : tract)]
    if (!STOPS.has(phoneme)) {
      const voiced = phoneme === 'V' || phoneme === 'DH' || phoneme === 'Z' || phoneme === 'ZH'
      return [make({ duration, noise: NOISES[phoneme] ?? SILENT, voice: voiced ? 0.35 : 0 })]
    }
    return planStop(sound, before, after, pitch)
  })
}

// A stop: the mouth shuts, then bursts open, with a puff of breath before the voice
// comes back after a P, T or K that starts a syllable.
function planStop(
  { phoneme, stress }: Sound,
  before: Sound | undefined,
  after: Sound | undefined,
  pitch: number
): Segment[] {
  const voiced = VOICED_STOPS.has(phoneme)
  const velar = phoneme === 'K' || phoneme === 'G'
  const opens = !!after && (after.nucleus || SONORANTS.has(after.phoneme))
  const neighbour = opens ? after : before
  const near = neighbour ? TRACTS[neighbour.phoneme] : NEUTRAL
  const peak = Math.max(900, Math.min(2400, near[1] * 1.1))
  const tract: Tract = velar
    ? [voiced ? 200 : 280, peak, Math.max(2200, peak + 300), 100, 150, 250]
    : TRACTS[phoneme]
  const make = (rest: Partial<Segment> & { duration: number }) =>
    segment(phoneme, tract, pitch, rest)
  const closure = make({ duration: DURATIONS[phoneme], voice: voiced && before ? 0.12 : 0 })
  if (phoneme === 'CH' || phoneme === 'JH')
    return [
      closure,
      make({
        duration: voiced ? 0.06 : 0.095,
        fade: 0.003,
        noise: NOISES[phoneme] ?? SILENT,
        voice: voiced ? 0.25 : 0
      })
    ]
  const noise: Noise = velar
    ? [peak, 350, voiced ? 0.55 : 1.4, 4500, 1500, 0.3, 0]
    : (BURSTS[phoneme] ?? SILENT)
  const burst = make({
    breath: voiced ? 0 : 0.2,
    duration: voiced ? 0.012 : velar ? 0.025 : 0.018,
    fade: 0.001,
    noise,
    voice: voiced ? 0.2 : 0
  })
  if (voiced) return [closure, burst]
  // No puff after S ("speak"), and only a little when nothing voiced follows.
  const puff = before?.phoneme === 'S' ? 0.008 : !opens ? 0.02 : stress === 1 ? 0.05 : 0.035
  return [closure, burst, make({ breath: 0.4, duration: puff, fade: 0.004, firmness: 2 })]
}

function segment(
  phoneme: null | Phoneme,
  tract: Tract,
  pitch: number,
  rest: Partial<Segment> & { duration: number }
): Segment {
  return {
    breath: 0,
    fade: 0.012,
    firmness: 3,
    nasal: 0,
    noise: SILENT,
    phoneme,
    pitch,
    tract,
    voice: 0,
    ...rest
  }
}

const NASAL_HZ = 270
const NASAL_NOTCH = 180 // Hz the notch moves up while the nose is open
const HIGH_FORMANTS = [
  [3400, 250],
  [4200, 300],
  [5200, 500]
] as const
const OPEN = 0.6 // share of each cycle the vocal folds are open
const BREATH = 0.35 // breath noise against the voice, at the same level
const BRIGHT = 0.4 // tilts the voice towards its upper resonances
const HISS = 0.5 // fricatives and bursts against the voice
const PEAK = 0.7

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)

// Renders a timeline to samples at SPEECH_RATE, peaking at PEAK.
export function renderSpeech(
  plan: Segment[],
  character = DEFAULT_VOICE
): Float32Array<ArrayBuffer> {
  const out = synthesize(
    plan.map((s) =>
      s.phoneme && !isVowel(s.phoneme)
        ? { ...s, duration: s.duration * character.voice_consonants }
        : s
    ),
    { character }
  )
  let peak = 0
  for (const x of out) peak = Math.max(peak, Math.abs(x))
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] = ((out[i] ?? 0) / peak) * PEAK
  return out
}

// A timeline's samples at whatever level they come out. The noise is seeded, so the
// same phrase always sounds (and tests) the same.
export function synthesize(
  plan: Segment[],
  { after, before: lead, character = DEFAULT_VOICE, pitchAt, tail = 0.04 }: Voicing = {}
): Float32Array<ArrayBuffer> {
  const last = plan.at(-1)
  if (!last) return new Float32Array(0)
  const segments = [
    ...plan,
    segment(null, after?.tract ?? last.tract, last.pitch, {
      duration: tail,
      fade: tail * 0.75,
      firmness: after?.firmness ?? 0
    })
  ]
  const ends: number[] = []
  let total = 0
  for (const s of segments) ends.push((total += s.duration))
  const out = new Float32Array(Math.ceil(total * SPEECH_RATE))

  const formants = [0, 1, 2].map(() => new Resonator())
  const fixed = HIGH_FORMANTS.map(([hz, bandwidth]) => {
    const r = new Resonator()
    r.tune(hz, bandwidth)
    return r
  })
  const nasalPole = new Resonator()
  nasalPole.tune(NASAL_HZ, 100)
  const nasalZero = new Resonator(true)
  const cascade = [nasalZero, nasalPole, ...formants, ...fixed]
  const low = new Band()
  const high = new Band()

  const frame = Math.round(FRAME * SPEECH_RATE)
  let seed = 1
  // One shared tract and noise path keeps every attack sample-aligned. Only
  // the excitation phases multiply, with no additional Web Audio voices.
  const frequencies = ratios(character)
  const phases = new Float64Array(frequencies.length)
  const norm = 1 / Math.sqrt(frequencies.length)
  const shift = 2 ** (character.voice_formant / 12)
  const width = character.voice_transition / 1000
  const air = character.voice_breath
  let phase = 0
  let index = 0
  let previous = 0
  for (let start = 0; start < out.length; start += frame) {
    const time = start / SPEECH_RATE
    while (index < segments.length - 1 && time >= (ends[index] ?? 0)) index++
    const now = segments[index] ?? last
    const before = segments[index - 1] ?? lead
    const into = time - (ends[index] ?? 0) + now.duration
    const tract = tractAt(now, before, segments[index + 1], into, width)
    if (shift !== 1) for (let j = 0; j < 3; j++) tract[j] = (tract[j] ?? 0) * shift
    // Sung high, the mouth opens so its first resonance keeps up with the note.
    const sung = pitchAt && Math.min(pitchAt(time), SPEECH_RATE * 0.4)
    if (sung) tract[0] = Math.max(tract[0] ?? 0, sung)
    formants.forEach((f, i) => f.tune(tract[i] ?? 0, tract[i + 3] ?? 100))

    // Levels follow the segment, fading in from the one before (or from silence).
    const t = Math.min(1, (into + FRAME) / now.fade)
    const voice = mix(before?.voice ?? 0, now.voice, t)
    const breath = mix(before?.breath ?? 0, now.breath, t) * BREATH
    const nasal = mix(before?.nasal ?? 0, now.nasal, t)
    nasalZero.tune(NASAL_HZ + NASAL_NOTCH * nasal, 100)
    const vibrato =
      2 **
      ((character.voice_vibrato * Math.sin(2 * Math.PI * 5.3 * time) * Math.min(1, time / 0.16)) /
        1200)
    const step =
      (vibrato * (sung ?? mix(before?.pitch ?? now.pitch, now.pitch, Math.min(1, into / 0.03)))) /
      SPEECH_RATE
    const old = before?.noise ?? SILENT
    const colour = now.noise === SILENT ? old : now.noise
    low.tune(colour[0], colour[1])
    high.tune(colour[3], colour[4])
    const lowLevel = mix(old[2], now.noise[2], t)
    const highLevel = mix(old[5], now.noise[5], t)
    const flat = mix(old[6], now.noise[6], t)

    const end = Math.min(out.length, start + frame)
    for (let i = start; i < end; i++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      const noise = (seed >>> 0) / 2147483648 - 1
      // The slope of the air flow through the vocal folds: a swell, then a snap shut.
      phase += step
      if (phase >= 1) phase -= 1
      const open = phase / OPEN
      let buzz = open < 1 ? open * (2 - 3 * open) : 0
      for (let j = 1; j < frequencies.length; j++) {
        const next = ((phases[j] ?? 0) + Math.min(0.45, step * (frequencies[j] ?? 1))) % 1
        phases[j] = next
        const aperture = next / OPEN
        if (aperture < 1) buzz += aperture * (2 - 3 * aperture)
      }
      let x = buzz * norm * voice * (1 - air) + noise * (breath + air * voice * 0.55)
      for (const filter of cascade) x = filter.next(x)
      const bright = x - BRIGHT * character.voice_clarity * previous
      previous = x
      x = bright
      // Voiced hiss (Z, V) comes in pulses, with the vocal folds.
      const hiss = low.next(noise) * lowLevel + high.next(noise) * highLevel + noise * flat
      x += character.voice_clarity * hiss * HISS * (voice > 0.1 && open > 1 ? 0.5 : 1)
      out[i] = x
    }
  }
  return out
}

// The vocal tract `into` seconds through a segment: its own shape, bending near each
// end towards the shape it shares with its neighbour there.
function tractAt(
  now: Segment,
  before: Segment | undefined,
  after: Segment | undefined,
  into: number,
  transition: number
): number[] {
  const width = Math.min(now.duration / 2, now.firmness > 1 ? transition * (35 / 65) : transition)
  const pull = (other: Segment | undefined, distance: number) => {
    if (!other || distance >= width) return 0
    const sum = now.firmness + other.firmness
    return sum > 0 ? (other.firmness / sum) * (1 - ease(distance / width)) : 0
  }
  const from = pull(before, into)
  const to = pull(after, now.duration - into)
  return now.tract.map(
    (hz, i) => hz + ((before?.tract[i] ?? hz) - hz) * from + ((after?.tract[i] ?? hz) - hz) * to
  )
}
