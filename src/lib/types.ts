import type { EnvelopeSettings } from './synth/envelopes.js'
import type { Vowel } from './synth/formants.js'
import type { Route } from './synth/matrix.js'
import type { VocoderSettings } from './synth/vocoder_dsp.js'
import type { TableSettings } from './synth/wavetable_dsp.js'
import type { VoiceSettings } from './vocals/characters.js'
import type { Syllable } from './vocals/lyrics.js'
// Shapes shared by the instruments, the page and the server.

// Arpeggiator pattern over the held notes; 'off' plays them as they're held.
export type ArpMode = 'down' | 'off' | 'random' | 'up' | 'updown'

// Arpeggiator step: a note value locked to the song tempo ('t' = triplet).
export type ArpRate = '1/4' | '1/8' | '1/8t' | '1/16' | '1/16t' | '1/32'

// A section's automation: per target, its value at the section's first beat and
// at its end, ramped in a straight line between. Targets left out keep the
// song's own setting.
export type Automation = Partial<Record<AutomationTarget, Ramp>>

// What an arranger lane can move: the synth's filter (an offset in octaves on
// every sound's own cutoff), the effect sends and mixes, the master filter and
// the master bitcrusher's mix.
export type AutomationTarget =
  | 'chorus_mix'
  | 'delay_mix'
  | 'drums_chorus'
  | 'drums_delay'
  | 'drums_reverb'
  | 'master_crush_mix'
  | 'master_filter'
  | 'reverb_mix'
  | 'synth_chorus'
  | 'synth_delay'
  | 'synth_filter'
  | 'synth_reverb'

// The song's time signature: beats in a bar, 4/4 or 3/4 (a waltz).
export type BeatsPerBar = 3 | 4

// Chord one key plays, built up from that key; 'off' plays the key alone.
export type ChordShape =
  '5' | '7' | 'aug' | 'dim' | 'maj7' | 'maj' | 'min7' | 'min' | 'off' | 'sus2' | 'sus4'

// The drum tracks every kit has its own sound for.
export type CoreTrackId = 'chat' | 'clap' | 'kick' | 'ohat' | 'snare' | 'tom'

// Tempo-synced delay time ('d' = dotted, 't' = triplet).
export type DelayTime = '1/2' | '1/4' | '1/4d' | '1/8' | '1/8d' | '1/8t' | '1/16'

// How the synth's drive bends the sound: soft rounds it off, tube rounds its top and
// bottom differently (warmer), hard cuts it flat, fold flips it back on itself.
export type DriveType = 'fold' | 'hard' | 'soft' | 'tube'

// A pattern's grid, named by its steps in a 4/4 bar: 16ths (16), 16th triplets (24)
// or 8th triplets (12). A 3/4 bar has three quarters as many.
export type DrumGrid = 12 | 16 | 24

// One drum pattern: a row of steps per track, as many as its grid has in a bar
// for each of its bars.
export type DrumPattern = Record<TrackId, DrumStep[]>

export interface Drums {
  // Each pattern's length in bars (1-4), A-H; absent (or a pattern left out) is one.
  bars?: number[]
  // The whole song's time signature, like its tempo below; absent is 4/4.
  beatsPerBar?: BeatsPerBar
  bpm: number
  // 0-1: the drums' own bitcrusher (0 = off, 1 the crunchiest).
  crush?: number
  // Each pattern's fill's track lengths, A-H, as for `lengths`.
  fillLengths?: TrackLengths[]
  // Each pattern's fill bar, A-H, saved like a pattern and on its grid; null (or
  // left out) for a fill never edited, which plays its pattern's last bar.
  fills?: (null | Partial<Record<TrackId, SavedStep[]>>)[]
  // Each pattern's grid, A-H; absent (or a pattern left out) is 16ths.
  grids?: DrumGrid[]
  // 0-1: how far each hit drifts, at random, from its time and velocity (0 = exact).
  humanize?: number
  // Absent in songs saved before kits: 'classic'.
  kit?: KitId
  // Each pattern's track lengths, A-H; absent (or a pattern left out) is the whole pattern.
  lengths?: TrackLengths[]
  // Patterns A-H (songs saved before E-H have four); saved songs may omit tracks,
  // and store plain on/off steps.
  patterns: Partial<Record<TrackId, SavedStep[]>>[]
  // 50 (straight) to 75: how late every second 16th lands, as MPC-style swing
  // (on the 16th grid only).
  swing?: number
  voices?: Voices
  volume: number
}

