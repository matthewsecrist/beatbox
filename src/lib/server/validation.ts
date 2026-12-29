import { z, type ZodError } from 'zod'

import type { AutomationTarget } from '../types.js'

import { lane } from '../automation.js'
import { INSTRUMENT_IDS } from '../drums/kits.js'
import { LFO_NOTES } from '../synth/engine.js'
import { VOWELS } from '../synth/formants.js'
import { MAX_ROUTES, type Source, SOURCES, type Target, TARGETS } from '../synth/matrix.js'
import { type Bank, BANKS } from '../synth/wavetable_dsp.js'
import { MAX_LYRICS_CHARS, MAX_PHONEMES, MAX_SYLLABLES } from '../vocals/alignment.js'
import { INTERVALS, MAX_SINGERS } from '../vocals/characters.js'
import { CONSONANTS, VOWELS as VOWEL_PHONEMES } from '../vocals/lyrics.js'

const bank = z.enum(Object.keys(BANKS) as Bank[])
const mode = z.enum(['classic', 'wavetable'])
const position = z.number().min(0).max(1)
const wave = z.enum(['sawtooth', 'sine', 'square', 'triangle'])
const lfoTarget = z.enum(['amp', 'filter', 'pitch', 'morph', 'table1', 'table2'])
const lfoNote = z.enum(LFO_NOTES)
const delayTime = z.enum(['1/2', '1/4', '1/4d', '1/8', '1/8d', '1/8t', '1/16'])

// Left (-1) to right (1).
const pan = z.number().min(-1).max(1).exactOptional()

