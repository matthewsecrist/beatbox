import { Vocoder, type VocoderSettings } from './vocoder_dsp.js'

declare const sampleRate: number
declare const registerProcessor: (name: string, processor: typeof Processor) => void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

class Processor extends AudioWorkletProcessor {
  private closed = false
  private readonly dsp: Vocoder
  constructor({ processorOptions }: { processorOptions: VocoderSettings }) {
    super()
    this.dsp = new Vocoder(sampleRate, processorOptions)
    this.port.onmessage = ({ data }: MessageEvent<null | VocoderSettings>) => {
      if (data) this.dsp.set(data)
      else this.closed = true
    }
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.closed) return false
    const carrier = inputs[1]?.[0],
      out = outputs[0]?.[0],
      speech = inputs[0]?.[0]
    if (out)
      for (let i = 0; i < out.length; i++)
        out[i] = this.dsp.sample(speech?.[i] ?? 0, carrier?.[i] ?? 0)
    return true
  }
}
registerProcessor('beatbox-vocoder', Processor)
