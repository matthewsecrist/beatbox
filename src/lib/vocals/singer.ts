import type { NoteBend } from '../types.js'
import type { SungSyllable } from './singing.js'

import { createRenderer } from './render.js'
import { SPEECH_RATE } from './speech.js'

const FADE = 0.02 // s: cutting a syllable short without a click
const MAX_CACHED = 120 * SPEECH_RATE // samples (about 10 MB)

export interface Singer<Key> {
  // Drops syllables scheduled after `now` that haven't started.
  cancelPending(now: number, match: (key: Key) => boolean): void
  close(): void
  prepare(
    ctx: BaseAudioContext,
    sung: SungSyllable,
    midi: number,
    duration: number,
    bend?: NoteBend
  ): Promise<unknown>
  sing(ctx: BaseAudioContext, output: AudioNode, key: Key, sung: SungSyllable, note: SungNote): void
  // Cuts matching syllables (all of them by default) short at `at`; one that has
  // ended by then finishes as it is.
  stop(at: number, match?: (key: Key) => boolean): void
}

// A note to sing: `at` in audio time, its length and bends in seconds.
interface SungNote {
  at: number
  bend?: NoteBend | undefined
  duration?: number | undefined
  midi: number
  velocity: number
}

interface SungVoice<Key> {
  at: number
  cut: number
  end: number
  gain: GainNode
  key: Key
  source: AudioBufferSourceNode
  started: boolean
}

// Preparation and playback share pending renders and a bounded buffer cache.
export function createSinger<Key>(): Singer<Key> {
  const voices = new Set<SungVoice<Key>>()
  const rendered = new Map<string, AudioBuffer>() // least recently used first
  let cached = 0

  const renderer = createRenderer()
  const pending = new Map<string, Promise<AudioBuffer | null>>()
  async function prepare(
    ctx: BaseAudioContext,
    { after, before, character, phonemes, stress }: SungSyllable,
    midi: number,
    duration: number,
    bend?: NoteBend
  ): Promise<AudioBuffer | null> {
    // A stable key across cycles, including floating point drift in bend timings.
    // Parsing also strips reactive proxies before structured cloning for the worker.
    const id = JSON.stringify(
      [
        { after, before, character, phonemes, stress },
        midi,
        Math.max(0.001, Math.round(duration * 1000) / 1000),
        ...(bend ? [bend] : [])
      ],
      (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value)
    )
    const hit = rendered.get(id)
    if (hit) {
      rendered.delete(id)
      rendered.set(id, hit)
      return hit
    }
    const existing = pending.get(id)
    if (existing) return existing
    const work: Promise<AudioBuffer | null> = renderer
      .run({ note: JSON.parse(id) as [SungSyllable, number, number, NoteBend?] })
      .then((samples) => {
        if (!samples || pending.get(id) !== work) return null
        const buffer = ctx.createBuffer(1, samples.length, SPEECH_RATE)
        buffer.copyToChannel(samples, 0)
        cached += buffer.length
        rendered.set(id, buffer)
        for (const [old, { length }] of rendered) {
          if (cached <= MAX_CACHED || old === id) break
          rendered.delete(old)
          cached -= length
        }
        return buffer
      })
      .finally(() => {
        if (pending.get(id) === work) pending.delete(id)
      })
    pending.set(id, work)
    return work
  }

  function drop(voice: SungVoice<Key>) {
    if (!voices.delete(voice)) return
    if (voice.started) voice.source.stop()
    voice.source.disconnect()
    voice.gain.disconnect()
  }

  return {
    cancelPending(now, match) {
      for (const voice of voices) if (voice.at > now && match(voice.key)) drop(voice)
    },
    close() {
      renderer.cancel()
      pending.clear()
      for (const voice of voices) drop(voice)
      rendered.clear()
      cached = 0
    },
    prepare,
    sing(ctx, output, key, sung, { at, bend, duration = 0.5, midi, velocity }) {
      // To the millisecond, so every time round the loop finds the same buffer.
      const seconds = Math.max(0.001, Math.round(duration * 1000) / 1000)
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      gain.gain.value = velocity
      source.connect(gain).connect(output)
      const voice = { at, cut: Infinity, end: at + seconds, gain, key, source, started: false }
      voices.add(voice)
      source.onended = () => drop(voice)
      void prepare(ctx, sung, midi, seconds, bend)
        .then((buffer) => {
          if (!voices.has(voice)) return
          // A late edit or seek must not shift the song's timeline.
          const offset = Math.max(0, ctx.currentTime - at)
          if (!buffer || offset >= buffer.duration || ctx.currentTime >= voice.cut)
            return drop(voice)
          source.buffer = buffer
          source.start(at, offset)
          voice.started = true
          if (Number.isFinite(voice.cut)) source.stop(voice.cut)
        })
        .catch(() => drop(voice))
    },
    stop(at, match = () => true) {
      for (const voice of voices) {
        if (!match(voice.key) || at >= voice.end - 0.002) continue
        const { gain, source } = voice
        gain.gain.cancelScheduledValues(at)
        gain.gain.setValueAtTime(gain.gain.value, at)
        gain.gain.linearRampToValueAtTime(0, at + FADE)
        voice.cut = at + FADE
        if (voice.started) source.stop(voice.cut)
        else if (at <= gain.context.currentTime) drop(voice)
      }
    }
  }
}
