import type { Bank } from './wavetable_dsp.js'

import url from './wavetable_worklet.ts?worker&url'

const preparations = new WeakMap<BaseAudioContext, Promise<void>>()
const ready = new WeakSet<BaseAudioContext>()
export interface TableSource extends AudioWorkletNode {
  amount: AudioParam
  detune: AudioParam
  frequency: AudioParam
  onended: (() => void) | null
  position: AudioParam
  stop(at: number): void
  warp: AudioParam
}

export function createTable(ctx: BaseAudioContext, bank: Bank, start: number): null | TableSource {
  if (!ready.has(ctx)) return null
  const node = new AudioWorkletNode(ctx, 'beatbox-wavetable', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    processorOptions: { bank, start }
  })
  function param(name: string) {
    const value = node.parameters.get(name)
    if (!value) throw new Error('Missing wavetable parameter ' + name)
    return value
  }
  const source: TableSource = Object.assign(node, {
    amount: param('amount'),
    detune: param('detune'),
    frequency: param('frequency'),
    onended: null,
    position: param('position'),
    stop(at: number) {
      param('gate').setValueAtTime(0, at)
    },
    warp: param('warp')
  })
  const finish = () => {
    node.onprocessorerror = null
    node.port.onmessage = null
    node.port.close()
    node.disconnect()
    source.onended?.()
  }
  node.onprocessorerror = finish
  node.port.onmessage = finish
  return source
}

export function prepareTables(ctx: BaseAudioContext): Promise<void> {
  const existing = preparations.get(ctx)
  if (existing) return existing
  const pending = ctx.audioWorklet.addModule(url).then(
    () => {
      ready.add(ctx)
    },
    (error: unknown) => {
      preparations.delete(ctx)
      throw error
    }
  )
  preparations.set(ctx, pending)
  return pending
}
export function tablesReady(ctx: BaseAudioContext): boolean {
  return ready.has(ctx)
}
