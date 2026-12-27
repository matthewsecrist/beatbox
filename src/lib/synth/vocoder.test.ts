import { expect, test } from 'vitest'

import { renderSung } from '../vocals/singing.js'
import { SPEECH_RATE } from '../vocals/speech.js'
import { DEFAULT_VOCODER, Vocoder } from './vocoder_dsp.js'

const wet = { ...DEFAULT_VOCODER, vocoder_mix: 1, vocoder_unvoiced: 0 }
test.each([44100, 48000])('matching bands follow speech and decay at %i Hz', (rate) => {
  const far = new Vocoder(rate, wet),
    near = new Vocoder(rate, wet)
  const fast = new Vocoder(rate, { ...wet, vocoder_release: 5 })
  let match = 0,
    other = 0,
    short = 0,
    tail = 0
  for (let i = 0; i < rate; i++) {
    const phase = (2 * Math.PI * i) / rate
    const tone = 0.12 * Math.sin(phase * 1000)
    const speech = i < rate / 2 ? tone : 0
    const a = near.sample(speech, tone)
    const b = far.sample(speech, 0.12 * Math.sin(phase * 250))
    const c = fast.sample(speech, tone)
    if (i < rate / 2) {
      match += a * a
      other += b * b
    } else {
      tail += a * a
      short += c * c
    }
  }
  expect(match).toBeGreaterThan(20 * other)
  expect(tail).toBeGreaterThan(3 * short)
  expect(tail).toBeLessThan(match)
})

test('silent modulator, dry speech and overloaded chords stay bounded', () => {
  const dsp = new Vocoder(48000, wet)
  for (let i = 0; i < 200; i++) expect(dsp.sample(0, Math.sin(i))).toBe(0)
  dsp.set(DEFAULT_VOCODER)
  expect(dsp.sample(-0.38, 1)).toBe(-0.38)
  dsp.set(wet)
  let peak = 0
  for (let i = 0; i < 4800; i++)
    peak = Math.max(peak, Math.abs(dsp.sample(Math.sin(i), 10 * Math.sin(i))))
  expect(peak).toBe(1)
})

test('unvoiced control restores the initial S of sat more strongly than the held vowel', () => {
  const word = renderSung({ phonemes: ['S', 'AE', 'T'], stress: 1 }, 48, 0.6)
  const dsp = new Vocoder(SPEECH_RATE, { ...wet, vocoder_unvoiced: 1 })
  const hiss = word.map((x) => dsp.sample(x, 0))
  function share(start: number) {
    const energy = (x: Float32Array) =>
      x.slice(start * SPEECH_RATE, (start + 0.06) * SPEECH_RATE).reduce((s, y) => s + y * y, 0)
    return energy(hiss) / energy(word)
  }
  expect(share(0.01)).toBeGreaterThan(share(0.3) * 2)
})

test('a saw carrier preserves the stronger midrange of ah compared with ee', () => {
  function vowelRatio(phone: 'AA' | 'IY') {
    const word = renderSung({ phonemes: [phone], stress: 1 }, 48, 0.5)
    const dsp = new Vocoder(SPEECH_RATE, wet)
    const hz = 440 * 2 ** ((48 - 69) / 12)
    const y = word.map((x, i) => dsp.sample(x, 0.25 * ((((i * hz) / SPEECH_RATE) % 1) - 0.5)))
    function energy(n: number) {
      let imaginary = 0,
        real = 0
      for (let i = 3000; i < 9000; i++) {
        const phase = (2 * Math.PI * n * hz * i) / SPEECH_RATE
        real += (y[i] ?? 0) * Math.cos(phase)
        imaginary += (y[i] ?? 0) * Math.sin(phase)
      }
      return real ** 2 + imaginary ** 2
    }
    return (energy(5) + energy(6) + energy(7)) / (energy(1) + energy(2))
  }
  expect(vowelRatio('AA')).toBeGreaterThan(4 * vowelRatio('IY'))
})
