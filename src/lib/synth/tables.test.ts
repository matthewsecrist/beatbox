import { expect, test } from 'vitest'

import { presetSchema, songSchema } from '../server/validation.js'
import { SongStore } from '../song.svelte.js'
import { DEFAULT_PARAMS } from './engine.js'
import { FACTORY_PRESETS } from './factory_presets.js'
import { presetItems, presetPreviewLoop } from './presets.js'

test('table presets have browser tags and keep both scanners through pad undo and shared playback', () => {
  for (const name of ['Prism Pad', 'Gravel Bass']) {
    const factory = FACTORY_PRESETS.find((p) => p.name === name)
    if (!factory) throw new Error(name)
    const preset = presetSchema.parse(factory)
    expect(presetItems([]).find((p) => p.name === name)?.instrument.length).toBeGreaterThan(0)
    const loop = presetPreviewLoop(preset.params, 120, null, 48)
    const store = new SongStore()
    store.setLoop(loop)
    store.setParam('osc1_position', 0.99, 0)
    store.undo()
    const shared = new SongStore(songSchema.parse({ ...store.toSongDoc(), name }))
    expect(shared.loops[0]?.params).toEqual(preset.params)
  }
  expect(DEFAULT_PARAMS.osc1_mode).toBe('classic')
  expect(DEFAULT_PARAMS.osc2_mode).toBe('classic')
  for (const params of [{ osc2_mode: 'bad' }, { osc2_bank: 'bad' }, { osc1_position: 1.01 }]) {
    expect(presetSchema.safeParse({ name: 'test', params }).success).toBe(false)
  }
})
