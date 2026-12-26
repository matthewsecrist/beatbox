import { type Job, render } from './renderJob.js'
type Samples = Float32Array<ArrayBuffer>

// Each owner can discard all its work, including a render already in progress.
export function createRenderer(): { cancel(): void; run(job: Job): Promise<null | Samples> } {
  let worker: undefined | Worker
  let next = 0
  const waiting = new Map<number, (samples: null | Samples) => void>()
  function cancel() {
    worker?.terminate()
    worker = undefined
    for (const finish of waiting.values()) finish(null)
    waiting.clear()
  }
  function run(job: Job): Promise<null | Samples> {
    if (typeof Worker === 'undefined') return Promise.resolve(render(job))
    if (!worker) {
      try {
        worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
      } catch {
        return Promise.resolve(render(job))
      }
      const current = worker
      worker.onmessage = ({ data }: MessageEvent<{ id: number; samples: Samples }>) => {
        waiting.get(data.id)?.(data.samples)
        waiting.delete(data.id)
      }
      worker.onerror = () => {
        if (current === worker) cancel()
      }
    }
    const id = next++
    worker.postMessage({ id, job })
    return new Promise((resolve) => waiting.set(id, resolve))
  }
  return { cancel, run }
}