// Synth params the app knows about; anything else sent by a client is dropped.
const params = z.object({
  attack: z.number().exactOptional(),
  bow_articulation: z
    .enum(['sustained', 'legato', 'tremolo', 'staccato', 'pizzicato'])
    .exactOptional(),
  bow_body: z.enum(['bass', 'cello', 'viola', 'violin']).exactOptional(),
  bow_noise: z.number().min(0).max(1).exactOptional(),
  bow_position: z.number().min(0).max(1).exactOptional(),
  bow_pressure: z.number().min(0).max(1).exactOptional(),
  bow_rate: z.number().min(2).max(14).exactOptional(),
  bow_speed: z.number().min(0).max(1).exactOptional(),
  bow_vibrato: z.number().min(0).max(1).exactOptional(),
  decay: z.number().exactOptional(),
  drive: z.number().min(0).max(1).exactOptional(),
  drive_mix: z.number().min(0).max(1).exactOptional(),
  drive_type: z.enum(['fold', 'hard', 'soft', 'tube']).exactOptional(),
  env1_attack: z.number().min(0.001).max(4).exactOptional(),

  env1_decay: z.number().min(0.001).max(4).exactOptional(),
  env1_release: z.number().min(0.01).max(4).exactOptional(),
  env1_sustain: z.number().min(0).max(1).exactOptional(),
  env2_attack: z.number().min(0.001).max(4).exactOptional(),
  env2_decay: z.number().min(0.001).max(4).exactOptional(),
  env2_release: z.number().min(0.01).max(4).exactOptional(),
  env2_sustain: z.number().min(0).max(1).exactOptional(),
  filter_attack: z.number().exactOptional(),
  filter_cutoff: z.number().exactOptional(),
  filter_decay: z.number().exactOptional(),
  filter_env_amount: z.number().exactOptional(),
  filter_release: z.number().exactOptional(),
  filter_resonance: z.number().exactOptional(),
  filter_sustain: z.number().exactOptional(),
  filter_type: z.enum(['bandpass', 'highpass', 'lowpass', 'notch']).exactOptional(),
  filter_velocity: z.number().min(0).max(1).exactOptional(),
  formant_a: z.enum(VOWELS).exactOptional(),
  formant_b: z.enum(VOWELS).exactOptional(),
  formant_mix: z.number().min(0).max(1).exactOptional(),
  formant_morph: z.number().min(0).max(1).exactOptional(),
  fx_chorus_depth: z.number().min(0).max(1).exactOptional(),
  fx_chorus_flanger: z.boolean().exactOptional(),
  fx_chorus_mix: z.number().min(0).max(1).exactOptional(),
  fx_chorus_rate: z.number().min(0.05).max(5).exactOptional(),
  fx_crush: z.number().min(0).max(1).exactOptional(),
  fx_delay_feedback: z.number().min(0).max(0.9).exactOptional(),
  fx_delay_mix: z.number().min(0).max(1).exactOptional(),
  fx_delay_time: delayTime.exactOptional(),
  fx_reverb_mix: z.number().min(0).max(1).exactOptional(),
  fx_reverb_size: z.number().min(0.3).max(6).exactOptional(),
  glide: z.number().min(0).max(1).exactOptional(),
  glide_mode: z.enum(['always', 'legato']).exactOptional(),
  level: z.number().min(0).max(1.5).exactOptional(),
  lfo1_depth: z.number().exactOptional(),
  lfo1_note: lfoNote.exactOptional(),
  lfo1_rate: z.number().exactOptional(),
  lfo1_sync: z.boolean().exactOptional(),
  lfo1_target: lfoTarget.exactOptional(),
  lfo2_depth: z.number().exactOptional(),
  lfo2_note: lfoNote.exactOptional(),
  lfo2_rate: z.number().exactOptional(),
  lfo2_sync: z.boolean().exactOptional(),
  lfo2_target: lfoTarget.exactOptional(),
  noise_level: z.number().min(0).max(1).exactOptional(),
  osc1_amount: position.exactOptional(),
  osc1_bank: bank.exactOptional(),
  osc1_detune: z.number().exactOptional(),
  osc1_level: z.number().exactOptional(),
  osc1_mode: mode.exactOptional(),
  osc1_octave: z.number().exactOptional(),
  osc1_position: position.exactOptional(),
  osc1_warp: z.enum(['off', 'bend', 'asymmetric']).exactOptional(),
  osc1_wave: wave.exactOptional(),
  osc2_amount: position.exactOptional(),
  osc2_bank: bank.exactOptional(),
  osc2_detune: z.number().exactOptional(),
  osc2_level: z.number().exactOptional(),
  osc2_mode: mode.exactOptional(),
  osc2_octave: z.number().exactOptional(),
  osc2_position: position.exactOptional(),
  osc2_warp: z.enum(['off', 'bend', 'asymmetric']).exactOptional(),
  osc2_wave: wave.exactOptional(),
  pan,
  pitch_env_amount: z.number().min(-48).max(48).exactOptional(),
  pitch_env_decay: z.number().min(0.001).max(2).exactOptional(),
  pluck_brightness: z.number().min(0).max(1).exactOptional(),
  pluck_decay: z.number().min(0.1).max(10).exactOptional(),
  release: z.number().exactOptional(),
  routes: z
    .array(
      z.object({
        amount: z.number().min(-1).max(1),
        bypass: z.boolean(),
        source: z.enum(Object.keys(SOURCES) as Source[]),
        target: z.enum(Object.keys(TARGETS) as Target[])
      })
    )
    .max(MAX_ROUTES)
    .exactOptional(),
  sound_mode: z.enum(['bow', 'synth', 'pluck']).exactOptional(),
  sub_level: z.number().min(0).max(1).exactOptional(),
  sustain: z.number().exactOptional(),
  unison_count: z.number().int().min(1).max(7).exactOptional(),
  unison_detune: z.number().min(0).max(50).exactOptional(),
  unison_drift: z.number().min(0).max(15).exactOptional(),
  unison_width: z.number().min(0).max(1).exactOptional(),
  vocoder_attack: z.number().min(1).max(100).exactOptional(),
  vocoder_mix: z.number().min(0).max(1).exactOptional(),
  vocoder_release: z.number().min(5).max(500).exactOptional(),
  vocoder_unvoiced: z.number().min(0).max(1).exactOptional(),
  voice_breath: z.number().min(0).max(1).exactOptional(),
  voice_clarity: z.number().min(0.5).max(1.5).exactOptional(),
  voice_consonants: z.number().min(0.5).max(2).exactOptional(),
  voice_formant: z.number().min(-6).max(6).exactOptional(),
  voice_harmony: z.literal(INTERVALS).exactOptional(),
  voice_size: z.int().min(1).max(MAX_SINGERS).exactOptional(),
  voice_transition: z.number().min(0).max(120).exactOptional(),
  voice_vibrato: z.number().min(0).max(60).exactOptional(),
  volume: z.number().exactOptional()
})

const name = (max: number) => z.string().trim().min(1, "can't be blank").max(max)

