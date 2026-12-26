import { type Job, render } from './renderJob.js'

self.onmessage = ({ data }: MessageEvent<{ id: number; job: Job }>) => {
  const samples = render(data.job)
  self.postMessage({ id: data.id, samples }, { transfer: [samples.buffer] })
}
