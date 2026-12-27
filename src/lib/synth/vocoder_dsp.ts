export const DEFAULT_VOCODER = {
  vocoder_attack: 5,
  vocoder_mix: 0,
  vocoder_release: 55,
  vocoder_unvoiced: 0.65
}
export type VocoderSettings = typeof DEFAULT_VOCODER

// Constant-Q bandpass with unity gain at the centre. The two paths have
// identical coefficients and independent state. Rectify speech only.
class Band {
  private readonly a: number
  private readonly b: number
  private c1 = 0
  private c2 = 0
  private readonly emphasis: number
  private envelope = 0
  private readonly gain: number
  private s1 = 0
  private s2 = 0
  constructor(hz: number, rate: number) {
    // Counter the falling harmonics of saw carriers without overboosting sibilants.
    this.emphasis = Math.min(4, hz / 450)
    const w = (2 * Math.PI * hz) / rate
    const alpha = Math.sin(w) / (2 * 4)
    this.a = (2 * Math.cos(w)) / (1 + alpha)
    this.b = (alpha - 1) / (1 + alpha)
    this.gain = alpha / (1 + alpha)
  }
  sample(speech: number, carrier: number, attack: number, release: number) {
    const s = speech * this.gain + this.s1
    this.s1 = this.a * s + this.s2
    this.s2 = this.b * s - speech * this.gain
    const c = carrier * this.gain + this.c1
    this.c1 = this.a * c + this.c2
    this.c2 = this.b * c - carrier * this.gain
    const delta = Math.abs(s) - this.envelope
    this.envelope += delta * (delta > 0 ? attack : release)
    return c * this.envelope * this.emphasis
  }
}

export class Vocoder {
  private attack = 0
  private readonly bands: Band[]
  private consonants = 0
  private readonly high: number
  private low = 0
  private mix = 0
  private readonly rate: number
  private release = 0
  constructor(rate: number, settings = DEFAULT_VOCODER) {
    this.rate = rate
    this.high = 1 - Math.exp((-2 * Math.PI * 4000) / rate)
    const octaves = Math.log2(Math.min(8000, rate * 0.45) / 125)
    this.bands = Array.from(
      { length: 17 },
      (_, i) => new Band(125 * 2 ** ((i * octaves) / 16), rate)
    )
    this.set(settings)
  }
  sample(speech: number, carrier: number): number {
    let wet = 0
    for (const band of this.bands) wet += band.sample(speech, carrier, this.attack, this.release)
    // Preserve frication that a pitched carrier has too few harmonics to reproduce.
    this.low += this.high * (speech - this.low)
    const hiss = (speech - this.low) * this.consonants * 1.8
    const value = speech * (1 - this.mix) + this.mix * (wet * 18 + hiss)
    return Math.max(-1, Math.min(1, value))
  }
  set(p: VocoderSettings): void {
    this.attack = 1 - Math.exp(-1000 / (this.rate * p.vocoder_attack))
    this.release = 1 - Math.exp(-1000 / (this.rate * p.vocoder_release))
    this.mix = p.vocoder_mix
    this.consonants = p.vocoder_unvoiced
  }
}
