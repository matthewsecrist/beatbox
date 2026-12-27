import type { NoteBend } from '../types.js'
import type { VoiceSettings } from './characters.js'
import type { Syllable } from './lyrics.js'

import { bendDurations } from '../synth/notes.js'
import { isVowel, planSyllable, type Segment, SPEECH_RATE, STOPS, synthesize } from './speech.js'

// Sings one syllable on one note with the robot voice: its consonants keep about
// the length they're spoken with and the vowel holds for the rest of the note.

// A syllable to sing, and the ones sung straight before and after it (no rest between).
export type SungSyllable = Syllable & {
  after?: Syllable
  before?: Syllable
  character?: VoiceSettings
}

// Most of a note its consonants may take: they're squeezed to fit a short one.
const CONSONANT_SHARE = 0.4
const GLIDE = 0.14 // s: a held diphthong ("oh") moves to its second sound at the end
const LEVEL = 0.2 // RMS of the held sound, so every vowel and pitch is as loud
const PEAK = 0.95
const CROSSFADE = 0.012 // s, between syllables that run together

// The syllable's timeline, exactly `duration` seconds long unless it's a lone stop.
export function planSinging(syllable: Syllable, duration: number, consonantScale = 1): Segment[] {
  const plan = planSyllable(syllable)
  const held = heldSegments(plan)
  const total = (segments: Segment[]) => segments.reduce((sum, s) => sum + s.duration, 0)
  const consonants = (total(plan) - total(held)) * consonantScale
  const most = held.length ? duration * CONSONANT_SHARE : duration
  const squeeze = consonantScale * Math.min(1, most / consonants)
  const hold = duration - Math.min(consonants, most)
  // Joined syllables share the sustain across all vowel segments.
  if (syllable.phonemes.filter(isVowel).length > 1)
    return plan.map((s) => ({
      ...s,
      duration: held.includes(s) ? hold / held.length : s.duration * squeeze
    }))
  const glide = held.length > 1 ? Math.min(GLIDE, hold / 2) : 0
  return plan.map((s) => {
    if (s === held[0]) return { ...s, duration: hold - glide }
    return { ...s, duration: held.includes(s) ? glide : s.duration * squeeze }
  })
}

// Samples at SPEECH_RATE. They ring on a little past `duration`: into the next
// syllable when there is one, or to a close.
export function renderSung(
  { after, before, character, ...syllable }: SungSyllable,
  midi: number,
  duration: number,
  bend?: NoteBend
): Float32Array<ArrayBuffer> {
  const plan = planSinging(syllable, duration, character?.voice_consonants)
  const out = synthesize(plan, {
    after: after && planSyllable(after)[0],
    before: before && planSyllable(before).at(-1),
    character,
    pitchAt: sungPitch(midi, duration, bend),
    tail: after ? CROSSFADE * 1.5 : 0.05
  })

  // Level it by the sound it holds, not a passing burst.
  const held = heldSegments(plan)
  const first = held[0] ? plan.indexOf(held[0]) : 0
  const start = plan.slice(0, first).reduce((sum, s) => sum + s.duration, 0)
  const end = held.length ? held.reduce((sum, s) => sum + s.duration, start) : duration
  const from = Math.floor(start * SPEECH_RATE)
  const to = Math.min(out.length, Math.max(from + 1, Math.ceil(end * SPEECH_RATE)))
  let power = 0
  for (let i = from; i < to; i++) power += (out[i] ?? 0) ** 2
  let peak = 0
  for (const x of out) peak = Math.max(peak, Math.abs(x))
  if (!peak) return out
  const gain = Math.min(LEVEL / Math.sqrt(power / (to - from)), PEAK / peak)

  const fadeIn = before ? CROSSFADE * SPEECH_RATE : 0
  const fadeOut = 0.004 * SPEECH_RATE
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, fadeIn ? i / fadeIn : 1, (out.length - 1 - i) / fadeOut)
    out[i] = (out[i] ?? 0) * gain * edge
  }
  return out
}

// The note's pitch in Hz, `time` seconds in, following its bends (in seconds).
export function sungPitch(
  midi: number,
  duration: number,
  bend?: NoteBend
): (time: number) => number {
  const [into, out] = bendDurations(bend, duration)
  return (time) => {
    const from = into > 0 ? Math.max(0, 1 - time / into) : 0
    const to = out > 0 ? Math.min(1, Math.max(0, 1 - (duration - time) / out)) : 0
    const semitones = from * (bend?.in?.semitones ?? 0) + to * (bend?.out?.semitones ?? 0)
    return 440 * 2 ** ((midi + semitones - 69) / 12)
  }
}

// The part of a syllable a long note stretches: its vowel, or in one without any
// ("shh", "mm") its last sound that can be held.
function heldSegments(plan: Segment[]): Segment[] {
  const vowel = plan.filter((s) => s.phoneme && isVowel(s.phoneme))
  if (vowel.length) return vowel
  const last = plan.findLast((s) => s.phoneme && !STOPS.has(s.phoneme))
  return last ? [last] : []
}