// One step of a drum track. Settings stay when the step is switched off.
export interface DrumStep {
  accent: boolean
  // Parameter lock: this hit's decay (0.25-2) in place of its voice's; absent follows the voice.
  decay?: number
  on: boolean
  // 0-1: chance the step plays each time round.
  probability: number
  // 1-4 hits spread over the step.
  ratchet: number
  // Parameter lock: this hit's tune (-12 to 12 semitones) in place of its voice's.
  tune?: number
  // 0-1
  velocity: number
}

// Shared send effects: a tempo-synced delay, a reverb and a chorus, each fed by a send
// level per instrument and returned at `*_mix`, then the master stage: a glue
// compressor (`comp_on`, squeezing harder as `comp_amount` goes up), a DJ filter,
// a bitcrusher on the whole mix (blended in at `master_crush_mix`, 0 = off) and a fixed limiter.
// Sends, mixes and the amounts are 0-1. Sidechain: each kick ducks the
// synth by `duck_amount` (0 = off) and it comes back over `duck_release`.
export interface Effects {
  // The shared chorus: how far (0-1) and how fast (Hz) its copies drift, and
  // whether it's a flanger instead (shorter, with feedback).
  chorus_depth: number
  chorus_flanger: boolean
  chorus_mix: number
  chorus_rate: number
  comp_amount: number
  comp_on: boolean
  delay_feedback: number // 0-0.9
  delay_mix: number
  // Repeats bounce between left and right instead of staying in the middle.
  delay_pingpong: boolean
  delay_time: DelayTime
  drums_chorus: number
  drums_delay: number
  // Each instrument's channel: a 3-band EQ (dB, -12 to 12; 0 = flat) and where it
  // sits left to right (-1 to 1; 0 = centre).
  drums_eq_high: number
  drums_eq_low: number
  drums_eq_mid: number
  drums_pan: number
  drums_reverb: number
  duck_amount: number
  // A note value at the tempo playing, like the delay time.
  duck_release: DelayTime
  // The whole mix's bitcrusher: its depth, 0.1 (12-bit) to 1 (2-bit), and how much
  // of the crushed copy is blended in place of the clean one (0 = off, 1 = all crushed).
  master_crush: number
  master_crush_mix: number
  // DJ filter, -1 to 1: left sweeps a low-pass down, right a high-pass up; 0 is off.
  master_filter: number
  reverb_mix: number
  reverb_size: number // decay in seconds, 0.3-6
  synth_chorus: number
  synth_delay: number
  synth_eq_high: number
  synth_eq_low: number
  synth_eq_mid: number
  synth_pan: number
  synth_reverb: number
}

// A section's fill, announced just before its last bar like a scene: `pattern`'s
// fill plays from `beat`.
export interface Fill {
  beat: number
  pattern: number
}

// The synth filter's shape: lowpass keeps what's below the cutoff, highpass what's
// above, bandpass a band around it, and notch cuts that band out.
export type FilterType = 'bandpass' | 'highpass' | 'lowpass' | 'notch'

// When the synth glides: into every note, or only into one played while the
// last is still held.
export type GlideMode = 'always' | 'legato'

// A drum sound in the instrument library (`src/lib/drums/kits.ts`): each kit's own
// core sounds, plus percussion the kits share.
export type InstrumentId =
  | '808-claves'
  | '808-conga'
  | '808-cowbell'
  | '808-crash'
  | '808-rim'
  | '909-crash'
  | '909-ride'
  | '909-rim'
  | 'bongo'
  | 'lofi-conga'
  | 'lofi-cowbell'
  | 'lofi-crash'
  | 'lofi-ride'
  | 'lofi-rim'
  | 'lofi-shaker'
  | 'lofi-snap'
  | 'shaker'
  | 'snap'
  | 'woodblock'
  | `${KitId}-${CoreTrackId}`

