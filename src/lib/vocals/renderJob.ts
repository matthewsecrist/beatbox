import type { VoiceSettings } from './characters.js'
import type { LyricToken } from './lyrics.js'

import { renderSung } from './singing.js'
import { planSpeech, renderSpeech, SPEECH_RATE } from './speech.js'

export type Job =
  | { character?: undefined | VoiceSettings; demo?: boolean; words: LyricToken[] }
  | { note: Parameters<typeof renderSung> }
export function render(job: Job): Float32Array<ArrayBuffer> {
  if ('note' in job) return renderSung(...job.note)
  if (!job.demo || !job.character) return renderSpeech(planSpeech(job.words), job.character)
  // Same four notes for each audition. The preview is never written to a pad.
  const character = job.character
  const melody = [50, 57, 53, 55]
  const stride = Math.round(0.36 * SPEECH_RATE)
  const out = new Float32Array(4 * stride + SPEECH_RATE)
  const parts = job.words.flatMap((token) => (token.kind === 'word' ? token.syllables : []))
  parts.slice(0, 4).forEach((s, i) => {
    const audio = renderSung({ ...s, character }, melody[i] ?? 50, i === 3 ? 0.75 : 0.3)
    out.set(audio, i * stride)
  })
  return out
}