// A step is plain on/off, or carries its own velocity, accent, probability and
// ratchet, and any locked tune and decay (the same ranges as a voice's).
const steps = z
  .array(
    z.union([
      z.boolean(),
      z.object({
        accent: z.boolean().exactOptional(),
        decay: z.number().min(0.25).max(2).exactOptional(),
        on: z.boolean().exactOptional(),
        probability: z.number().min(0).max(1).exactOptional(),
        ratchet: z.int().min(1).max(4).exactOptional(),
        tune: z.number().min(-12).max(12).exactOptional(),
        velocity: z.number().min(0).max(1).exactOptional()
      })
    ])
  )
  .max(96)

const voice = z.object({
  decay: z.number().min(0.25).max(2).exactOptional(),
  pan,
  sound: z.enum(INSTRUMENT_IDS).exactOptional(),
  tune: z.number().min(-12).max(12).exactOptional()
})

// Each drum track's tune, decay, pan and library sound, on top of the kit.
const voices = z.object({
  chat: voice.exactOptional(),
  clap: voice.exactOptional(),
  conga: voice.exactOptional(),
  cowbell: voice.exactOptional(),
  crash: voice.exactOptional(),
  kick: voice.exactOptional(),
  ohat: voice.exactOptional(),
  ride: voice.exactOptional(),
  rim: voice.exactOptional(),
  shaker: voice.exactOptional(),
  snap: voice.exactOptional(),
  snare: voice.exactOptional(),
  tom: voice.exactOptional(),
  woodblock: voice.exactOptional()
})

// Steps a track loops over (polymeter), no more than its pattern's steps.
const length = z.int().min(1).max(96).exactOptional()
const lengths = z.object({
  chat: length,
  clap: length,
  conga: length,
  cowbell: length,
  crash: length,
  kick: length,
  ohat: length,
  ride: length,
  rim: length,
  shaker: length,
  snap: length,
  snare: length,
  tom: length,
  woodblock: length
})

const kit = z.enum(['606', '808', '909', 'classic', 'lofi', 'trap'])

// One drum pattern (or fill): each track's steps.
const pattern = z.object({
  chat: steps.exactOptional(),
  clap: steps.exactOptional(),
  conga: steps.exactOptional(),
  cowbell: steps.exactOptional(),
  crash: steps.exactOptional(),
  kick: steps.exactOptional(),
  ohat: steps.exactOptional(),
  ride: steps.exactOptional(),
  rim: steps.exactOptional(),
  shaker: steps.exactOptional(),
  snap: steps.exactOptional(),
  snare: steps.exactOptional(),
  tom: steps.exactOptional(),
  woodblock: steps.exactOptional()
})

// Drum machine state: tempo, feel, kit, level and patterns A-H, each on its own
// grid (16ths, 16th or 8th triplets) and 1-4 bars long, with no more steps than
// that; a fill is one bar.
const drums = z
  .object({
    // Each pattern's length in bars, A-H.
    bars: z.array(z.int().min(1).max(4)).max(8).exactOptional(),
    // The song's time signature: 3/4, or 4/4 (absent).
    beatsPerBar: z.union([z.literal(3), z.literal(4)]).exactOptional(),
    bpm: z.int().min(60).max(200),
    crush: z.number().min(0).max(1).exactOptional(),
    // Each pattern's fill's track lengths, A-H.
    fillLengths: z.array(lengths).max(8).exactOptional(),
    // Each pattern's fill bar, A-H, on its pattern's grid; null follows the pattern.
    fills: z.array(pattern.nullable()).max(8).exactOptional(),
    grids: z
      .array(z.union([z.literal(12), z.literal(16), z.literal(24)]))
      .max(8)
      .exactOptional(),
    humanize: z.number().min(0).max(1).exactOptional(),
    kit: kit.exactOptional(),
    // Each pattern's track lengths, A-H.
    lengths: z.array(lengths).max(8).exactOptional(),
    // Patterns A-H (index 0-7); arrangement sections pick one by index.
    patterns: z.array(pattern).min(1).max(8),
    swing: z.number().min(50).max(75).exactOptional(),
    voices: voices.exactOptional(),
    volume: z.number().min(0).max(1)
  })
  .refine(
    ({ bars, beatsPerBar = 4, fillLengths, fills, grids, lengths, patterns }) => {
      // Steps in one bar: a grid is named by its steps in 4/4.
      const bar = (i: number) => ((grids?.[i] ?? 16) / 4) * beatsPerBar
      const steps = (i: number) => bar(i) * (bars?.[i] ?? 1)
      const fits = (p: null | Partial<Record<string, unknown[]>>, max: number) =>
        !p || Object.values(p).every((row) => (row?.length ?? 0) <= max)
      const short = (l: Record<string, number | undefined>, max: number) =>
        Object.values(l).every((n) => (n ?? 0) <= max)
      return (
        patterns.every((p, i) => fits(p, steps(i))) &&
        (fills ?? []).every((p, i) => fits(p, bar(i))) &&
        (lengths ?? []).every((l, i) => short(l, steps(i))) &&
        (fillLengths ?? []).every((l, i) => short(l, bar(i)))
      )
    },
    { message: 'a pattern or track has more steps than its grid and bars', path: ['patterns'] }
  )

