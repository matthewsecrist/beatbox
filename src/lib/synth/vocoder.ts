import type { VocoderSettings } from './vocoder_dsp.js'

import url from './vocoder_worklet.ts?worker&url'

const modules = new WeakMap<BaseAudioContext, Promise<void>>()
const ready = new WeakSet<BaseAudioContext>()
// One mono analysis path per active sound, shared by the whole chord.
// The two inputs are upstream of all effects, including feedback delays.
export function createVocoder(
  ctx: BaseAudioContext,
  output: AudioNode,
  p: VocoderSettings
): { carrier: GainNode; close(): void; set(p: VocoderSettings): void; speech: AudioWorkletNode } {
  const node = new AudioWorkletNode(ctx, 'beatbox-vocoder', {
    channelCount: 1,
    channelCountMode: 'explicit',
    numberOfInputs: 2,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    processorOptions: settings(p)
  })
  const carrier = ctx.createGain()
  carrier.connect(node, 0, 1)
  node.connect(output)
  return {
    carrier,
    close() {
      carrier.disconnect()
      node.disconnect()
      node.port.postMessage(null)
      node.port.close()
    },
    set(next: VocoderSettings) {
      node.port.postMessage(settings(next))
    },
    speech: node
  }
}
export function prepareVocoder(ctx: BaseAudioContext): Promise<void> {
  const cached = modules.get(ctx)
  if (cached) return cached
  const job = ctx.audioWorklet.addModule(url).then(
    () => {
      ready.add(ctx)
    },
    () => {
      modules.delete(ctx)
    }
  )
  modules.set(ctx, job)
  return job
}

export function vocoderReady(ctx: BaseAudioContext): boolean {
  return ready.has(ctx)
}

function settings({
  vocoder_attack,
  vocoder_mix,
  vocoder_release,
  vocoder_unvoiced
}: VocoderSettings) {
  return { vocoder_attack, vocoder_mix, vocoder_release, vocoder_unvoiced }
}
