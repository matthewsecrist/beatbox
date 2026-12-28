import { expect, test } from 'vitest'

import { presetSchema, songSchema } from '../server/validation.js'
import { SongStore } from '../song.svelte.js'
import { FACTORY_PRESETS } from './factory_presets.js'
import { presetPreviewLoop } from './presets.js'

test.each(['Orbit Keys', 'Glass Bloom', 'Phase Current'])(
  '%s keeps modulation through preset, pad, undo and shared reload',
  (name) => {
    const patch = FACTORY_PRESETS.find((x) => x.name === name)
    const preset = presetSchema.parse(patch)
    const store = new SongStore()
    store.setLoop(presetPreviewLoop(preset.params, 120, null, 48))
    store.setParam('routes', [], 0)
    store.undo()
    const saved: unknown = JSON.parse(JSON.stringify({ ...store.toSongDoc(), name }))
    const shared = new SongStore(songSchema.parse(saved))
    expect(shared.loops[0]?.params).toEqual(patch?.params)
  }
)

test('rejects invalid routes', () => {
  const route = { amount: 0.5, bypass: false, source: 'velocity', target: 'pitch' }
  for (const routes of [
    [{ ...route, target: 'bad' }],
    [{ ...route, amount: -1.1 }],
    Array(13).fill(route)
  ])
    expect(presetSchema.safeParse({ name: 'Test', params: { routes } }).success).toBe(false)
})

test('warp validation bounds both oscillators independently', () => {
  for (const params of [
    { osc1_amount: -0.1 },
    { osc2_amount: 1.1 },
    { osc1_warp: 'unknown' },
    { osc2_warp: 'unknown' }
  ]) {
    expect(presetSchema.safeParse({ name: 'Bad', params }).success).toBe(false)
  }
})
