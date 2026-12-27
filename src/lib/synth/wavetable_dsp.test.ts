import { expect, test } from 'vitest'

import { type Bank, BANKS, lookup, TableOscillator, tables } from './wavetable_dsp.js'

test.each([44100, 48000])('tunes and sweeps at %i Hz', (rate) => {
  const osc = new TableOscillator('basic', rate)
  let count = 0,
    previous = 0
  for (let i = 0; i < rate; i++) {
    const current = osc.sample(220, 1200, 0)
    if (current > 0 && previous <= 0) count++
    previous = current
  }
  expect(count).toBe(440)
  for (const bank of Object.keys(BANKS) as Bank[]) {
    const sweep = new TableOscillator(bank, rate)
    let maximum = 0
    for (let i = 0; i < rate; i++)
      maximum = Math.max(
        maximum,
        Math.abs(sweep.sample(220, -4800 + (14400 * i) / rate, (2 * i) / rate - 0.5))
      )
    expect(maximum).toBeLessThanOrEqual(1)
  }
})

test('continuous frame and octave boundaries, shared tables and no upper harmonics near Nyquist', () => {
  const data = tables('growl')
  expect(data).toBe(tables('growl'))
  for (const x of [0, 0.25, 0.5, 0.75, 1])
    for (let n = 1; n <= 256; n *= 2) {
      const step = 0.5 / n
      expect(lookup(data, 0.17, x - 1e-9, step - 1e-10)).toBeCloseTo(
        lookup(data, 0.17, x + 1e-9, step + 1e-10),
        5
      )
    }
  for (let i = 0; i < 128; i++)
    expect(lookup(data, i / 128, 1, 0.25)).toBeCloseTo(lookup(tables('basic'), i / 128, 0, 0.25), 6)
  expect(lookup(data, 0.25, 1, 0.51)).toBe(0)
})
