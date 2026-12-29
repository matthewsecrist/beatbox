import { Bow, type BowSettings } from './bow.js'
import { PluckedString } from './pluck_dsp.js'

// AudioWorklet globals are not included in TypeScript's DOM library.
declare const sampleRate: number
declare const currentTime: number
declare const registerProcessor: (name: string, processor: typeof StringProcessor) => void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

class StringProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { defaultValue: 1, maxValue: 1, minValue: 0, name: 'gate' },
      {
        automationRate: 'a-rate',
        defaultValue: 440,
        maxValue: 24000,
        minValue: 8,
        name: 'frequency'
      },
      {
        automationRate: 'a-rate',
        defaultValue: 0,
        maxValue: 9600,
        minValue: -9600,
        name: 'detune'
      },
      { automationRate: 'k-rate', defaultValue: 0.5, maxValue: 1, minValue: 0, name: 'brightness' },
      { automationRate: 'k-rate', defaultValue: 2, maxValue: 10, minValue: 0.1, name: 'decay' }
    ]
  }

  private bow?: Bow
  private settings: BowSettings | undefined
  private readonly start: number
  private stop: number
  private readonly string: null | PluckedString
  private stroke = 0
  constructor(options: {
    processorOptions: { bow?: BowSettings; connected?: boolean; start: number }
  }) {
    super()
    this.settings = options.processorOptions.bow
    if (this.settings) this.bow = new Bow(sampleRate, this.settings.bow_body)
    if (options.processorOptions.connected) this.bow?.setContact(1)
    this.string =
      this.bow && this.settings?.bow_articulation !== 'pizzicato'
        ? null
        : new PluckedString(sampleRate, Math.floor(Math.random() * 2147483647) + 1)

    this.start = options.processorOptions.start
    // A held, naturally decayed note must not keep a processor and LFOs forever.
    this.stop = this.string
      ? this.start + 20.1
      : this.settings?.bow_articulation === 'staccato'
        ? this.start + 0.15
        : Infinity
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      if (this.bow && typeof event.data === 'object' && event.data)
        this.settings = {
          ...(event.data as BowSettings),
          bow_articulation: this.settings?.bow_articulation ?? 'sustained'
        }
    }
  }

  process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean {
    const output = outputs[0]?.[0]
    if (!output) return true
    const gate = parameters.gate
    if (
      gate?.length === 1 &&
      gate[0] === 1 &&
      currentTime + output.length / sampleRate <= Math.min(this.start, this.stop)
    )
      return true
    const frequency = parameters.frequency
    const detune = parameters.detune
    const brightness = parameters.brightness?.[0] ?? 0.5
    const decay = parameters.decay?.[0] ?? 2
    for (let i = 0; i < output.length; i++) {
      const t = currentTime + i / sampleRate
      if (
        gate?.[gate.length === 1 ? 0 : i] === 0 ||
        t >= this.stop ||
        (t >= this.start && this.string?.silent)
      ) {
        output.fill(0, i)
        this.port.postMessage('ended')
        return false
      }
      if (t < this.start) {
        output[i] = 0
        continue
      }
      const f = frequency?.[frequency.length === 1 ? 0 : i] ?? 440
      const cents = detune?.[detune.length === 1 ? 0 : i] ?? 0
      const p = this.settings
      if (this.string) {
        const x = this.string.sample(f * 2 ** (cents / 1200), brightness, decay)
        output[i] = this.bow ? this.bow.body(x) : x
      } else if (this.bow && p) {
        let level = 1
        if (p.bow_articulation === 'staccato') level = Math.min(1, (this.start + 0.15 - t) / 0.05)
        if (p.bow_articulation === 'tremolo') {
          this.stroke += p.bow_rate / sampleRate
          if (this.stroke >= 1) {
            this.stroke--
            this.bow.setContact(0.15)
          }
          level = 0.25 + 0.75 * Math.min(1, this.stroke * 8, (1 - this.stroke) * 4)
        }
        const vibrato = p.bow_vibrato * 40 * Math.sin(33 * (t - this.start))
        output[i] =
          level *
          this.bow.sample(
            f * 2 ** ((cents + vibrato) / 1200),
            p.bow_pressure,
            p.bow_speed,
            p.bow_position,
            p.bow_noise
          )
      }
    }
    return true
  }
}

registerProcessor('beatbox-plucked-string', StringProcessor)
