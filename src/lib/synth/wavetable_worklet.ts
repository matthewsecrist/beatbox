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
    // Output blocks start zeroed. Skip future blocks unless a scheduled
    // stop must still notify the owner (including cancellation before start).
    if (gate?.length === 1 && gate[0] === 1 && currentTime + out.length / sampleRate <= this.start)
      return true
    if (!frequency || !detune || !position || !warp || !amount || !gate) return true
    // Constant AudioParams have one value per block. Avoid out-of-bounds
    // typed array reads and per-sample time conversions on the steady path.
    const f = frequency.length === 1 ? 0 : 1
    const d = detune.length === 1 ? 0 : 1
    const pos = position.length === 1 ? 0 : 1
    const w = warp.length === 1 ? 0 : 1
    const a = amount.length === 1 ? 0 : 1
    let first = 0
    while (first < out.length && currentTime + first / sampleRate < this.start) first++
    const stop = gate[0] === 0 ? 0 : gate.length === 1 ? -1 : gate.indexOf(0)
    const end = stop < 0 ? out.length : stop
    if (w === 0 && (!warp[0] || (a === 0 && !amount[0]))) {
      for (let i = first; i < end; i++)
        out[i] = this.osc.sample(
          frequency[i * f] ?? 440,
          detune[i * d] ?? 0,
          position[i * pos] ?? 0
        )
    } else {
      for (let i = first; i < end; i++)
        out[i] = this.osc.sample(
          frequency[i * f] ?? 440,
          detune[i * d] ?? 0,
          position[i * pos] ?? 0,
          (warp[i * w] ?? 0) * (amount[i * a] ?? 0)
        )
    }
    if (stop >= 0) {
      this.port.postMessage('ended')
      return false
    }
    return true
  }
}
registerProcessor('beatbox-wavetable', TableProcessor)
