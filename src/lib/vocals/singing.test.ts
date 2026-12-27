import { expect, test, vi } from 'vitest'

import type { Loop } from '../types.js'

import { presetSchema, songSchema } from '../server/validation.js'
import { SongStore } from '../song.svelte.js'
import { createSynth, DEFAULT_PARAMS } from '../synth/engine.js'
import { createPlayer, type Player } from '../synth/looper.js'
import { loopFromNotes, newNoteId, type Note, notesFromLoop } from '../synth/notes.js'
import { createTransport } from '../transport.js'
import { alignLyrics, lyricSyllables, singNotes } from './alignment.js'
import { CHARACTERS, DEFAULT_VOICE, MAX_SINGERS, ratios, voiceOf } from './characters.js'
import { convertLyrics, type Phoneme, type Syllable } from './lyrics.js'
import { planSinging, renderSung, sungPitch } from './singing.js'
import { isVowel, type Segment, SPEECH_RATE } from './speech.js'

const syllable = (...phonemes: Phoneme[]): Syllable => ({ phonemes, stress: 1 })
const seconds = (segments: Segment[]) => segments.reduce((sum, s) => sum + s.duration, 0)
const vowels = (segments: Segment[]) =>
  segments.filter((s) => s.phoneme !== null && isVowel(s.phoneme))
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

// The pitch of `samples` around `at` seconds, by autocorrelation near `expected` Hz.
function pitchAt(samples: Float32Array, at: number, expected: number): number {
  const start = Math.round(at * SPEECH_RATE)
  let best = { lag: 1, score: -Infinity }
  for (
    let lag = Math.floor(SPEECH_RATE / expected / 1.3);
    lag <= (SPEECH_RATE / expected) * 1.3;
    lag++
  ) {
    let score = 0
    for (let i = start; i < start + 1200; i++) score += (samples[i] ?? 0) * (samples[i + lag] ?? 0)
    if (score > best.score) best = { lag, score }
  }
  return SPEECH_RATE / best.lag
}

test('a long note stretches the vowel, not the consonants', () => {
  const short = planSinging(syllable('B', 'AA', 'T'), 0.6)
  const long = planSinging(syllable('B', 'AA', 'T'), 4)
  expect(seconds(short)).toBeCloseTo(0.6)
  expect(seconds(long)).toBeCloseTo(4)
  expect(seconds(long) - seconds(vowels(long))).toBeCloseTo(seconds(short) - seconds(vowels(short)))
})

test('a short note squeezes its consonants and keeps most of itself for the vowel', () => {
  const plan = planSinging(syllable('S', 'T', 'R', 'EH', 'NG', 'TH'), 0.1)
  expect(seconds(plan)).toBeCloseTo(0.1)
  expect(seconds(vowels(plan))).toBeCloseTo(0.06)
  expect(plan.every((s) => s.duration > 0)).toBe(true)
})

test('a diphthong holds its first sound and glides at the end; “shh” holds its hiss', () => {
  const [hold, glide] = vowels(planSinging(syllable('L', 'OW'), 2))
  expect(glide?.duration).toBeCloseTo(0.14)
  expect(hold?.duration).toBeGreaterThan(1.7)
  expect(seconds(planSinging({ phonemes: ['SH'], stress: 0 }, 2))).toBeCloseTo(2)
})

test('bends move the pitch as they do on the synth', () => {
  const pitch = sungPitch(60, 2, {
    in: { duration: 0.5, semitones: -12 },
    out: { duration: 0.5, semitones: 7 }
  })
  expect(pitch(0)).toBeCloseTo(hz(48))
  expect(pitch(0.25)).toBeCloseTo(hz(54))
  expect(pitch(1)).toBeCloseTo(hz(60))
  expect(pitch(2)).toBeCloseTo(hz(67))
})

test.each([36, 48, 60, 72])('a sung vowel is on pitch at MIDI %i, and as loud', (midi) => {
  const samples = renderSung(syllable('L', 'AA'), midi, 1)
  expect(Math.abs(12 * Math.log2(pitchAt(samples, 0.5, hz(midi)) / hz(midi)))).toBeLessThan(0.35)
  const middle = samples.subarray(SPEECH_RATE * 0.4, SPEECH_RATE * 0.8)
  expect(Math.sqrt(middle.reduce((sum, x) => sum + x * x, 0) / middle.length)).toBeCloseTo(0.2, 1)
  expect(samples.every((x) => Math.abs(x) <= 1)).toBe(true)
  expect(samples.at(-1)).toBeCloseTo(0)
})

