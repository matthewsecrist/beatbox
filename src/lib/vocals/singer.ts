import type { NoteBend } from '../types.js'

import { renderSung, type SungSyllable } from './singing.js'
import { SPEECH_RATE } from './speech.js'

const FADE = 0.02 // s: cutting a syllable short without a click
const MAX_CACHED = 120 * SPEECH_RATE // samples (about 10 MB)

export interface Singer<Key> {
  // Drops syllables scheduled after `now` that haven't started.
  cancelPending(now: number, match: (key: Key) => boolean): void
  close(): void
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
  end: number
  gain: GainNode
  key: Key
  source: AudioBufferSourceNode
}

// Plays sung syllables, each rendered when it's first due (well inside the looper's
// lookahead) and kept, so a loop renders its words only once.
export function createSinger<Key>(): Singer<Key> {
  const voices = new Set<SungVoice<Key>>()
  const rendered = new Map<string, AudioBuffer>() // least recently used first
  let cached = 0

  function render(
    ctx: BaseAudioContext,
    sung: SungSyllable,
    midi: number,
    duration: number,
    bend?: NoteBend
  ): AudioBuffer {
    const id = JSON.stringify([sung, midi, duration, bend])
    let buffer = rendered.get(id)
    if (buffer) rendered.delete(id)
    else {
      const samples = renderSung(sung, midi, duration, bend)
      buffer = ctx.createBuffer(1, samples.length, SPEECH_RATE)
      buffer.copyToChannel(samples, 0)
      cached += buffer.length
    }
    rendered.set(id, buffer)
    for (const [old, { length }] of rendered) {
      if (cached <= MAX_CACHED || old === id) break
      rendered.delete(old)
      cached -= length
    }
    return buffer
  }

  function drop(voice: SungVoice<Key>) {
    if (!voices.delete(voice)) return
    voice.source.stop()
    voice.source.disconnect()
    voice.gain.disconnect()
  }

  return {
    cancelPending(now, match) {
      for (const voice of voices) if (voice.at > now && match(voice.key)) drop(voice)
    },
    close() {
      for (const voice of voices) drop(voice)
      rendered.clear()
      cached = 0
    },
    sing(ctx, output, key, sung, { at, bend, duration = 0.5, midi, velocity }) {
      // To the millisecond, so every time round the loop finds the same buffer.
      const seconds = Math.max(0.001, Math.round(duration * 1000) / 1000)
      const { after, before, phonemes, stress } = sung
      const source = ctx.createBufferSource()
      source.buffer = render(
        ctx,
        { phonemes, stress, ...(after && { after }), ...(before && { before }) },
        midi,
        seconds,
        bend
      )
      const gain = ctx.createGain()
      gain.gain.value = velocity
      source.connect(gain).connect(output)
      const voice = { at, end: at + seconds, gain, key, source }
      voices.add(voice)
      source.onended = () => drop(voice)
      source.start(at)
    },
    stop(at, match = () => true) {
      for (const voice of voices) {
        if (!match(voice.key) || at >= voice.end - 0.002) continue
        const { gain, source } = voice
        gain.gain.cancelScheduledValues(at)
        gain.gain.setValueAtTime(gain.gain.value, at)
        gain.gain.linearRampToValueAtTime(0, at + FADE)
        source.stop(at + FADE)
      }
    }
  }
}
