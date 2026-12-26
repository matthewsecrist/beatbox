import { expect, test } from 'vitest'

import { convertLyrics } from './lyrics.js'
import { planSpeech, renderSpeech, type Segment, SPEECH_RATE } from './speech.js'

const plan = async (text: string, overrides?: Map<number, string>) =>
  planSpeech(await convertLyrics(text, overrides))
const seconds = (segments: Segment[]) => segments.reduce((sum, s) => sum + s.duration, 0)

// The level of the samples of one phoneme in the band around `hz`, by correlating them
// with sines spread over it.
function level(samples: Float32Array, segments: Segment[], phoneme: string, hz: number): number {
  const i = segments.findLastIndex((s) => s.phoneme === phoneme)
  const from = Math.round(seconds(segments.slice(0, i)) * SPEECH_RATE)
  const slice = samples.slice(from, from + Math.round((segments[i]?.duration ?? 0) * SPEECH_RATE))
  let power = 0
  for (let f = hz - 200; f <= hz + 200; f += 20) {
    let re = 0
    let im = 0
    slice.forEach((x, n) => {
      re += x * Math.cos((2 * Math.PI * f * n) / SPEECH_RATE)
      im += x * Math.sin((2 * Math.PI * f * n) / SPEECH_RATE)
    })
    power += re * re + im * im
  }
  return Math.sqrt(power) / slice.length
}

test('speaks every phoneme of a phrase in order, with its pauses', async () => {
  const segments = await plan('... Hello, robot. Beatbox!')
  const spoken = segments.map((s) => s.phoneme).filter((p, i, all) => p !== all[i - 1])
  expect(spoken.map((p) => p ?? '|').join(' ')).toBe('HH AH L OW | R OW B AA T | B IY T B AA K S')
  const pauses = segments.filter((s) => !s.phoneme)
  expect(pauses[1]?.duration).toBeGreaterThan((pauses[0]?.duration ?? 0) * 1.5)
  expect(pauses.every((s) => !s.voice && !s.breath && !s.noise[2] && !s.noise[5])).toBe(true)
})

test('stressed syllables are longer, louder and higher', async () => {
  const vowels = async (pronunciation: string) =>
    (await plan('zaza', new Map([[0, pronunciation]]))).filter((s) => s.phoneme === 'AA')
  const [stressed] = await vowels('Z AA1 Z AA0')
  const [unstressed] = await vowels('Z AA0 Z AA1')
  expect(stressed?.duration).toBeGreaterThan(unstressed?.duration ?? Infinity)
  expect(stressed?.voice).toBeGreaterThan(unstressed?.voice ?? Infinity)
  expect(stressed?.pitch).toBeGreaterThan(unstressed?.pitch ?? Infinity)
})

test('each kind of sound has its own colour', async () => {
  const see = await plan('see')
  const seeSound = renderSpeech(see)
  // S hisses high up; the vowel EE rings low and near 2.2 kHz.
  expect(level(seeSound, see, 'S', 5200)).toBeGreaterThan(level(seeSound, see, 'S', 1000) * 5)
  expect(level(seeSound, see, 'IY', 2200)).toBeGreaterThan(level(seeSound, see, 'IY', 1100) * 2)
  const spa = await plan('spa')
  const spaSound = renderSpeech(spa)
  expect(level(spaSound, spa, 'AA', 1100)).toBeGreaterThan(level(spaSound, spa, 'AA', 2200) * 2)
  // A stop shuts the mouth before its burst.
  const closure = spa.findIndex((s) => s.phoneme === 'P')
  const start = seconds(spa.slice(0, closure)) + 0.03
  const shut = spaSound.slice(start * SPEECH_RATE, (start + 0.03) * SPEECH_RATE)
  expect(Math.max(...shut.map(Math.abs))).toBeLessThan(0.01)
})

test('renders cleanly: finite, never too loud, silent at the end, the same every time', async () => {
  // Every phoneme, in words.
  const segments = await plan(
    'The boy sang, "Choose very thin yellow measure". Judge, how good is that huge bird near my paw?'
  )
  const samples = renderSpeech(segments)
  expect(samples.length / SPEECH_RATE).toBeCloseTo(seconds(segments), 0)
  expect(samples.every((x) => Math.abs(x) <= 0.7001)).toBe(true)
  expect(Math.max(...samples.slice(-50).map(Math.abs))).toBeLessThan(0.01)
  expect(renderSpeech(segments)).toEqual(samples)
})

test('nothing to say makes no sound', async () => {
  expect(renderSpeech(await plan(''))).toHaveLength(0)
  expect(renderSpeech(await plan('?!'))).toHaveLength(0)
})
