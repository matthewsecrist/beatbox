import { expect, test } from 'vitest'

import { SongStore } from '../../song.svelte.js'
import { voiceOf } from '../../vocals/characters.js'
import { EXAMPLES, getExample, listExamples } from './index.js'

test('Midnight Arcade is an example with loops and an arrangement', () => {
  const example = getExample('midnight-arcade')

  expect(example?.name).toBe('Midnight Arcade')
  expect(example?.loops.length).toBeGreaterThan(0)
  expect(example?.arrangement.length).toBeGreaterThan(0)
})

test('examples are listed by slug and name, and have unique names', () => {
  expect(listExamples()).toContainEqual({ name: 'Midnight Arcade', slug: 'midnight-arcade' })
  expect(new Set(EXAMPLES.map((e) => e.name)).size).toBe(EXAMPLES.length)
})

test("every example's sections play only pads that have a loop and patterns it has", () => {
  for (const example of EXAMPLES) {
    const slots = new Set(example.loops.map((l) => l.slot))
    const patterns = example.drums?.patterns.length ?? 0
    for (const section of example.arrangement) {
      expect(
        section.pads.filter((p) => !slots.has(p)),
        `${example.name}: ${section.name}`
      ).toStrictEqual([])
      if (section.drums)
        expect(section.pattern, `${example.name}: ${section.name}`).toBeLessThan(patterns)
    }
  }
})

test('an unknown slug is no example', () => {
  expect(getExample('nope')).toBeNull()
})

test('examples keep their sections’ drum fills through validation', () => {
  const example = getExample('acid-house')
  const groove = example?.arrangement.find((s) => s.name === 'Groove')
  expect(groove?.fill).toBe(true)
  expect(example?.drums?.fills?.[groove?.pattern ?? -1]).toBeTruthy()
})

test.each([
  ['trap', 0, 53, { out: { duration: 0.75, semitones: -12 } }],
  ['midnight-arcade', 3, 76, { in: { duration: 0.5, semitones: -2 } }]
])('%s preserves its expressive note bends when opened', (slug, slot, midi, bend) => {
  const example = getExample(slug)
  if (!example) throw new Error(`Missing example ${slug}`)
  const store = new SongStore(example)
  const loop = store.loops.find((loop) => loop?.slot === slot)
  expect(loop?.events.find((event) => event.on && event.t === 0)).toStrictEqual({
    bend,
    midi,
    on: true,
    t: 0
  })
  expect(loop?.events.filter((event) => !event.on).every((event) => !event.bend)).toBe(true)
})

test('Neon Relay keeps its four vocal parts aligned when opened', () => {
  const example = getExample('neon-relay')
  if (!example) throw new Error('Missing Neon Relay')
  const store = new SongStore(example)
  const vocals = store.loops.filter((loop) => loop?.lyrics)
  expect(vocals).toHaveLength(4)
  const lead = voiceOf(vocals[0]?.params ?? {})
  expect(lead).toMatchObject({ voice_breath: 0, voice_size: 1 })
  for (const loop of vocals) expect(voiceOf(loop?.params ?? {})).toEqual(lead)
  const parts = vocals.flatMap((loop) => loop?.lyrics?.syllables ?? [])
  expect(parts.some((s) => s.pause === 'breath')).toBe(false)
  expect(parts.some((s) => s.pause === 'rest')).toBe(true)
  expect(parts.some((s) => s.text === '—' && s.phonemes.join(' ') === 'UW')).toBe(true)
  for (const loop of vocals) {
    if (!loop?.lyrics) throw new Error('Missing vocal part')
    expect(loop.events.filter((event) => event.on).map((event) => event.syllable)).toEqual(
      loop.lyrics.syllables.map((_, index) => index)
    )
    expect(example.arrangement.some((section) => section.pads.includes(loop.slot))).toBe(true)
  }
})

test('Neon Relay gives the chorus room for a single slow two-note melody', () => {
  const song = getExample('neon-relay')
  const hook = song?.loops.find((loop) => loop.slot === 4)
  if (!hook?.lyrics || !song) throw new Error('Missing chorus')
  const notes = hook.events.filter((e) => e.on && !hook.lyrics?.syllables[e.syllable ?? -1]?.pause)
  expect(new Set(notes.map((n) => n.midi))).toEqual(new Set([50, 52]))
  expect(notes.every((n, i) => i === 0 || n.t - (notes[i - 1]?.t ?? 0) >= 0.5)).toBe(true)
  for (const section of song.arrangement.filter((s) => s.pads.includes(4))) {
    expect(section.pads.filter((slot) => slot >= 4)).toEqual([4])
    expect(section.bars).toBe(8)
  }
})

test('Above the Ridge keeps its string sections and balanced note events when opened', () => {
  const song = getExample('above-the-ridge')
  if (!song) throw new Error('Missing Above the Ridge')
  const loops = new SongStore(song).toSongDoc().loops
  expect(new Set(loops.map((l) => l.params?.bow_articulation))).toEqual(
    new Set(['legato', 'pizzicato', 'staccato', 'sustained', 'tremolo'])
  )
  for (const loop of loops) {
    expect(loop.params?.sound_mode).toBe('bow')
    const held = new Set<number>()
    for (const event of loop.events) {
      expect(held.has(event.midi)).toBe(!event.on)
      if (event.on) held.add(event.midi)
      else held.delete(event.midi)
      expect(event.t).toBeLessThanOrEqual(loop.length)
    }
    expect(held.size).toBe(0)
  }
})

test('Above the Ridge cues every string part at the next written bar', () => {
  const song = getExample('above-the-ridge')
  if (!song) throw new Error('Missing Above the Ridge')
  const { arrangement, loops } = new SongStore(song).toSongDoc()
  const carried = new Set<number>()
  for (const loop of loops) {
    let held = 0
    let bar = 1
    for (const [index, section] of arrangement.entries()) {
      if (!section.pads.includes(loop.slot)) {
        expect(held).toBe(0)
        continue
      }
      if (held > 0) carried.add(index)
      expect(section.padStarts?.[loop.slot] ?? 1).toBe(bar)
      const start = ((bar - 1) * 240) / (loop.bpm ?? 96)
      bar += section.bars
      const end = ((bar - 1) * 240) / (loop.bpm ?? 96)
      const events = loop.events.filter((e) => e.t >= start && e.t < end)
      expect(events.length).toBeGreaterThan(0)
      for (const event of events) held += event.on ? 1 : -1
    }
    expect(held).toBe(0)
    expect(((bar - 1) * 240) / (loop.bpm ?? 96)).toBe(loop.length)
  }
  for (let i = 1; i < arrangement.length; i++) {
    expect(carried.has(i)).toBe(true)
    expect(
      Math.abs((arrangement[i]?.bpm ?? 96) - (arrangement[i - 1]?.bpm ?? 96))
    ).toBeLessThanOrEqual(10)
  }
})

test('every note on Bad A.I.’s vocal pads sings a syllable', () => {
  const example = getExample('bad-ai')
  const vocals = example?.loops.filter((loop) => loop.lyrics) ?? []
  expect(vocals.map((loop) => loop.slot)).toStrictEqual([4, 5, 7])
  for (const { events, lyrics, slot } of vocals) {
    expect(
      events.filter((e) => e.on).map((e) => e.syllable),
      `pad ${slot + 1}`
    ).toStrictEqual(lyrics?.syllables.map((_, i) => i))
    expect(example?.arrangement.some((s) => s.pads.includes(slot))).toBe(true)
  }
})
