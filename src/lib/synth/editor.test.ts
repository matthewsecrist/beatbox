import { expect, test } from 'vitest'

import { presetSchema } from '../server/validation.js'
import { variation } from './editor.js'
import { DEFAULT_PARAMS } from './engine.js'
import { FACTORY_PRESETS } from './factory_presets.js'

test('variations stay playable and preserve every preset’s source, routing and mix level', () => {
  for (const { name, params } of FACTORY_PRESETS) {
    const p = { ...DEFAULT_PARAMS, ...params }
    for (const edge of [0, 1]) {
      const next = variation(p, () => edge)
      expect(presetSchema.safeParse({ name, params: next }).success, name).toBe(true)
      expect(next).toMatchObject({
        bow_articulation: p.bow_articulation,
        level: p.level,
        pan: p.pan,
        routes: p.routes,
        sound_mode: p.sound_mode,
        unison_count: p.unison_count,
        volume: p.volume
      })
    }
  }
})