const bendRamp = z.strictObject({
  duration: z.number().positive().max(128),
  semitones: z.number().min(-48).max(48)
})
const bend = z
  .strictObject({
    in: bendRamp.exactOptional(),
    out: bendRamp.exactOptional()
  })
  .refine((value) => value.in !== undefined || value.out !== undefined, {
    message: 'a bend needs an in or out ramp'
  })

// Words a loop's notes sing, as the syllables their note-ons refer to.
const lyrics = z.strictObject({
  syllables: z
    .array(
      z.strictObject({
        pause: z.enum(['breath', 'rest']).exactOptional(),
        phonemes: z
          .array(z.enum([...VOWEL_PHONEMES, ...CONSONANTS]))
          .min(1)
          .max(MAX_PHONEMES),
        stress: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        text: z.string().min(1).max(MAX_LYRICS_CHARS),
        word: z
          .int()
          .min(0)
          .max(MAX_LYRICS_CHARS - 1)
          .exactOptional()
      })
    )
    .min(1)
    .max(MAX_SYLLABLES),
  text: z.string().min(1).max(MAX_LYRICS_CHARS)
})

// One recorded loop pad.
const loop = z
  .object({
    // Tempo the loop was recorded at; playback converts to beats so the loop follows
    // the song tempo. null for loops recorded before tempo sync.
    bpm: z.int().min(60).max(200).nullable().exactOptional(),
    events: z
      .array(
        z
          .object({
            bend: bend.exactOptional(),
            midi: z.int().min(0).max(127),
            on: z.boolean(),
            syllable: z.int().min(0).exactOptional(),
            t: z.number().min(0),
            velocity: z.number().min(0).max(1).exactOptional()
          })
          .refine((event) => event.on || event.bend === undefined, {
            message: 'only note-ons can bend',
            path: ['bend']
          })
          .refine((event) => event.on || event.syllable === undefined, {
            message: 'only note-ons can sing',
            path: ['syllable']
          })
      )
      .max(4000),
    // Seconds; one full cycle of the loop.
    length: z.number().min(0.1).max(300),
    lyrics: lyrics.exactOptional(),
    once: z.boolean().exactOptional(),
    // Synth params captured at record time, so the loop keeps its own sound.
    params,
    slot: z.int().min(0).max(7)
  })
  .refine(
    ({ events, lyrics }) => {
      const sung = events.flatMap((e) => e.syllable ?? [])
      return (
        new Set(sung).size === sung.length && sung.every((i) => i < (lyrics?.syllables.length ?? 0))
      )
    },
    { message: 'each sung note needs a syllable of its own from the lyrics', path: ['lyrics'] }
  )

// Chord and arpeggiator settings for the synth keyboard.
const performance = z.object({
  arp: z.enum(['down', 'off', 'random', 'up', 'updown']).exactOptional(),
  arp_rate: z.enum(['1/4', '1/8', '1/8t', '1/16', '1/16t', '1/32']).exactOptional(),
  chord: z
    .enum(['5', '7', 'aug', 'dim', 'maj', 'maj7', 'min', 'min7', 'off', 'sus2', 'sus4'])
    .exactOptional()
})