// An AudioContext stand-in with a hand-driven clock that keeps what buffers play.
function setup() {
  const played: { samples: Float32Array; start: number; stop: number }[] = []
  const param = () => ({
    cancelScheduledValues: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    value: 0
  })
  const node = () => ({ connect: (next: unknown) => next, disconnect: vi.fn(), gain: param() })
  const ctx = {
    createBuffer: (_channels: number, length: number) => {
      const buffer = {
        copyToChannel: (samples: Float32Array<ArrayBuffer>) => {
          buffer.samples = samples
        },
        length,
        samples: new Float32Array(0)
      }
      return buffer
    },
    createBufferSource: () => {
      const voice = { samples: new Float32Array(0), start: -1, stop: Infinity }
      played.push(voice)
      return {
        ...node(),
        set buffer(buffer: { samples: Float32Array<ArrayBuffer> }) {
          voice.samples = buffer.samples
        },
        start: (t: number) => (voice.start = t),
        stop: (t = ctx.currentTime) => (voice.stop = t)
      }
    },
    createGain: node,
    createWaveShaper: node,
    currentTime: 0,
    destination: {}
  }
  const getContext = () => ctx as unknown as BaseAudioContext
  const transport = createTransport(getContext)
  transport.setBpm(120) // 0.5 s a beat
  const synth = createSynth({}, getContext)
  return {
    advance: async (to: number, player: Player) => {
      // Let preparation settle before advancing audio time, then give queued
      // buffer starts a microtask between scheduler ticks.
      await new Promise((resolve) => setTimeout(resolve, 0))
      for (; ctx.currentTime < to; ctx.currentTime += 0.025) {
        player.tick()
        await Promise.resolve()
      }
    },
    ctx,
    played,
    synth,
    transport
  }
}

const MELODY = [48, 52, 55, 60]

// “Hello robot” as the piano roll puts it on a bar of four notes, the third after a rest.
async function helloRobot(): Promise<Loop> {
  const text = 'Hello robot'
  const syllables = lyricSyllables(await convertLyrics(text))
  const notes = MELODY.map((midi, i): Note => ({
    id: newNoteId(),
    length: i === 1 ? 0.5 : 1,
    midi,
    start: i,
    velocity: 1
  }))
  const alignment = alignLyrics(syllables, notes)
  expect(alignment.problem).toBeNull()
  return loopFromNotes(
    { bpm: 120, events: [], length: 2, lyrics: { syllables, text }, params: {}, slot: 0 },
    { beats: 4, notes: singNotes(notes, alignment) },
    120
  )
}

test('“Hello robot” is sung on four notes, survives saving, and follows edited notes', async () => {
  const store = new SongStore()
  store.setLoop(await helloRobot())
  const saved = songSchema.parse({ ...store.toSongDoc(), name: 'Robot' })
  const reopened = new SongStore(saved)
  const loop = reopened.loops[0]
  if (!loop) throw new Error('Missing loop')
  expect(loop).toStrictEqual(store.loops[0])

  const { advance, played, synth, transport } = setup()
  const player = createPlayer(synth, 'pad0:', loop, transport)
  player.start()
  await advance(1.99, player)
  const [first] = played
  expect(played.slice(0, 4).map((v) => +(v.start - (first?.start ?? 0)).toFixed(3))).toStrictEqual([
    0, 0.5, 1, 1.5
  ])
  MELODY.forEach((midi, i) => {
    const heard = pitchAt(played[i]?.samples ?? new Float32Array(0), i === 1 ? 0.12 : 0.2, hz(midi))
    expect(Math.abs(12 * Math.log2(heard / hz(midi)))).toBeLessThan(0.6)
  })
  player.stop()

  // Raise the last note and make it half as long: the words are the ones already there.
  const view = notesFromLoop(loop, 120)
  view.notes = view.notes.map((n) => (n.start === 3 ? { ...n, length: 0.5, midi: 65 } : n))
  reopened.setLoop(loopFromNotes(loop, view, 120))
  const edited = reopened.loops[0]
  if (!edited) throw new Error('Missing loop')
  expect(edited.lyrics).toStrictEqual(loop.lyrics)
  const again = setup()
  const second = createPlayer(again.synth, 'pad0:', edited, again.transport)
  second.start()
  await again.advance(1.99, second)
  const changed = again.played[3]?.samples ?? new Float32Array(0)
  expect(changed.length).toBeLessThan((played[3]?.samples.length ?? 0) * 0.6)
  expect(Math.abs(12 * Math.log2(pitchAt(changed, 0.1, hz(65)) / hz(65)))).toBeLessThan(0.6)
  expect(again.played[2]?.samples).toStrictEqual(played[2]?.samples)

  reopened.undo()
  expect(reopened.loops[0]).toStrictEqual(loop)
})

