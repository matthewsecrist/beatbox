import type { LyricSyllable } from '../types.js'
import type { LyricToken } from './lyrics.js'

import { MIN_LENGTH, type Note } from '../synth/notes.js'

// Lines typed words up with notes, a syllable each, for a loop to sing.

// What a loop can store; the server refuses more.
export const MAX_LYRICS_CHARS = 500
export const MAX_SYLLABLES = 500
export const MAX_PHONEMES = 32 // in one syllable

export interface Alignment {
  // Notes past the last syllable: they keep the pad's sound.
  extra: Note[]
  pairs: { note: Note | null; syllable: LyricSyllable }[]
  // Why these words can't be sung on these notes yet; null when they can.
  problem: null | string
}

// Every syllable in order, each on the next note. Nothing is left out: syllables
// without a note stay in `pairs`, and are a problem.
export function alignLyrics(syllables: LyricSyllable[], notes: Note[]): Alignment {
  const line = notes.toSorted((a, b) => a.start - b.start || a.midi - b.midi)
  const pairs = syllables.map((syllable, i) => ({ note: line[i] ?? null, syllable }))
  return { extra: line.slice(syllables.length), pairs, problem: problemWith(syllables, line) }
}

// The notes with a finished alignment on them, in place of any words they sang.
export function singNotes(notes: Note[], { pairs }: Alignment): Note[] {
  const sung = new Map(pairs.map(({ note }, i) => [note?.id, i]))
  return silenceNotes(notes).map((note) => {
    const syllable = sung.get(note.id)
    return syllable === undefined ? note : { ...note, syllable }
  })
}

// The notes back on the pad's own sound.
export const silenceNotes = (notes: Note[]): Note[] =>
  notes.map((note) => {
    const plain = { ...note }
    delete plain.syllable
    return plain
  })

// The words' syllables, each with its share of the spelling. Rests come from the
// notes, so punctuation's pauses are left to them.
export const lyricSyllables = (tokens: LyricToken[]): LyricSyllable[] =>
  tokens.flatMap((token) => {
    if (token.kind === 'pause') return []
    const parts = splitWord(token.text, token.syllables.length)
    return token.syllables.map((s, i) => ({ ...s, text: parts[i] ?? token.text }))
  })

const DIGRAPHS = /^(ch|ck|ph|sh|th|wh)$/i

// A word's spelling in `count` parts ("hel", "lo"), split around its vowels. One
// whose spelling doesn't show its syllables is numbered instead ("7 (2)").
export function splitWord(word: string, count: number): string[] {
  if (count < 2) return [word]
  const groups = [...word.matchAll(/(?!^y)[aeiouyà-æè-ïò-öø-ý]+/gi)].map((m) => ({
    end: m.index + m[0].length,
    start: m.index
  }))
  // A silent E at the end.
  if (groups.length === count + 1 && /[^aeiouy]e$/i.test(word)) groups.pop()
  if (groups.length !== count)
    return Array.from({ length: count }, (_, i) => (i ? `${word} (${i + 1})` : word))
  const cuts = groups.slice(1).map(({ start }, i) => {
    const end = groups[i]?.end ?? 0
    const between = word.slice(end, start)
    if (/^ng$/i.test(between)) return start
    return between.length < 2 || DIGRAPHS.test(between) ? end : end + 1
  })
  return [0, ...cuts].map((cut, i) => word.slice(cut, cuts[i]))
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

function problemWith(syllables: LyricSyllable[], line: Note[]): null | string {
  if (!line.length) return 'Draw a note for each syllable first'
  const long = syllables.find((s) => s.phonemes.length > MAX_PHONEMES)
  if (long) return `“${long.text.slice(0, 20)}…” is too long to sing on one note`
  if (syllables.length > MAX_SYLLABLES) return `That's over ${MAX_SYLLABLES} syllables`
  const together = line.find((n, i) => {
    const next = line[i + 1]
    return next && next.start - n.start < MIN_LENGTH
  })
  if (together)
    return `Notes start together at beat ${Math.round((together.start + 1) * 100) / 100}: one voice sings one note at a time, so choose which to sing`
  const missing = syllables.length - line.length
  if (missing > 0)
    return `${plural(syllables.length, 'syllable')} but only ${plural(line.length, 'note')}: add ${missing} more, or use fewer words`
  return null
}
