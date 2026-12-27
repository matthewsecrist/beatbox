// Periodic, phase-aligned frames. A bank is built once per worklet scope and
// shared by every oscillator, independent of the context's sample rate.
export const BANKS = { basic: 'Basic Shapes', glass: 'Glass', growl: 'Growl' }
export type Bank = keyof typeof BANKS
const SIZE = 1024
const FRAMES = 5
const LEVELS = 8
const STRIDE = SIZE + 1
const sine = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE))
const cache = new Map<Bank, Float32Array>()
const peak = (n: number, center: number, width: number) => Math.exp(-(((n - center) / width) ** 2))

export type OscMode = 'classic' | 'wavetable'

export interface TableSettings {
  osc1_bank: Bank
  osc1_mode: OscMode
  osc1_position: number
  osc2_bank: Bank
  osc2_mode: OscMode
  osc2_position: number
}

export class TableOscillator {
  private readonly data: Float32Array
  private phase = 0
  private readonly rate: number
  constructor(bank: Bank, rate: number) {
    this.rate = rate
    this.data = tables(bank)
  }
  sample(frequency: number, detune: number, position: number): number {
    const step = (frequency * 2 ** (detune / 1200)) / this.rate
    const value = lookup(this.data, this.phase, position, step)
    this.phase = (this.phase + step) % 1
    return value
  }
}

// Fade in each octave of harmonics only once its highest partial fits below
// Nyquist. The same rule fades out the fundamental at extreme detunes.
export function lookup(data: Float32Array, phase: number, position: number, step: number): number {
  const available = 0.5 / step
  if (available <= 1) return 0
  const frame = Math.max(0, Math.min(1, position)) * (FRAMES - 1)
  const level = Math.min(LEVELS - 1, Math.floor(Math.log2(available)))
  const high = read(data, level, frame, phase * SIZE)
  const mix = Math.min(1, available / (1 << level) - 1)
  if (mix === 1) return high
  const low = level ? read(data, level - 1, frame, phase * SIZE) : 0
  return low + (high - low) * mix
}

export function tables(bank: Bank): Float32Array {
  const cached = cache.get(bank)
  if (cached) return cached
  const data = new Float32Array(LEVELS * FRAMES * STRIDE)
  const frame = new Float64Array(SIZE)
  for (let j = 0; j < FRAMES; j++) {
    frame.fill(0)
    let level = 0
    for (let h = 1; h <= 128; h++) {
      const amplitude = partial(bank, h, j / (FRAMES - 1))
      if (amplitude)
        for (let i = 0; i < SIZE; i++)
          frame[i] = (frame[i] ?? 0) + amplitude * (sine[(i * h) & (SIZE - 1)] ?? 0)
      if (h !== 2 ** level) continue
      let maximum = 0,
        power = 0
      for (const y of frame) {
        power += y * y
        maximum = Math.max(maximum, Math.abs(y))
      }
      const scale = Math.min(0.4 / Math.sqrt(power / SIZE), 0.98 / maximum)
      const offset = (level * FRAMES + j) * STRIDE
      for (let i = 0; i < SIZE; i++) data[offset + i] = (frame[i] ?? 0) * scale
      // All sine partials cross zero at the repeated endpoint.
      level++
    }
  }
  cache.set(bank, data)
  return data
}

function partial(bank: Bank, n: number, x: number): number {
  if (n === 1) return 1
  switch (bank) {
    case 'basic': {
      // Sine, triangle, square, saw and a narrow pulse.
      const square = n % 2 ? 1 / n : 0
      if (x === 0) return 0
      if (x === 0.25) return (square * Math.sin((n * Math.PI) / 2)) / n
      if (x === 0.5) return square
      return x === 0.75 ? 1 / n : Math.sin(n * Math.PI * 0.18) / n
    }
    case 'glass':
      return (peak(n, 3 + 6 * x, 0.8) + 0.52 * peak(n, 7 + 10 * x, 0.65)) * 0.74
    case 'growl':
      return (
        (n % 2 ? 0.45 : 0.8) / n + 0.72 * peak(n, 3 + 9 * x, 1.7) + 0.32 * peak(n, 9 + 13 * x, 2)
      )
  }
}
function read(data: Float32Array, level: number, frame: number, phase: number): number {
  const i = Math.floor(phase)
  const j = Math.min(FRAMES - 2, Math.floor(frame))
  const offset = (level * FRAMES + j) * STRIDE + i
  const a = (data[offset] ?? 0) * (1 - phase + i) + (data[offset + 1] ?? 0) * (phase - i)
  const b =
    (data[offset + STRIDE] ?? 0) * (1 - phase + i) + (data[offset + STRIDE + 1] ?? 0) * (phase - i)
  return a + (b - a) * (frame - j)
}
export const DEFAULT_TABLES: TableSettings = {
  osc1_bank: 'basic',
  osc1_mode: 'classic',
  osc1_position: 0.5,
  osc2_bank: 'basic',
  osc2_mode: 'classic',
  osc2_position: 0.5
}

export function waveform(bank: Bank, position: number): string {
  const data = tables(bank)
  return Array.from(
    { length: 513 },
    (_, i) => i + ',' + (50 - 48 * lookup(data, i / 512, position, 1 / 1024)).toFixed(2)
  ).join(' ')
}
