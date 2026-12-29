import type { SynthParams } from '../types.js'
export const bodies = {
  bass: [95, 260],
  cello: [175, 520],
  viola: [245, 780],
  violin: [310, 1100]
} as const
export type Body = keyof typeof bodies

// A phase-locked stick/slip driver feeds a fractional, one-period delay.
// The moving return point models contact position. Feedback is a convex
// blend, so even a sudden bend cannot amplify energy on every round trip.
export class Bow {
  private air
  private bridge
  private contact = 0
  private head = 0
  private line: Float32Array
  private phase = 0
  private seed = 7
  private smooth = 0
  constructor(
    private readonly rate: number,
    body: Body
  ) {
    this.line = new Float32Array(Math.ceil(rate / 8) + 2)
    this.air = resonance(rate, bodies[body][0])
    this.bridge = resonance(rate, bodies[body][1])
  }
  body(x: number): number {
    const y = 0.6 * x + 0.38 * this.air(x) + 0.34 * this.bridge(x)
    return Math.max(-1, Math.min(1, y))
  }
  sample(hz: number, pressure: number, speed: number, position: number, noise = 0): number {
    const period = this.rate / Math.max(8, Math.min(this.rate * 0.4, hz))
    this.phase += 1 / period
    if (this.phase >= 1) this.phase--
    const slip = Math.min(0.48, Math.max(2 / period, 0.035 + 0.28 * position))
    const velocity =
      this.phase < slip ? 1 - (2 * this.phase) / slip : (2 * (this.phase - slip)) / (1 - slip) - 1
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0
    const friction = (velocity * (1 + pressure)) / (1 + pressure * Math.abs(velocity))
    const force = (0.2 + 0.65 * speed) * (friction + (noise * 0.14 * this.seed) / 2147483648)
    this.contact += (1 - this.contact) * ((10 + 120 * pressure) / this.rate)
    this.smooth += (force * this.contact - this.smooth) * (0.12 + 0.74 * pressure)
    let read = this.head - period
    if (read < 0) read += this.line.length
    const i = Math.floor(read)
    const a = this.line[i] ?? 0
    const wave = a + ((this.line[i + 1] ?? this.line[0] ?? 0) - a) * (read - i)
    const x = 0.65 * wave + 0.35 * this.smooth
    this.line[this.head++] = x
    if (this.head === this.line.length) this.head = 0
    return this.body(x)
  }
  setContact(value: number): void {
    this.contact = value
  }
}

function resonance(rate: number, hz: number) {
  const radius = Math.exp((-Math.PI * hz) / (rate * 3))
  const a = 2 * radius * Math.cos((2 * Math.PI * hz) / rate)
  let input = 0,
    last = 0,
    prev = 0
  return (x: number) => {
    const y = a * last - radius * radius * prev + (1 - radius) * (x - input)
    input = x
    prev = last
    last = y
    return y
  }
}

export const DEFAULT_BOW = {
  bow_articulation: 'sustained',
  bow_body: 'cello',
  bow_noise: 0.1,
  bow_position: 0.35,
  bow_pressure: 0.55,
  bow_rate: 7,
  bow_speed: 0.65,
  bow_vibrato: 0.2
} as const
export type BowSettings = Pick<SynthParams, keyof typeof DEFAULT_BOW>
export function bowSettings(p: BowSettings): BowSettings {
  const {
    bow_articulation,
    bow_body,
    bow_noise,
    bow_position,
    bow_pressure,
    bow_rate,
    bow_speed,
    bow_vibrato
  } = p
  return {
    bow_articulation,
    bow_body,
    bow_noise,
    bow_position,
    bow_pressure,
    bow_rate,
    bow_speed,
    bow_vibrato
  }
}
