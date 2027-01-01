import { expect, test } from 'vitest'

import type { Loop } from '../types.js'

import { LIBRARY, libraryLoop } from '../library.js'
import { presetSchema } from '../server/validation.js'
import { FACTORY_PRESETS } from './factory_presets.js'
import { filterPresets, presetItems, presetPreviewLoop } from './presets.js'

test('preset search combines words and facets, with OR within a facet and untagged saved sounds', () => {
  const items = presetItems([{ id: 'mine', name: 'My Bass' }])
  const acid = items.find((item) => item.name === 'Acid Bass')
  expect(acid).toBeDefined()
  expect(filterPresets(items, '  ACID bass ', { source: ['Factory'] })).toEqual([acid])
  expect(filterPresets(items, 'Acid', { source: ['Saved'] })).toEqual([])
  expect(filterPresets(items, 'Acid', { instrument: ['Bass', 'Lead'] })).toEqual([acid])
  expect(filterPresets(items, 'Acid', { genre: ['Afrobeat'], instrument: ['Bass'] })).toEqual([])
  expect(
    filterPresets(items, 'my bass', { instrument: ['Unclassified'], source: ['Saved'] }).map(
      (item) => item.id
    )
  ).toEqual(['mine'])
  expect(filterPresets(items, ' ', {})).toEqual(items)
})

test('preset previews keep the selected score and timing without inheriting or changing its sound', () => {
  const selected: Loop = {
    bpm: 90,
    events: [
      { midi: 67, on: true, t: 0.5, velocity: 0.4 },
      { midi: 67, on: false, t: 1.5 }
    ],
    length: 2.667,
    params: { drive: 1, filter_cutoff: 50 },
    slot: 2
  }
  const params = { filter_cutoff: 8000 }
  expect(presetPreviewLoop(params, 120, selected, 60, 'Chapel Hum')).toEqual({
    ...selected,
    params
  })
  expect(selected.params).toEqual({ drive: 1, filter_cutoff: 50 })
  expect(presetPreviewLoop(params, 120, null, 48)).toEqual({
    bpm: 120,
    events: [
      { midi: 48, on: true, t: 0 },
      { midi: 48, on: false, t: 1 }
    ],
    length: 2,
    params,
    slot: 0
  })
})

test('empty pads and pads with only note-offs use the same examples as no selection', () => {
  const pad: Loop = { bpm: 90, events: [], length: 4, params: {}, slot: 2 }
  for (const name of ['Chapel Hum', undefined]) {
    const example = presetPreviewLoop({}, 120, null, 60, name)
    expect(example.events.some((event) => event.on)).toBe(true)
    expect(presetPreviewLoop({}, 120, pad, 60, name)).toEqual(example)
    const released = { ...pad, events: [{ midi: 60, on: false as const, t: 1 }] }
    expect(presetPreviewLoop({}, 120, released, 60, name)).toEqual(example)
  }
})

test('vocoder previews supply speech and preserve existing lyric pads', () => {
  const params = { vocoder_mix: 0.8 }
  const loop = presetPreviewLoop(params, 120, null, 48)
  expect(loop.lyrics?.text).toBe('Hello')
  expect(loop.events.filter((e) => e.on).map((e) => e.syllable)).toEqual([0, 1])
  expect(presetPreviewLoop(params, 120, loop, 60)).toEqual(loop)
  expect(presetPreviewLoop({}, 120, loop, 60).lyrics).toBeUndefined()
})

// Rollout inventory relative to the original 50 sounds (#133).
const expansion = {
  ensembles: [
    'Warm Strings',
    'Tremolo Strings',
    'Festival Brass',
    'Velvet Fifths',
    'Parade Reeds',
    'Wide Saw',
    'Stack Bass',
    'Glass Organ',
    'Plectrum Ensemble',
    'Slow Cinema'
  ],
  modulation: [
    'Snap Bass',
    'Steam Keys',
    'Elastic Lead',
    'Bloom Pad',
    'Chopper Brass',
    'Tension Bell',
    'Pressure Wave',
    'Reverse Halo'
  ],
  strings: [
    'Singing Cello',
    'Viola Shimmer',
    'Violin Flutter',
    'Short Bow',
    'Pizzicato Cello',
    'Walking Bass',
    'Solo Violin',
    'Solo Viola',
    'Solo Cello',
    'Double Bass'
  ],
  vocals: [
    'Talking Bass',
    'Choir Ahh',
    'Choir Ooh',
    'Chapel Hum',
    'Silver Choir',
    'Low Mass',
    'Vowel Tide',
    'Scat Keys',
    'Siren Call',
    'Bubble Bass',
    'Jawbreaker',
    'Talkbox Lead'
  ],
  wavetables: [
    'Phase Current',
    'Glass Bloom',
    'Orbit Keys',
    'Circuit Singer',
    'Ripple Chimes',
    'Prism Pad',
    'Gravel Bass',
    'Copper Wire',
    'Reef Flute',
    'Oil Slick',
    'Sun Bleach',
    'Aurora Veil',
    'Pixel Pipe',
    'Rain Harp',
    'Whale Song'
  ]
}
test('all 55 expansion sounds have unique names, valid patches and tagged playable demos', () => {
  const names = Object.values(expansion).flat()
  expect(new Set(names).size).toBe(55)
  const items = presetItems([])
  expect(new Set(items.map((i) => i.name)).size).toBe(items.length)
  for (const name of names) {
    const { params } = presetSchema.parse(FACTORY_PRESETS.find((p) => p.name === name))
    const item = items.find((i) => i.name === name)
    expect(item?.genre.length, name).toBeGreaterThan(0)
    expect(item?.instrument.length, name).toBeGreaterThan(0)
    const demo = LIBRARY.find((i) => i.type === 'Loop' && i.sound === name)
    if (demo?.type !== 'Loop') throw new Error(name)
    const preview = presetPreviewLoop(params, 103, null, 60, name)
    expect(preview, name).toEqual(libraryLoop(demo, 0, 103))
    expect(preview.events.length, name).toBeGreaterThan(0)
  }
})
