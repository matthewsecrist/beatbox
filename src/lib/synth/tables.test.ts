import { expect, test } from 'vitest'

import { presetSchema, songSchema } from '../server/validation.js'
import { SongStore } from '../song.svelte.js'
import { DEFAULT_PARAMS } from './engine.js'
import { FACTORY_PRESETS } from './factory_presets.js'
import { presetItems, presetPreviewLoop } from './presets.js'
import { BANKS } from './wavetable_dsp.js'

test('table presets have browser tags and keep both scanners through pad undo and shared playback', () => {
  for (const name of ['Prism Pad', 'Gravel Bass', 'Ripple Chimes']) {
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

test('each bank survives JSON preset and song reload on both oscillators', () => {
  for (const bank of Object.keys(BANKS)) {
    const params = {
      ...DEFAULT_PARAMS,
      osc1_bank: bank,
      osc1_mode: 'wavetable',
      osc2_bank: bank,
      osc2_mode: 'wavetable'
    }
    const preset = presetSchema.parse(JSON.parse(JSON.stringify({ name: bank, params })))
    const store = new SongStore()
    store.setLoop(presetPreviewLoop(preset.params, 120, null, 48))
    const song = songSchema.parse(JSON.parse(JSON.stringify({ ...store.toSongDoc(), name: bank })))
    expect(new SongStore(song).loops[0]?.params).toMatchObject({ osc1_bank: bank, osc2_bank: bank })
  }
})