// Synthesized drum kits; each voice is built from oscillators and noise.
export type KitId = '606' | '808' | '909' | 'classic' | 'lofi' | 'trap'

// A tempo-synced LFO cycle: a note value from a whole note to a 1/32, plain,
// dotted (d, half as long again) or triplet (t, two thirds as long).
export type LfoNote = `1/${1 | 2 | 4 | 8 | 16 | 32}${'' | 'd' | 't'}`

// What the synth's LFO modulates: filter cutoff (wobble), pitch (vibrato), vowel morph or
// level (tremolo).
export type LfoTarget = 'amp' | 'filter' | 'morph' | 'pitch' | 'table1' | 'table2'

// One recorded loop pad.
export interface Loop {
  // Tempo it was recorded at; null/absent for loops recorded before tempo sync.
  bpm?: null | number
  events: LoopEvent[]
  // Seconds; one full cycle of the loop.
  length: number
  // Words its notes sing; absent plays every note with the pad's sound.
  lyrics?: Lyrics
  // Plays through once and stops (a one-shot: a stinger, riser or sound effect)
  // instead of looping; absent loops.
  once?: boolean
  // Synth sound it was recorded with (without master volume).
  params: Partial<SynthParams>
  slot: number
}

export interface LoopEvent {
  // Note-on only; absent (or zero offsets) leaves the note's pitch unchanged.
  bend?: NoteBend
  midi: number
  on: boolean
  // Note-on only: which of the loop's `lyrics.syllables` it sings, each on one note at
  // most; absent plays the pad's sound.
  syllable?: number
  // Seconds from the start of the loop.
  t: number
  // How hard a note-on is played, 0-1; absent means full (1).
  velocity?: number
}

// Words typed for a loop. The syllables keep their sounds, so singing them needs no
// dictionary; one that no note refers to has lost its note and isn't sung.
export interface Lyrics {
  syllables: LyricSyllable[]
  text: string
}

// One syllable, with the part of the word it's written with.
export type LyricSyllable = Syllable & { pause?: 'breath' | 'rest'; text: string; word?: number }

// Offsets relative to a note's pitch; durations in beats in saved loops/editor notes.
// Bend-in returns from its offset to pitch; bend-out reaches its offset at note-off.
export interface NoteBend {
  in?: { duration: number; semitones: number }
  out?: { duration: number; semitones: number }
}

// How the synth keyboard turns keys into notes: a chord per key, and the
// arpeggiator. Saved with the song, not in presets or loops (a loop keeps the
// notes they produced).
export interface Performance {
  arp: ArpMode
  arp_rate: ArpRate
  chord: ChordShape
}

export interface PresetSummary {
  id: string
  name: string
}

export type Ramp = [start: number, end: number]

// A saved step: plain on/off when it has default settings.
export type SavedStep = boolean | Partial<DrumStep>

// Announced by the arranger ahead of each section boundary.
export interface Scene {
  // The section's ramps (none on the final, empty scene).
  automation: Automation
  beat: number
  // The section's own tempo; null plays it at the song tempo.
  bpm: null | number
  drums: boolean
  // The beat the section ends on (the same as `beat` on the final scene).
  end: number
  index: number
  pads: number[]
  padStarts?: Partial<Record<number, number>>
  pattern: number
}
// One section of the arrangement.
export interface Section {
  automation?: Automation
  bars: number
  // Its own tempo; absent or null plays it at the song tempo.
  bpm?: null | number
  drums: boolean
  // Plays its pattern's fill on its last bar (a drum fill into the next section);
  // absent or false plays `pattern` throughout.
  fill?: boolean
  name?: null | string
  pads: number[]
  // One-based loop start bars by pad slot; absent starts at bar 1.
  padStarts?: Partial<Record<number, number>>
  // Drum pattern index (0-7 = A-H) when `drums` is on.
  pattern: number
}

