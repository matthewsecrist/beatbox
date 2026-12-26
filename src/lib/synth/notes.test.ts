import { expect, test } from 'vitest'

import type { Loop } from '../types.js'

import {
  bendDurations,
  clampNote,
  eventsFromNotes,
  fitToLength,
  loopFromNotes,
  type Note,
  notesFromLoop,
  quantize,
  snap,
  snapDown
} from './notes.js'

const note = (midi: number, start: number, length: number, id = 0): Note => ({
  id,
  length,
  midi,
  start,
  velocity: 1
})
const shape = (notes: Note[]) => notes.map(({ length, midi, start }) => ({ length, midi, start }))

// One bar at 120 BPM (2 s): C4 on beat 1, E4 on beat 3 held to the end.
const loop: Loop = {
  bpm: 120,
  events: [
    { midi: 60, on: true, t: 0 },
    { midi: 64, on: true, t: 1 },
    { midi: 60, on: false, t: 0.25 },
    { midi: 64, on: false, t: 2 }
  ],
  length: 2,
  params: {},
  slot: 0
}

test('events become notes in beats, and back to the same events', () => {
  const view = notesFromLoop(loop, 120)

  expect(view.beats).toBe(4)
  expect(shape(view.notes)).toStrictEqual([
    { length: 0.5, midi: 60, start: 0 },
    { length: 2, midi: 64, start: 2 }
  ])
  expect(eventsFromNotes(view.notes, 120)).toStrictEqual([
    { midi: 60, on: true, t: 0 },
    { midi: 60, on: false, t: 0.25 },
    { midi: 64, on: true, t: 1 },
    { midi: 64, on: false, t: 2 }
  ])
})

test('a note keeps its velocity through the piano roll; full velocity is left out', () => {
  const soft = {
    events: [
      { midi: 60, on: true, t: 0, velocity: 0.4 },
      { midi: 60, on: false, t: 0.5 },
      { midi: 62, on: true, t: 0.5 }, // saved before velocity: full
      { midi: 62, on: false, t: 1 }
    ],
    length: 2
  }
  const view = notesFromLoop(soft, 120)
  expect(view.notes.map((n) => [n.midi, n.velocity])).toStrictEqual([
    [60, 0.4],
    [62, 1]
  ])
  expect(eventsFromNotes(view.notes, 120)).toStrictEqual(soft.events)
})

test('a note still held at the end, or restarted, is closed', () => {
  const view = notesFromLoop(
    {
      events: [
        { midi: 60, on: true, t: 0 },
        { midi: 60, on: true, t: 0.5 },
        { midi: 67, on: true, t: 1 }
      ],
      length: 2
    },
    120
  )

  expect(shape(view.notes)).toStrictEqual([
    { length: 1, midi: 60, start: 0 },
    { length: 3, midi: 60, start: 1 },
    { length: 2, midi: 67, start: 2 }
  ])
})

test('a loop that is not whole bars is rounded up to whole bars', () => {
  expect(notesFromLoop({ events: [], length: 2.5 }, 120).beats).toBe(8)
  expect(notesFromLoop({ events: [], length: 0.1 }, 120).beats).toBe(4)
})

test('notes on the grid survive the millisecond rounding of a save', () => {
  // At 110 BPM a 16th note is 0.13636 s, stored as 0.136 s; one bar is 2.182 s.
  const notes = [note(60, 0.25, 0.25), note(64, 3.75, 0.25)]
  const saved = loopFromNotes(loop, { beats: 4, notes }, 110)
  const view = notesFromLoop(saved, 110)

  expect(saved.length).toBe(2.182)
  expect(view.beats).toBe(4)
  expect(shape(view.notes)).toStrictEqual(shape(notes))
})

test('back-to-back notes on one pitch put the note-off first', () => {
  const events = eventsFromNotes([note(60, 1, 1), note(60, 0, 1)], 60)

  expect(events).toStrictEqual([
    { midi: 60, on: true, t: 0 },
    { midi: 60, on: false, t: 1 },
    { midi: 60, on: true, t: 1 },
    { midi: 60, on: false, t: 2 }
  ])
})

