import { expect, test } from 'vitest'

import type { LyricSyllable } from '../types.js'

import { presetSchema, songSchema } from '../server/validation.js'
import { SongStore } from '../song.svelte.js'
import { loopFromNotes, type Note, notesFromLoop } from '../synth/notes.js'
import { silenceNotes } from './alignment.js'
import { divide, laneWords, movePart, pronunciation, replaceParts } from './lane.js'
import { planSinging } from './singing.js'

const light: LyricSyllable = { phonemes: ['L', 'AY', 'T'], stress: 1, text: 'light' }
const notes: Note[] = [0, 1, 2].map((id) => ({
  id,
  length: 1,
  midi: 52 + id,
  start: id,
  velocity: 0.8,
  ...(id === 0 && { syllable: 0 })
}))
test('held vowels move the ending to the final note and do not repeat the attack', () => {
  const parts = divide(light, 1, true)
  expect(parts.map((p) => p.phonemes)).toEqual([
    ['L', 'AY'],
    ['AY', 'T']
  ])
  expect(pronunciation(divide(light, 1, false))).toBe('L AY1 T')
  const held = replaceParts(notes, [light], 0, 1, parts)
  expect(held.notes.map((n) => n.syllable)).toEqual([0, 1, undefined])
  expect(movePart(held.notes, 0, 1).map((n) => n.syllable)).toEqual([1, 0, undefined])
  expect(replaceParts(held.notes, parts, 0, 2, [light]).notes).toEqual(notes)
  const joined = planSinging({ phonemes: ['OW', 'B', 'AA', 'T'], stress: 1 }, 0.6)
  expect(joined.reduce((sum, s) => sum + s.duration, 0)).toBeCloseTo(0.6)
})
test('move, duplicate, delete, undo and share keep the lyrics and unique references', () => {
  const store = new SongStore()
  const text = 'light'
  const parts = laneWords({ syllables: [light], text })
  const inserted = replaceParts(notes, parts, 0, 0, [
    { pause: 'rest', phonemes: ['HH'], stress: 0, text: 'rest' }
  ])
  const lyrics = { syllables: inserted.syllables, text }
  const moved = movePart(inserted.notes, 1, 2)
  const copy = silenceNotes(moved).find((n) => n.id === 2)
  if (!copy) throw new Error('Missing copy')
  const view = { beats: 4, notes: [...moved, { ...copy, id: 3, start: 3 }] }
  const loop = loopFromNotes(
    { bpm: 120, events: [], length: 2, lyrics, params: {}, slot: 0 },
    view,
    120
  )
  store.setLoop(loop)
  store.setLoop(loopFromNotes(loop, { ...view, notes: view.notes.filter((n) => n.id !== 2) }, 120))
  expect(store.loops[0]?.lyrics).toEqual(lyrics)
  store.undo()
  const shared = songSchema.parse({ ...store.toSongDoc(), name: 'Test' })
  const reopened = new SongStore(shared).loops[0]
  if (!reopened) throw new Error('Missing loop')
  expect(reopened.lyrics).toEqual(lyrics)
  expect(notesFromLoop(reopened, 120).notes.map((n) => n.syllable)).toEqual([
    0,
    undefined,
    1,
    undefined
  ])
  expect(presetSchema.parse({ name: 'Test', params: { lyrics } }).params).not.toHaveProperty(
    'lyrics'
  )
})