// What a song stores besides its name. null synth/drums/effects mean defaults.
export interface SongDoc {
  arrangement: Section[]
  drums: Drums | null
  effects: null | Partial<Effects>
  loops: Loop[]
  performance: null | Partial<Performance>
  synth: null | Partial<SynthParams>
}

export interface StateDetail {
  playing: boolean
  source: string
}

// A step's parameter locks.
export type StepLocks = Pick<DrumStep, 'decay' | 'tune'>

export interface SynthParams
  extends EnvelopeSettings, TableSettings, VocoderSettings, VoiceSettings {
  attack: number
  bow_articulation: 'legato' | 'pizzicato' | 'staccato' | 'sustained' | 'tremolo'
  bow_body: 'bass' | 'cello' | 'viola' | 'violin'
  bow_noise: number
  bow_position: number
  bow_pressure: number
  bow_rate: number
  bow_speed: number
  bow_vibrato: number
  decay: number
  // Distortion before the filter, 0-1; 0 = clean. `drive_mix` blends the clean
  // sound back in (1 = all driven).
  drive: number
  drive_mix: number
  drive_type: DriveType
  // Filter envelope: times in seconds, sustain 0-1, amount in octaves (can be
  // negative; 0 = off).
  filter_attack: number
  filter_cutoff: number
  filter_decay: number
  filter_env_amount: number
  filter_release: number
  filter_resonance: number
  filter_sustain: number
  filter_type: FilterType
  // How much a note's velocity scales the filter envelope amount, 0-1 (0: not at all).
  filter_velocity: number
  formant_a: Vowel
  formant_b: Vowel
  formant_mix: number
  formant_morph: number
  // The sound's own effects, after the amp: a bitcrusher (0-1, 0 = off), then an
  // echo (`fx_delay_mix` 0 = off; a note value at the tempo playing; feedback
  // 0-0.9) and a reverb (`fx_reverb_mix` 0 = off; size in seconds, 0.3-6).
  // A chorus (or flanger) blended in at `fx_chorus_mix` (0 = off), as the song's.
  fx_chorus_depth: number
  fx_chorus_flanger: boolean
  fx_chorus_mix: number
  fx_chorus_rate: number
  fx_crush: number
  fx_delay_feedback: number
  fx_delay_mix: number
  fx_delay_time: DelayTime
  fx_reverb_mix: number
  fx_reverb_size: number
  // Seconds to slide from the last note's pitch; 0 = off.
  glide: number
  glide_mode: GlideMode
  // The sound's own volume (its own effects included), 0-1.5; 1 leaves it as it is.
  level: number
  // Two LFOs, each with its own rate and target. Depth units follow the
  // target: octaves (filter), cents (pitch), 0-1 (amp). With `sync` on, one cycle
  // lasts `note` at the tempo playing instead of running at `rate` Hz.
  lfo1_depth: number
  lfo1_note: LfoNote
  lfo1_rate: number
  lfo1_sync: boolean
  lfo1_target: LfoTarget
  lfo2_depth: number
  lfo2_note: LfoNote
  lfo2_rate: number
  lfo2_sync: boolean
  lfo2_target: LfoTarget
  // White noise mixed in with the oscillators, 0-1; 0 = off.
  noise_level: number
  osc1_detune: number
  osc1_level: number
  osc1_octave: number
  osc1_wave: Wave
  osc2_detune: number
  osc2_level: number
  osc2_octave: number
  osc2_wave: Wave
  // Where the sound (its own effects included) sits left to right, -1 to 1; 0 = centre.
  pan: number
  // Pitch envelope: each note starts `pitch_env_amount` semitones off (negative
  // starts below; 0 = off) and falls back to its pitch over `pitch_env_decay` s.
  pitch_env_amount: number
  pitch_env_decay: number
  // Plucked string: brightness 0-1; natural decay is the seconds to fall by 60 dB.
  pluck_brightness: number
  pluck_decay: number
  release: number
  routes: Route[]
  sound_mode: 'bow' | 'pluck' | 'synth'
  // A sine one octave below osc 1 (following its pitch and detune), 0-1; 0 = off.
  sub_level: number
  sustain: number
  unison_count: number
  unison_detune: number
  unison_drift: number
  unison_width: number
  volume: number
}

