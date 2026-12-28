import type { SungSyllable } from './lib/vocals/singing.js'

import { createSynth } from './lib/synth/engine.js'
import { FACTORY_PRESETS } from './lib/synth/factory_presets.js'
import { vocoderReady } from './lib/synth/vocoder.js'
import { tablesReady } from './lib/synth/wavetable.js'
import { TABLE_BYTES } from './lib/synth/wavetable_dsp.js'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const heap = () =>
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
  null

// A fixed legacy patch rendered independently of real-time scheduling jitter.
async function reference() {
  const ctx = new OfflineAudioContext(1, 48000, 48000)
  const patch = FACTORY_PRESETS.find((p) => p.name === 'Strings')
  if (!patch) throw new Error('Missing Strings preset')
  const synth = createSynth(patch.params, () => ctx)
  synth.noteOn(60, 0)
  synth.noteOff(60, 0.75)
  const start = performance.now()
  const audio = await ctx.startRendering()
  const offlineRenderMs = performance.now() - start
  synth.close()
  const stringsRms = Array.from({ length: 4 }, (_, i) => {
    const chunk = audio.getChannelData(0).subarray(i * 12000, (i + 1) * 12000)
    return Math.sqrt(chunk.reduce((sum, x) => sum + x * x, 0) / chunk.length)
  })
  return { offlineRenderMs, stringsRms }
}

const unwarped = 'Phase Current (warp off)'
async function run(name: string) {
  const ctx = new AudioContext()
  const meter = ctx.createAnalyser()
  meter.connect(ctx.destination)
  const samples = new Float32Array(meter.fftSize)
  function peak() {
    meter.getFloatTimeDomainData(samples)
    return samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
  }
  const patch = {
    ...FACTORY_PRESETS.find((p) => p.name === (name === unwarped ? 'Phase Current' : name))?.params,
    ...(name === unwarped ? { osc1_warp: 'off' as const, osc2_warp: 'off' as const } : {}),
    release: 0.75,
    volume: 0.04
  }
  const synth = createSynth(
    patch,
    () => ctx,
    () => meter
  )
  const stats = (ctx as AudioContext & { playbackStats?: { underrunEvents: number } }).playbackStats
  try {
    await ctx.resume()
    const startWorklets = performance.now()
    await synth.ready()
    const workletStartupMs = performance.now() - startWorklets
    if (!tablesReady(ctx)) throw new Error('Wavetable module failed to load')
    const roots = [36, 40, 43, 47, 48, 52, 55, 59]
    const syllable: SungSyllable = { phonemes: ['S', 'AE', 'T'], stress: 1 }
    const vocoding = !!patch.vocoder_mix
    if (vocoding) {
      if (!vocoderReady(ctx)) throw new Error('Vocoder module failed to load')
      for (const root of roots) await synth.prepareSung?.(syllable, root, 0.25)
    }
    synth.setTempo(120)
    const before = heap()
    let late = 0,
      maxAlive = 0,
      maxExtras = 0,
      maxHeld = 0,
      maxPeak = 0
    const costs: number[] = []
    const start = performance.now()
    for (let beat = 0; beat < 16; beat++) {
      const target = start + 500 * beat
      await sleep(Math.max(0, target - performance.now()))
      if (document.hidden || ctx.state !== 'running')
        throw new Error('Interrupted. Keep the page visible and retry.')
      const t = performance.now()
      if (t - target > 20) late++
      for (const [pad, root] of roots.entries()) {
        for (const midi of [root, root + 12])
          synth.noteOn(
            midi,
            ctx.currentTime,
            `pad${pad}:${midi}`,
            patch,
            1,
            undefined,
            0.25,
            vocoding && midi === root ? syllable : undefined,
            vocoding
          )
      }
      for (const midi of [60, 64, 67, 71]) synth.noteOn(midi)
      const counts = synth.voiceCounts()
      maxHeld = Math.max(maxHeld, counts.held)
      maxAlive = Math.max(maxAlive, counts.alive)
      maxExtras = Math.max(maxExtras, counts.extraOscillators)
      costs.push(performance.now() - t)
      await sleep(250)
      maxPeak = Math.max(maxPeak, peak())
      synth.allNotesOff()
    }
    const end = heap()
    const stopTime = ctx.currentTime
    const stopWall = performance.now()
    await sleep(1500)
    const after1500ms = synth.voiceCounts()
    while (ctx.currentTime - stopTime < 1.5 && performance.now() - stopWall < 6000) await sleep(100)
    if (document.hidden || ctx.state !== 'running') throw new Error('Interrupted during release')
    const remaining = synth.voiceCounts()
    const tail = peak()
    costs.sort((a, b) => a - b)
    return {
      after1500ms,
      browser: navigator.userAgent,
      cleanupPass:
        maxHeld === 16 &&
        maxAlive > 16 &&
        maxPeak > 0 &&
        tail === 0 &&
        remaining.alive === 0 &&
        remaining.extraOscillators === 0,
      cores: navigator.hardwareConcurrency,
      drainAudioSeconds: ctx.currentTime - stopTime,
      heapBytes: [before, end, heap()],
      late,
      maxAlive,
      maxExtras,
      maxHeld,
      maxPeak,
      medianScheduleMs: ((costs[7] ?? 0) + (costs[8] ?? 0)) / 2,
      name,
      rate: ctx.sampleRate,
      remaining,
      tail,
      underruns: stats?.underrunEvents ?? null,
      vocoding,
      wavetableBytes: TABLE_BYTES,
      workletStartupMs,
      worstScheduleMs: costs.at(-1)
    }
  } finally {
    synth.close()
    meter.disconnect()
    await ctx.close()
  }
}

const selector = document.querySelector<HTMLSelectElement>('#preset')
for (const { name } of FACTORY_PRESETS) selector?.add(new Option(name, name))
selector?.add(new Option(unwarped, unwarped))
const button = document.querySelector<HTMLButtonElement>('#run')
const report = document.querySelector('#report')
if (button && report && selector)
  button.onclick = () => {
    button.disabled = true
    report.textContent = 'Running…'
    void run(selector.value)
      .then(async (result) => {
        report.textContent = JSON.stringify({ ...result, ...(await reference()) }, null, 2)
      })
      .catch((err: unknown) => {
        report.textContent = String(err)
      })
      .finally(() => {
        button.disabled = false
      })
  }
