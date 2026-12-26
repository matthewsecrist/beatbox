import { expect, test } from 'vitest'

import { convertLyrics } from './lyrics.js'

test('the singing milestone has four syllables, including secondary stress', async () => {
  const tokens = await convertLyrics('Hello robot')
  expect(tokens).toEqual([
    {
      end: 5,
      kind: 'word',
      source: 'dictionary',
      start: 0,
      syllables: [
        { phonemes: ['HH', 'AH'], stress: 0 },
        { phonemes: ['L', 'OW'], stress: 1 }
      ],
      text: 'Hello'
    },
    {
      end: 11,
      kind: 'word',
      source: 'dictionary',
      start: 6,
      syllables: [
        { phonemes: ['R', 'OW'], stress: 1 },
        { phonemes: ['B', 'AA', 'T'], stress: 2 }
      ],
      text: 'robot'
    }
  ])
})

test('keeps contractions and offsets across emoji, punctuation and repeated words', async () => {
  const text = "🎤 We’re, we're...\ncan't!"
  const tokens = await convertLyrics(text)
  expect(tokens.map((t) => text.slice(t.start, t.end))).toEqual([
    'We’re',
    ',',
    "we're",
    '...\n',
    "can't",
    '!'
  ])
  expect(tokens.map((t) => (t.kind === 'word' ? t.source : t.length))).toEqual([
    'dictionary',
    'short',
    'dictionary',
    'long',
    'dictionary',
    'long'
  ])
  expect(tokens[0]).toMatchObject({
    start: 3,
    syllables: [{ phonemes: ['W', 'IY', 'R'], stress: 1 }]
  })
  expect(await convertLyrics('  \t')).toEqual([])
  expect(await convertLyrics('')).toEqual([])
})

test('manual pronunciations only affect the chosen occurrence', async () => {
  const words = await convertLyrics('read read', new Map([[5, 'r iy1 d']]))
  expect(words[0]).toMatchObject({
    source: 'dictionary',
    syllables: [{ phonemes: ['R', 'EH', 'D'] }]
  })
  expect(words[1]).toMatchObject({
    source: 'override',
    syllables: [{ phonemes: ['R', 'IY', 'D'] }]
  })
  for (const invalid of ['', 'NOPE', 'R EH3 D', 'R1 EH D'])
    await expect(convertLyrics('read', new Map([[0, invalid]]))).rejects.toThrow(RangeError)
})

test('invented names have stable guesses, even without a written vowel', async () => {
  const tokens = await convertLyrics('Zóopquax Bzzzx')
  expect(tokens).toEqual(await convertLyrics('Zóopquax Bzzzx'))
  expect(tokens[0]).toMatchObject({
    source: 'fallback',
    syllables: [
      { phonemes: ['Z', 'UW', 'P'], stress: 1 },
      { phonemes: ['K', 'W', 'AE', 'K', 'S'], stress: 0 }
    ]
  })
  expect(tokens[1]).toMatchObject({ source: 'fallback', syllables: [{ stress: 1 }] })
})

test('strips CMU comments, preserves consonant-only words and splits common clusters', async () => {
  const tokens = await convertLyrics('Aalborg shh computer 2')
  expect(tokens[0]).toMatchObject({
    syllables: [{ phonemes: ['AO', 'L'] }, { phonemes: ['B', 'AO', 'R', 'G'] }]
  })
  expect(tokens[1]).toMatchObject({ syllables: [{ phonemes: ['SH'], stress: 0 }] })
  expect(tokens[2]).toMatchObject({
    syllables: [
      { phonemes: ['K', 'AH', 'M'] },
      { phonemes: ['P', 'Y', 'UW'] },
      { phonemes: ['T', 'ER'] }
    ]
  })
  expect(tokens[3]).toMatchObject({ syllables: [{ phonemes: ['T', 'UW'] }] })
})