export type TrackId =
  'conga' | 'cowbell' | 'crash' | 'ride' | 'rim' | 'shaker' | 'snap' | 'woodblock' | CoreTrackId

// How many steps each track of a pattern loops over before it starts again
// (polymeter); a track left out plays its pattern's whole bar.
export type TrackLengths = Partial<Record<TrackId, number>>

// Window events the instruments use to coordinate.
export interface TransportDetail {
  play: boolean
}

// Tweaks per drum track, as saved: tracks and settings left out are defaults.
export type Voices = Partial<Record<TrackId, Partial<VoiceTweak>>>

// Per-voice adjustment on top of the kit.
export interface VoiceTweak {
  // Multiplier on the kit's decay times (0.25-2).
  decay: number
  // Left (-1) to right (1); absent is the centre.
  pan?: number
  // An instrument from the library in place of the kit's own; absent follows the kit.
  sound?: InstrumentId
  // Semitones (-12 to 12).
  tune: number
}

export type Wave = 'sawtooth' | 'sine' | 'square' | 'triangle'

declare global {
  interface WindowEventMap {
    // A section's fill: the drums switch to its pattern's fill on `beat` (its last bar).
    'beatbox:fill': CustomEvent<Fill>
    'beatbox:report': CustomEvent<undefined>
    'beatbox:scene': CustomEvent<Scene>
    // Play song (song bar): the Arranger plays the arrangement from the start.
    'beatbox:song': CustomEvent<TransportDetail>
    'beatbox:state': CustomEvent<StateDetail>
    'beatbox:transport': CustomEvent<TransportDetail>
  }
}

// A built-in example song, open to everyone. Opening one starts an unsaved song;
// saving it makes the user's own copy.
export type Example = ExampleSummary & SongDoc

export interface ExampleSummary {
  name: string
  slug: string
}

// Replies from the kit endpoints.
export type LoadKitReply = { error: string } | { kit: KitId; name: string; voices: Voices }

export type LoadPresetReply = { error: string } | { name: string; params: Partial<SynthParams> }
// A saved song as the page receives it.
export type SavedSong = PresetSummary & SongDoc

export type SaveKitReply = { error: string } | { id: string; kits: PresetSummary[]; name: string }

// Replies from the preset endpoints.
export type SavePresetReply =
  { error: string } | { id: string; name: string; ok: true; presets: PresetSummary[] }

export type SaveSongReply = { error: string } | { song: PresetSummary }

// One batch of the user's songs, by name; `next` asks for the one after it (null at
// the end).
export interface SongBatch {
  next: null | string
  songs: PresetSummary[]
}

// What both song pages load.
// What the "You have unsaved changes" dialog says, and does if you go ahead.
export interface UnsavedPrompt {
  // The button that goes ahead without saving.
  action: string
  // Going ahead loses the changes for good (no draft is kept).
  loses: boolean
  message: string
  proceed: () => void
  // The button that saves first; null when saving isn't a way out.
  saveAction: null | string
}

export interface WorkspaceData {
  // The example this page opened, if any (`song` is then null).
  example: Example | null
  examples: ExampleSummary[]
  key: string
  // The user's saved drum kits (none signed out).
  kits: PresetSummary[]
  notice: null | string
  presets: PresetSummary[]
  // Someone's shared song, opened from its public link: it plays, but nothing
  // about it can be changed (`song` and `example` are then null).
  shared: null | { name: string; song: SongDoc }
  // Signed out, the instruments all work but nothing can be saved, and only the
  // examples can be opened.
  signedIn: boolean
  song: null | SavedSong
}
