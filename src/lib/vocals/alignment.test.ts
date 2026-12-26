import { expect, test } from 'vitest'

import type { Note } from '../synth/notes.js'

import { alignLyrics, lyricSyllables, singNotes, splitWord } from './alignment.js'
import { convertLyrics } from './lyrics.js'

const note = (id: number, start: number, midi = 60): Note => ({
  id,
  length: 1,
  midi,
  start,
  velocity: 1
})
const words = async (text: string) => lyricSyllables(await convertLyrics(text))

test.each([
  ['hello', 2, ['hel', 'lo']],
  ['Robot', 2, ['Ro', 'bot']],
  ['computer', 3, ['com', 'pu', 'ter']],
  ['mother', 2, ['mo', 'ther']],
  ['singing', 2, ['sing', 'ing']],
  ['sunrise', 2, ['sun', 'rise']],
  ['yellow', 2, ['yel', 'low']],
  ['time', 1, ['time']],
  ['7', 2, ['7', '7 (2)']]
])('spells %s in %i parts', (word, count, parts) => {
  expect(splitWord(word, count)).toStrictEqual(parts)
})

test('syllables go on the notes in the order they play, whatever order they were drawn in', async () => {
  const alignment = alignLyrics(await words('Hello, robot!'), [
    note(1, 3),
    note(2, 0),
    note(3, 2),
    note(4, 1)
  ])
  expect(alignment.problem).toBeNull()
  expect(alignment.pairs.map((p) => [p.syllable.text, p.note?.id])).toStrictEqual([
    ['Hel', 2],
    ['lo', 4],
    ['ro', 3],
    ['bot', 1]
  ])
})

test('too few notes is a problem that names no word as dropped', async () => {
  const { pairs, problem } = alignLyrics(await words('hello robot'), [note(1, 0), note(2, 1)])
  expect(problem).toBe('4 syllables but only 2 notes: add 2 more, or use fewer words')
  expect(pairs.map((p) => p.syllable.text)).toStrictEqual(['hel', 'lo', 'ro', 'bot'])
  expect(pairs.filter((p) => !p.note)).toHaveLength(2)
})

test('notes left over are listed, and keep the pad’s sound', async () => {
  const notes = [note(1, 0), { ...note(2, 1), syllable: 0 }, note(3, 2)]
  const alignment = alignLyrics(await words('hello'), notes)
  expect(alignment).toMatchObject({ extra: [{ id: 3 }], problem: null })
  expect(singNotes(notes, alignment).map((n) => n.syllable)).toStrictEqual([0, 1, undefined])
})

test('notes that start together, no notes, and an endless syllable are problems', async () => {
  const hello = await words('hello')
  expect(alignLyrics(hello, [note(1, 2), note(2, 2, 64)]).problem).toContain('together at beat 3')
  expect(alignLyrics(hello, []).problem).toContain('Draw a note')
  expect(
    alignLyrics(await words('x'.repeat(5) + 'bdfg'.repeat(20)), [note(1, 0)]).problem
  ).toContain('too long to sing on one note')
})
