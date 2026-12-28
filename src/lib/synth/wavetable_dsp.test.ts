import { expect, test } from 'vitest'

import {
  type Bank,
  BANKS,
  lookup,
  TABLE_BYTES,
  TableOscillator,
  tables,
  warpPhase,
  waveform
} from './wavetable_dsp.js'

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

test('all banks share the reported storage and scan between distinct, balanced endpoints', () => {
  const banks = Object.keys(BANKS) as Bank[]
  expect(banks).toHaveLength(12)
  expect(banks.reduce((sum, bank) => sum + tables(bank).byteLength, 0)).toBe(TABLE_BYTES)
  for (const bank of banks) {
    const data = tables(bank)
    expect(tables(bank)).toBe(data)
    let difference = 0
    for (let j = 0; j <= 8; j++) {
      const x = j / 8
      let jump = 0,
        mean = 0,
        power = 0
      for (let i = 0; i < 1024; i++) {
        const sample = (p: number) => lookup(data, i / 1024, p, 1 / 1024)
        const y = sample(x)
        mean += y
        power += y * y
        jump = Math.max(jump, Math.abs(sample(x - 1e-7) - sample(x + 1e-7)))
        if (!j) difference += Math.abs(y - sample(1))
      }
      expect(mean / 1024).toBeCloseTo(0, 6)
      expect(jump).toBeLessThan(0.00001)
      expect(Math.sqrt(power / 1024), bank).toBeGreaterThan(0.25)
      expect(Math.sqrt(power / 1024)).toBeLessThan(0.401)
    }
    expect(difference / 1024, bank).toBeGreaterThan(0.04)
  }
})

test('cached pitch follows bends and detune while position keeps moving', () => {
  const osc = new TableOscillator('spectral', 48000)
  let phase = 0
  let error = 0
  for (let i = 0; i < 4096; i++) {
    const position = i / 4096
    const frequency = i < 1024 ? 220 : i < 2048 ? 440 : i * 8
    const detune = i < 1536 ? 0 : 700
    const step = (frequency * 2 ** (detune / 1200)) / 48000
    const expected = lookup(tables('spectral'), phase, position, step)
    error = Math.max(error, Math.abs(osc.sample(frequency, detune, position) - expected))
    phase = (phase + step) % 1
  }
  expect(error).toBeLessThan(1e-6)
})

test.each([44100, 48000])('warp keeps the cycle and limits folded harmonics at %i Hz', (rate) => {
  for (const amount of [-1, 1]) {
    const osc = new TableOscillator('basic', rate)
    let count = 0,
      previous = 0
    for (let i = 0; i < rate; i++) {
      const x = osc.sample(440, 0, 0, amount)
      if (previous <= 0 && x > 0) count++
      previous = x
    }
    expect(count).toBe(440)
    expect(warpPhase(0, amount)).toBeCloseTo(0, 10)
    expect(warpPhase(1, amount)).toBeCloseTo(1, 10)
    // A bin-centred high note. Energy outside DC and its five legal
    // harmonics measures foldback without leakage from the window.
    const high = new TableOscillator('basic', rate)
    const y = Array.from({ length: 1024 }, () => high.sample((rate * 93) / 1024, 0, 0, amount))
    const total = y.reduce((s, x) => s + x * x, 0) / y.length
    let legal = 0
    for (let h = 0; h <= 5; h++) {
      const phase = (2 * Math.PI * h * 93) / y.length
      const re = y.reduce((s, x, i) => s + x * Math.cos(phase * i), 0) / y.length
      const im = y.reduce((s, x, i) => s + x * Math.sin(phase * i), 0) / y.length
      legal += (h ? 2 : 1) * (re * re + im * im)
    }
    expect((total - legal) / total).toBeLessThan(0.0001)
  }
})

test('zero warp is transparent and both curves increase continuously', () => {
  const plain = new TableOscillator('glass', 48000),
    warped = new TableOscillator('glass', 48000)
  let error = 0
  for (let i = 0; i < 1024; i++) {
    error = Math.max(error, Math.abs(plain.sample(440, 0, 0.3) - warped.sample(440, 0, 0.3, 0)))
    for (const mode of [-1, 1]) {
      const delta = warpPhase((i + 1) / 1024, mode) - warpPhase(i / 1024, mode)
      if (delta <= 0 || delta > 2 / 1024) throw new Error('Phase discontinuity')
    }
  }
  expect(error).toBe(0)
  expect(waveform('glass', 0.4, 'bend', 0)).toBe(waveform('glass', 0.4))
  expect(waveform('glass', 0.4, 'bend', 1)).not.toBe(waveform('glass', 0.4, 'asymmetric', 1))
})
