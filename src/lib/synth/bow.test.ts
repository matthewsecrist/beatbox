import { expect, test } from 'vitest'

import { Bow } from './bow.js'

test.each([44100, 48000])('bowed tuning and stability at %i', (rate) => {
  for (const body of ['cello', 'violin'] as const) {
    for (const edge of [0, 1]) {
      const bow = new Bow(rate, body)
      const hz = body === 'violin' ? 880 : 65.406
      const target = hz * 2 ** (2 / 12)
      const data = Float32Array.from({ length: rate * 2 }, (_, i) =>
        bow.sample(hz + (target - hz) * Math.min(1, i / rate), edge, edge, edge)
      )
      expect(data.every((x) => Math.abs(x) <= 1)).toBe(true)
      const tail = data.subarray(rate * 1.5)
      const power = tail.reduce((a, x) => a + x * x, 0)
      expect(power / tail.length).toBeGreaterThan(0.0005)
      const lag = Math.round(rate / target)
      const error = tail.subarray(lag).reduce((a, x, i) => a + (x - (tail[i] ?? 0)) ** 2, 0)
      expect(error / power).toBeLessThan(0.05)
    }
  }
})
