import type { LyricToken } from './lyrics.js'

import { renderSung } from './singing.js'
import { planSpeech, renderSpeech } from './speech.js'

export type Job = { note: Parameters<typeof renderSung> } | { words: LyricToken[] }
export const render = (job: Job): Float32Array<ArrayBuffer> =>
  'words' in job ? renderSpeech(planSpeech(job.words)) : renderSung(...job.note)
