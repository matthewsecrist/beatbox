import type { VoiceSettings } from './characters.js'

import { convertLyrics } from './lyrics.js'
import { createRenderer } from './render.js'
import { SPEECH_RATE } from './speech.js'

const LEAD = 0.02 // s: scheduled just ahead, so the start is never cut off
const FADE = 0.008 // s: stopping mid-word without a click

export interface Speaker {
  // Speaks `text` at `level`, cutting off whatever it was saying. Call it straight
  // from a click or key press: browsers only let audio start from one. Resolves once
  // the speech is scheduled, to false when there was nothing to say; `onstate` follows
  // the voice itself.
  speak(
    text: string,
    level?: number,
    pronunciation?: string,
    character?: VoiceSettings,
    demo?: boolean
  ): Promise<boolean>
  stop(): void
}

// Speaks typed words in the browser: text to phonemes to samples, played by one
// source on the audio clock. Nothing is recorded, fetched as audio or sent anywhere.
export function createSpeaker(
  getContext: () => BaseAudioContext,
  getOutput: () => AudioNode,
  onstate: (speaking: boolean) => void
): Speaker {
  let playing: null | { gain: GainNode; source: AudioBufferSourceNode } = null
  // Only the latest request may play: loading the dictionary takes a moment, and
  // Stop or another Speak can come first.
  const renderer = createRenderer()
  let latest = 0

  function silence() {
    if (!playing) return
    const { gain, source } = playing
    playing = null
    const t = gain.context.currentTime
    gain.gain.setValueAtTime(gain.gain.value, t)
    gain.gain.linearRampToValueAtTime(0, t + FADE)
    source.stop(t + FADE)
  }

  function stop() {
    latest++
    renderer.cancel()
    silence()
    onstate(false)
  }

  return {
    async speak(text, level = 1, pronunciation, character, demo = false) {
      stop()
      const request = latest
      const ctx = getContext()
      onstate(true)
      try {
        const words = await convertLyrics(
          text,
          pronunciation ? new Map([[0, pronunciation]]) : undefined
        )
        if (request !== latest) return true
        const samples = await renderer.run({ character, demo, words })
        if (request !== latest) return true
        if (!samples) throw new Error('Speech rendering failed')
        renderer.cancel()
        if (!samples.length) {
          onstate(false)
          return false
        }
        const buffer = ctx.createBuffer(1, samples.length, SPEECH_RATE)
        buffer.copyToChannel(samples, 0)
        const source = ctx.createBufferSource()
        source.buffer = buffer
        const gain = ctx.createGain()
        gain.gain.value = level
        source.connect(gain).connect(getOutput())
        source.onended = () => {
          source.disconnect()
          gain.disconnect()
          if (playing?.source !== source) return
          playing = null
          onstate(false)
        }
        source.start(ctx.currentTime + LEAD)
        playing = { gain, source }
        return true
      } catch (error) {
        if (request !== latest) return true
        onstate(false)
        throw error
      }
    },
    stop
  }
}