test('the words come round with the loop, reusing what was rendered', async () => {
  const { advance, played, synth, transport } = setup()
  const player = createPlayer(synth, 'pad0:', await helloRobot(), transport)
  player.start()
  await advance(3.9, player)
  expect(played).toHaveLength(8)
  expect((played[4]?.start ?? 0) - (played[0]?.start ?? 0)).toBeCloseTo(2)
  expect(played[5]?.samples).toBe(played[1]?.samples)
})

test('starting partway sings from there, and stopping silences what is sounding and due', async () => {
  const { advance, ctx, played, synth, transport } = setup()
  const loop = await helloRobot()
  const player = createPlayer(synth, 'pad0:', loop, transport)
  player.start('now', 2)
  await advance(0.45, player)
  const ro = renderSung(
    { ...syllable('R', 'OW'), after: { phonemes: ['B', 'AA', 'T'], stress: 2 } },
    55,
    0.5
  )
  expect(played[0]?.samples).toStrictEqual(ro)
  expect(played).toHaveLength(2) // “bot” is scheduled, not yet started
  expect(played[1]?.start).toBeGreaterThan(ctx.currentTime)
  player.stop()
  expect(played[1]?.stop).toBeLessThan(played[1]?.start ?? 0)

  player.start('now', 2)
  await advance(ctx.currentTime + 0.2, player) // stopped in the middle of “ro”
  player.stop()
  expect(played).toHaveLength(3)
  expect(played[2]?.stop).toBeCloseTo(ctx.currentTime, 1)
})

test('syllables run together without a rest, end at the next one, and keep apart across one', async () => {
  const loop = await helloRobot()
  // Hold the first note over the rest of the bar: one voice, so it still gives way.
  const view = notesFromLoop(loop, 120)
  view.notes = view.notes.map((n) => (n.start === 0 ? { ...n, length: 4 } : n))
  const calls: unknown[][] = []
  const { advance, transport } = setup()
  const player = createPlayer(
    {
      cancelPending: vi.fn(),
      noteOff: vi.fn(),
      noteOn: (...args) => calls.push(args),
      setOwnParams: vi.fn()
    },
    'pad0:',
    loopFromNotes(loop, view, 120),
    transport
  )
  transport.setBpm(60) // slower than it was made: the notes, and so the words, last longer
  player.start()
  await advance(3.9, player)
  const sung = calls.slice(0, 4).map((args) => args.slice(6))
  expect(sung).toMatchObject([
    [expect.closeTo(1), { after: { phonemes: ['L', 'OW'] }, phonemes: ['HH', 'AH'] }],
    [expect.closeTo(0.5), { before: { phonemes: ['HH', 'AH'] } }],
    [expect.closeTo(1), { after: { phonemes: ['B', 'AA', 'T'] } }],
    [expect.closeTo(1), { before: { phonemes: ['R', 'OW'] } }]
  ])
  expect(sung[1]?.[1]).not.toHaveProperty('after')
  expect(sung[2]?.[1]).not.toHaveProperty('before')
})

test('saving refuses words that are malformed, too long or refer to a missing syllable', async () => {
  const loop = await helloRobot()
  const parse = (patch: object) =>
    songSchema.safeParse({ loops: [{ ...loop, ...patch }], name: 'Robot' }).success
  const swap = (index: number, syllable: unknown) => ({
    events: loop.events.map((e, i) => (i === index ? { ...e, syllable } : e))
  })
  const { syllables, text } = loop.lyrics ?? { syllables: [], text: '' }
  expect(parse({})).toBe(true)
  expect(parse(swap(0, 4))).toBe(false)
  expect(parse(swap(0, 1))).toBe(false) // sung twice
  expect(parse(swap(1, 0))).toBe(false) // on a note-off
  expect(parse({ lyrics: { syllables, text: 'x'.repeat(501) } })).toBe(false)
  expect(parse({ lyrics: { syllables: [{ phonemes: ['QQ'], stress: 1, text: 'a' }], text } })).toBe(
    false
  )
  // Without its words a loop can't sing, but one without either is as it always was.
  const silent = { ...loop }
  delete silent.lyrics
  expect(songSchema.safeParse({ loops: [silent], name: 'Robot' }).success).toBe(false)
  const plain = { ...silent, events: loop.events.map(({ midi, on, t }) => ({ midi, on, t })) }
  expect(songSchema.parse({ loops: [plain], name: 'Robot' }).loops).toStrictEqual([plain])
})

