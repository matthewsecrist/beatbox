import type { Note } from '../synth/notes.js'
import type { Lyrics, LyricSyllable } from '../types.js'

import { MAX_LYRICS_CHARS, MAX_PHONEMES, MAX_SYLLABLES } from './alignment.js'
import { isVowel } from './speech.js'

export function divide(s: LyricSyllable, cut: number, hold: boolean): LyricSyllable[] {
  const vowel = s.phonemes.findLastIndex(isVowel)
  if (hold && vowel < 0) throw new Error('Pick a syllable with a vowel')
  const boundary = hold ? vowel + 1 : cut
  if (!hold && (cut < 1 || cut >= s.phonemes.length))
    throw new Error('Choose a split between sounds')
  return [
    { ...s, phonemes: s.phonemes.slice(0, boundary) },
    { ...s, phonemes: s.phonemes.slice(hold ? vowel : boundary), text: hold ? '—' : '+' }
  ]
}

// Older pads only store spelling fragments. Recover word boundaries once on edit,
// including numbered labels such as "7 (2)".
export function laneWords({ syllables, text }: Lyrics): LyricSyllable[] {
  const words = text.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|[0-9]/gu) ?? []
  let chars = 0,
    word = 0
  return syllables.map((s, i) => {
    if (s.word !== undefined || s.pause) return s
    const result = { ...s, word }
    chars += s.text.length
    if (
      chars >= (words[word]?.length ?? 0) &&
      !syllables[i + 1]?.text.startsWith((words[word] ?? '') + ' (')
    ) {
      word++
      chars = 0
    }
    return result
  })
}

export function movePart(notes: Note[], index: number, id: number): Note[] {
  const target = notes.find((n) => n.id === id)
  if (!target) throw new Error('Choose a note')
  const next = notes.map((n) => {
    const copy = { ...n }
    if (n.id === id) copy.syllable = index
    else if (n.syllable === index) {
      if (target.syllable === undefined) delete copy.syllable
      else copy.syllable = target.syllable
    }
    return copy
  })
  if (target.syllable !== undefined && !notes.some((n) => n.syllable === index))
    throw new Error('Choose a free note')
  return checkNotes(next)
}

export function pronunciation(parts: LyricSyllable[]): string {
  return parts.flatMap((s) => s.phonemes.map((p) => (isVowel(p) ? p + s.stress : p))).join(' ')
}

// Keep existing assignments. Insertions take the next available note, shifting
// subsequent syllables only as far as necessary. Missing parts remain editable.
export function replaceParts(
  notes: Note[],
  parts: LyricSyllable[],
  at: number,
  count: number,
  insert: LyricSyllable[]
): { notes: Note[]; syllables: LyricSyllable[] } {
  const syllables = parts.toSpliced(at, count, ...insert)
  if (
    syllables.length > MAX_SYLLABLES ||
    insert.some((s) => s.phonemes.length > MAX_PHONEMES || s.text.length > MAX_LYRICS_CHARS)
  )
    throw new Error('This edit exceeds the lyrics limit')
  const delta = insert.length - count
  const next = notes.map((n) => {
    const copy = { ...n }
    if (n.syllable !== undefined) {
      if (n.syllable >= at + count) copy.syllable = n.syllable + delta
      else if (n.syllable >= at + insert.length) delete copy.syllable
    }
    return copy
  })
  const line = next.toSorted((a, b) => a.start - b.start)
  const pending = Array.from({ length: Math.max(0, delta) }, (_, i) => at + count + i)
  const anchor = line.find((n) => n.syllable === (count ? at + count - 1 : at + delta))
  if (anchor && pending.length) {
    for (const n of line) {
      if (n.start < anchor.start || (count && n.start === anchor.start)) continue
      if (
        n.syllable === undefined &&
        line.some((other) => other.start === n.start && other.syllable !== undefined)
      )
        continue
      const index = pending.shift()
      if (index === undefined) break
      if (n.syllable !== undefined) pending.push(n.syllable)
      n.syllable = index
    }
  }
  return { notes: checkNotes(next), syllables }
}

function checkNotes(notes: Note[]) {
  const starts = new Set<number>()
  for (const n of notes)
    if (n.syllable !== undefined) {
      if (starts.has(n.start)) throw new Error('Choose notes with different start times')
      starts.add(n.start)
    }
  return notes
}
