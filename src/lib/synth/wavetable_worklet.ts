import { type Bank, BANKS, TableOscillator, tables } from './wavetable_dsp.js'

declare const currentTime: number
declare const sampleRate: number
declare const registerProcessor: (name: string, processor: typeof TableProcessor) => void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

// No first-note table generation on the rendering thread.
for (const bank of Object.keys(BANKS) as Bank[]) tables(bank)

class TableProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { defaultValue: 0, maxValue: 1, minValue: -1, name: 'warp' },
      { defaultValue: 0, maxValue: 1, minValue: 0, name: 'amount' },
      { defaultValue: 440, maxValue: 96000, minValue: 0, name: 'frequency' },
      { defaultValue: 1, maxValue: 1, minValue: 0, name: 'gate' },
      { defaultValue: 0, maxValue: 19200, minValue: -19200, name: 'detune' },
      { defaultValue: 0, maxValue: 1, minValue: 0, name: 'position' }
    ]
  }
  private readonly osc: TableOscillator
  private readonly start: number
  constructor({ processorOptions }: { processorOptions: { bank: Bank; start: number } }) {
    super()
    this.osc = new TableOscillator(processorOptions.bank, sampleRate)
    this.start = processorOptions.start
  }
  process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    params: Record<string, Float32Array>
  ): boolean {
    const out = outputs[0]?.[0]
    if (!out) return true
    const { amount, detune, frequency, gate, position, warp } = params
    // Web Audio supplies one value for a constant parameter over the block.
    if (
      currentTime >= this.start &&
      gate?.length === 1 &&
      gate[0] === 1 &&
      frequency?.length === 1 &&
      detune?.length === 1 &&
      position &&
      warp?.length === 1 &&
      amount
    ) {
      const hz = frequency[0] ?? 440
      const cents = detune[0] ?? 0
      const fixed = position[0] ?? 0
      const depth = amount[0] ?? 0,
        mode = warp[0] ?? 0
      for (let i = 0; i < out.length; i++)
        out[i] = this.osc.sample(hz, cents, position[i] ?? fixed, mode * (amount[i] ?? depth))
      return true
    }
    for (let i = 0; i < out.length; i++) {
      const t = currentTime + i / sampleRate
      if ((gate?.[i] ?? gate?.[0]) === 0) {
        out.fill(0, i)
        this.port.postMessage('ended')
        return false
      }
      out[i] =
        t < this.start
          ? 0
          : this.osc.sample(
              frequency?.[i] ?? frequency?.[0] ?? 440,
              detune?.[i] ?? detune?.[0] ?? 0,
              position?.[i] ?? position?.[0] ?? 0,
              (warp?.[i] ?? warp?.[0] ?? 0) * (amount?.[i] ?? amount?.[0] ?? 0)
            )
    }
    return true
  }
}
registerProcessor('beatbox-wavetable', TableProcessor)