// Shared delay and reverb, how much of each instrument is sent to them, the
// kick's sidechain ducking, and the master stage (compressor, filter, bitcrusher).
const level = z.number().min(0).max(1).exactOptional()
const eqGain = z.number().min(-12).max(12).exactOptional()
const noteValue = delayTime.exactOptional()
const effects = z.object({
  chorus_depth: level,
  chorus_flanger: z.boolean().exactOptional(),
  chorus_mix: level,
  chorus_rate: z.number().min(0.05).max(5).exactOptional(),
  comp_amount: level,
  comp_on: z.boolean().exactOptional(),
  delay_feedback: z.number().min(0).max(0.9).exactOptional(),
  delay_mix: level,
  delay_pingpong: z.boolean().exactOptional(),
  delay_time: noteValue,
  drums_chorus: level,
  drums_delay: level,
  drums_eq_high: eqGain,
  drums_eq_low: eqGain,
  drums_eq_mid: eqGain,
  drums_pan: pan,
  drums_reverb: level,
  duck_amount: level,
  duck_release: noteValue,
  master_crush: z.number().min(0.1).max(1).exactOptional(),
  master_crush_mix: level,
  master_filter: z.number().min(-1).max(1).exactOptional(),
  reverb_mix: level,
  reverb_size: z.number().min(0.3).max(6).exactOptional(),
  synth_chorus: level,
  synth_delay: level,
  synth_eq_high: eqGain,
  synth_eq_low: eqGain,
  synth_eq_mid: eqGain,
  synth_pan: pan,
  synth_reverb: level
})

// A section's ramp for one lane: its start and end values, in the lane's range.
function ramp(id: AutomationTarget) {
  const { max, min } = lane(id)
  const value = z.number().min(min).max(max)
  return z.tuple([value, value]).exactOptional()
}

// One section of the arrangement: which pads and drums play, for how many bars,
// at what tempo (none: the song's), and anything it automates.
const section = z.object({
  automation: z
    .object({
      chorus_mix: ramp('chorus_mix'),
      delay_mix: ramp('delay_mix'),
      drums_chorus: ramp('drums_chorus'),
      drums_delay: ramp('drums_delay'),
      drums_reverb: ramp('drums_reverb'),
      master_crush_mix: ramp('master_crush_mix'),
      master_filter: ramp('master_filter'),
      reverb_mix: ramp('reverb_mix'),
      synth_chorus: ramp('synth_chorus'),
      synth_delay: ramp('synth_delay'),
      synth_filter: ramp('synth_filter'),
      synth_reverb: ramp('synth_reverb')
    })
    .exactOptional(),
  bars: z.int().min(1).max(64),
  bpm: z.int().min(60).max(200).nullable().exactOptional(),
  drums: z.boolean().default(false),
  fill: z.boolean().exactOptional(),
  name: z.string().trim().max(30).nullable().exactOptional(),
  // Loop pad slots (0-7) playing in this section.
  pads: z.array(z.int().min(0).max(7)).max(8).default([]),
  // 300 seconds at the highest supported tempo is at most 250 bars.
  padStarts: z.record(z.string().regex(/^[0-7]$/), z.int().min(1).max(250)).exactOptional(),
  // Which drum pattern (0-7 = A-H) plays when `drums` is on.
  pattern: z.int().min(0).max(7).default(0)
})

// A saved drum kit: the factory kit it starts from, and its tracks' tweaks.
export const kitSchema = z.object({ kit, name: name(60), voices })

export const presetSchema = z.object({ name: name(60), params })

export const songSchema = z.object({
  arrangement: z.array(section).max(64).default([]),
  drums: drums.nullable().default(null),
  effects: effects.nullable().default(null),
  loops: z.array(loop).max(8).default([]),
  name: name(60),
  performance: performance.nullable().default(null),
  synth: params.nullable().default(null)
})

// "loops.0.events.0.midi: Too big: expected number to be <=127"
export function describe(error: ZodError): string {
  const issue = error.issues[0]
  if (!issue) return 'is invalid'
  return issue.path.length ? `${issue.path.map(String).join('.')}: ${issue.message}` : issue.message
}

// A search of the user's songs by name. Names are at most 60 characters, so nothing
// longer can match.
const songQuery = z.string().trim().max(60)

// What the Open menu asks for: a search, and the name to carry on after.
export const songSearchSchema = z.object({
  after: z.string().max(60).exactOptional(),
  q: songQuery.default('')
})

// The My songs page's address. Anything it can't use falls back to the plain list.
export const songPageSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  q: songQuery.catch(''),
  shared: z.literal('1').optional().catch(undefined)
})

export const signInSchema = z.object({ email: z.email('enter a valid email address').max(254) })