test('an edited loop keeps its sound and gets its length and tempo from the notes', () => {
  const edited = loopFromNotes(loop, { beats: 8, notes: [note(72, 4, 1)] }, 100)

  expect(edited).toStrictEqual({
    bpm: 100,
    events: [
      { midi: 72, on: true, t: 2.4 },
      { midi: 72, on: false, t: 3 }
    ],
    length: 4.8,
    params: {},
    slot: 0
  })
})

test('snapping rounds to the nearest grid line, or down', () => {
  expect(snap(0.37, 0.25)).toBe(0.25)
  expect(snap(0.38, 0.25)).toBe(0.5)
  expect(snapDown(0.49, 0.25)).toBe(0.25)
  expect(snapDown(0.5, 0.25)).toBe(0.5)
})

test('quantize moves starts to the grid, keeping lengths inside the loop', () => {
  const notes = quantize([note(60, 0.1, 0.4), note(62, 3.6, 1), note(64, 3.9, 0.5)], 0.5, 4)

  // 3.6 snaps to 3.5 and is trimmed to end with the loop; 3.9 snaps to the loop end
  // and is dropped.
  expect(shape(notes)).toStrictEqual([
    { length: 0.4, midi: 60, start: 0 },
    { length: 0.5, midi: 62, start: 3.5 }
  ])
})

test('shortening a loop drops notes past the end and trims the rest', () => {
  const notes = fitToLength([note(60, 0, 8), note(62, 3.5, 1), note(64, 4, 1)], 4)

  expect(shape(notes)).toStrictEqual([
    { length: 4, midi: 60, start: 0 },
    { length: 0.5, midi: 62, start: 3.5 }
  ])
})

test('a dragged note stays inside the loop and the pitch range', () => {
  expect(clampNote(note(200, -1, 2), 4, [36, 96])).toMatchObject({
    length: 2,
    midi: 96,
    start: 0
  })
  expect(clampNote(note(10, 3.5, 2), 4, [36, 96])).toMatchObject({
    length: 2,
    midi: 36,
    start: 2
  })
})

test('bends stay in beats through dragging, resizing, quantizing, trimming and saving', () => {
  const bend = { in: { duration: 0.5, semitones: -2 }, out: { duration: 1, semitones: 7 } }
  const bent = { ...note(60, 0.1, 2), bend }
  const moved = clampNote({ ...bent, midi: 64, start: 3.1 }, 8, [36, 96])
  const resized = clampNote({ ...moved, length: 1 }, 8, [36, 96])
  const notes = fitToLength(quantize([resized], 0.25, 8), 3.5)
  const saved = loopFromNotes(loop, { beats: 4, notes }, 110)
  const restored = notesFromLoop(saved, 110).notes[0]
  expect(restored).toMatchObject({ bend, length: 0.5, midi: 64, start: 3 })
  expect(saved.events[1]).not.toHaveProperty('bend')
  expect(bent).toMatchObject({ bend, length: 2, midi: 60, start: 0.1 })
})

test('oversize bends meet at zero, preserving their ratio; zero offsets take no time', () => {
  const bend = { in: { duration: 2, semitones: -12 }, out: { duration: 6, semitones: 7 } }
  expect(bendDurations(bend, 1)).toStrictEqual([0.25, 0.75])
  expect(bendDurations(bend, 8)).toStrictEqual([2, 6])
  expect(bendDurations({ ...bend, in: { duration: 128, semitones: 0 } }, 1)).toStrictEqual([0, 1])
  expect(bendDurations(undefined, 1)).toStrictEqual([0, 0])
})

test('a loop opens in whole bars of the song’s time signature', () => {
  const loop = { events: [], length: 3 } // 6 beats at 120
  expect(notesFromLoop(loop, 120).beats).toBe(8)
  expect(notesFromLoop(loop, 120, 3).beats).toBe(6)
})