test('voice characters keep the clock, normalize their output and preserve the original solo sound', () => {
  const word = syllable('S', 'IH', 'NG')
  const plain = renderSung(word, 52, 0.4)
  expect(renderSung({ ...word, character: voiceOf({}) }, 52, 0.4)).toEqual(plain)
  const fingerprints = new Set<number>()
  for (const character of Object.values(CHARACTERS)) {
    const data = renderSung({ ...word, character }, 52, 0.4)
    expect(data).toHaveLength(plain.length)
    expect(data.every((x) => Number.isFinite(x) && Math.abs(x) <= 0.951)).toBe(true)
    fingerprints.add(data.reduce((n, x) => n + Math.abs(x), 0))
  }
  expect(fingerprints.size).toBe(5)
  const choir = { ...DEFAULT_VOICE, voice_harmony: 7, voice_size: 6 }
  expect(ratios(choir)[1]).toBeCloseTo(2 ** (7 / 12))
  const solo = renderSung(word, 52, 0.4)
  const group = renderSung({ ...word, character: choir }, 52, 0.4)
  const onset = (x: Float32Array) => x.findIndex((v) => Math.abs(v) > 1e-6)
  expect(onset(group)).toBe(onset(solo))
  expect(seconds(planSinging(word, 0.1, 2))).toBeCloseTo(0.1)
})
test('eight six-singer pads use eight sources and no live oscillator voices', async () => {
  const { played, synth, transport } = setup()
  const loop = await helloRobot()
  const players = Array.from({ length: 8 }, (_, slot) =>
    createPlayer(
      synth,
      'pad' + slot + ':',
      { ...loop, params: { voice_harmony: 7, voice_size: MAX_SINGERS } },
      transport
    )
  )
  players.forEach((player) => player.start(0))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(played).toHaveLength(8)
  expect(played.every((p) => p.samples.length > 0 && p.samples === played[0]?.samples)).toBe(true)
  expect(synth.voiceCounts()).toEqual({ alive: 0, extraOscillators: 0, held: 0 })
  players.forEach((player) => player.stop())
  synth.close()
})
test('a shared pad keeps its singer after preset load, undo and redo, with words only on the pad', async () => {
  const loop = await helloRobot()
  const store = new SongStore()
  store.setLoop(loop)
  const params = {
    ...DEFAULT_PARAMS,
    vocoder_attack: 9,
    vocoder_mix: 0.8,
    vocoder_release: 84,
    vocoder_unvoiced: 0.6,
    voice_breath: 0.35,
    voice_harmony: -12,
    voice_size: 4
  }
  const preset = presetSchema.parse({ name: 'Low', params: { ...params, lyrics: loop.lyrics } })
  expect(preset.params).not.toHaveProperty('lyrics')
  store.setParams({ ...DEFAULT_PARAMS, ...preset.params }, 0)
  store.undo()
  expect(store.loops[0]?.params).toEqual(loop.params)
  store.redo()
  const shared = new SongStore(songSchema.parse({ ...store.toSongDoc(), name: 'Choir' }))
  expect(shared.loops[0]?.params).toMatchObject(voiceOf(params))
  expect(shared.loops[0]?.params).toMatchObject({
    vocoder_attack: 9,
    vocoder_mix: 0.8,
    vocoder_release: 84,
    vocoder_unvoiced: 0.6
  })
  expect(DEFAULT_PARAMS.vocoder_mix).toBe(0)
  expect(shared.loops[0]?.lyrics).toEqual(loop.lyrics)
  for (const bad of [
    { vocoder_mix: 1.1 },
    { vocoder_attack: 0 },
    { vocoder_release: 501 },
    { vocoder_unvoiced: -1 },
    { voice_harmony: 1 },
    { voice_size: 7 },
    { voice_size: 1.5 },
    { voice_transition: -1 },
    { voice_breath: 2 }
  ]) {
    expect(presetSchema.safeParse({ name: 'Bad', params: bad }).success).toBe(false)
  }
})
