// Periodic, phase-aligned frames. A bank is built once per worklet scope and
// shared by every oscillator, independent of the context's sample rate.
export const BANKS = {
  'analog-drift': 'Analog Drift',
  basic: 'Basic Shapes',
  bell: 'Bell',
  glass: 'Glass',
  growl: 'Growl',
  hollow: 'Hollow',
  liquid: 'Liquid',
  metallic: 'Metallic',
  monster: 'Monster',
  spectral: 'Spectral',
  string: 'String',
  vocal: 'Vocal'
}
export type Bank = keyof typeof BANKS
const SIZE = 1024
const FRAMES = 5
const LEVELS = 8
const STRIDE = SIZE + 1
export const TABLE_BYTES =
  Object.keys(BANKS).length * LEVELS * FRAMES * STRIDE * Float32Array.BYTES_PER_ELEMENT
const sine = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE))
const cache = new Map<Bank, Float32Array>()
const peak = (n: number, center: number, width: number) => Math.exp(-(((n - center) / width) ** 2))

export type OscMode = 'classic' | 'wavetable'

export const WARPS = { asymmetric: 'Asymmetric', bend: 'Bend', off: 'Off' }
export interface TableSettings {
  osc1_amount: number
  osc1_bank: Bank
  osc1_mode: OscMode
  osc1_position: number
  osc1_warp: Warp
  osc2_amount: number
  osc2_bank: Bank
  osc2_mode: OscMode
  osc2_position: number
  osc2_warp: Warp
}
export type Warp = keyof typeof WARPS
export class TableOscillator {
  private readonly data: Float32Array
  private depth = 0
  private detune = 0
  private frequency = -1
  private level = 0
  private mix = 0
  private phase = 0
  private readonly rate: number
  private ratio = 1
  private step = 0
  private warp = 0
  constructor(bank: Bank, rate: number) {
    this.rate = rate
    this.data = tables(bank)
  }
  sample(frequency: number, detune: number, position: number, warp = 0): number {
    // Position can scan at audio rate while the pitch stays fixed.
    const retune = frequency !== this.frequency || detune !== this.detune
    if (retune) {
      this.frequency = frequency
      if (detune !== this.detune) {
        this.detune = detune
        this.ratio = 2 ** (detune / 1200)
      }
      this.step = (frequency * this.ratio) / this.rate
    }
    if (retune || warp !== this.warp) {
      this.warp = warp
      const limit = 0.5 / this.step
      // Leave room for phase-modulation sidebands. Fade to the clean
      // waveform where even the fundamental lacks four harmonics of room.
      this.depth = warp * Math.max(0, Math.min(1, (limit - 4) / 4))
      const available = limit / (1 + 2 * Math.abs(this.depth))
      this.level = harmonicLevel(available)
      this.mix = harmonicMix(available, this.level)
    }
    const value = interpolate(
      this.data,
      warpPhase(this.phase, this.depth),
      position,
      this.level,
      this.mix
    )
    this.phase += this.step
    if (this.phase >= 1) this.phase -= Math.floor(this.phase)
    return value
  }
}

export function direction(warp: Warp): number {
  return warp === 'off' ? 0 : warp === 'bend' ? 1 : -1
}

// Fade in each octave of harmonics only once its highest partial fits below
// Nyquist. The same rule fades out the fundamental at extreme detunes.
export function lookup(data: Float32Array, phase: number, position: number, step: number): number {
  const available = 0.5 / step
  const level = harmonicLevel(available)
  return interpolate(data, phase, position, level, harmonicMix(available, level))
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

// Both mappings have equal slopes at the cycle seam. Their minimum
// derivative is 0.06, so even full warp cannot reverse phase.
export function warpPhase(phase: number, amount: number): number {
  if (!amount) return phase
  const radians = 2 * Math.PI * phase
  return (
    phase +
    (0.94 * Math.abs(amount) * (amount > 0 ? Math.sin(radians) : 1 - Math.cos(radians))) /
      (2 * Math.PI)
  )
}
function harmonicLevel(available: number) {
  // The index is the highest set bit of the whole harmonic count.
  // Saturate before integer conversion, including zero-frequency holds.
  if (available >= 1 << (LEVELS - 1)) return LEVELS - 1
  return available < 2 ? 0 : 31 - Math.clz32(available)
}

function harmonicMix(available: number, level: number) {
  return Math.max(0, Math.min(1, available / (1 << level) - 1))
}

function interpolate(
  data: Float32Array,
  phase: number,
  position: number,
  level: number,
  mix: number
) {
  const frame = Math.max(0, Math.min(1, position)) * (FRAMES - 1)
  const high = read(data, level, frame, phase * SIZE)
  if (mix === 1) return high
  const low = level ? read(data, level - 1, frame, phase * SIZE) : 0
  return low + (high - low) * mix
}

function partial(bank: Bank, n: number, x: number): number {
  if (n === 1) return 1
  switch (bank) {
    case 'analog-drift':
      // Move the pulse width and open the high end over the scan.
      return (Math.sin(n * Math.PI * (0.48 - 0.27 * x)) * Math.exp((-n * (1 - x)) / 8)) / n
    case 'basic': {
      // Sine, triangle, square, saw and a narrow pulse.
      const square = n % 2 ? 1 / n : 0
      if (x === 0) return 0
      if (x === 0.25) return (square * Math.sin((n * Math.PI) / 2)) / n
      if (x === 0.5) return square
      return x === 0.75 ? 1 / n : Math.sin(n * Math.PI * 0.18) / n
    }
    case 'bell':
      return n === 2 ? 0.55 : n === 5 ? 0.22 + x * 0.5 : n === 11 ? -0.42 * x : 0
    case 'glass':
      return (peak(n, 3 + 6 * x, 0.8) + 0.52 * peak(n, 7 + 10 * x, 0.65)) * 0.74
    case 'growl':
      return (
        (n % 2 ? 0.45 : 0.8) / n + 0.72 * peak(n, 3 + 9 * x, 1.7) + 0.32 * peak(n, 9 + 13 * x, 2)
      )
    case 'hollow':
      return n % 2 ? (1 + 2 * x) / n ** 1.35 : 0
    case 'liquid':
      return (0.6 * Math.cos(n * 0.7 + x * Math.PI) + 0.3) * Math.exp(-n / 5)
    case 'metallic':
      return (n % 5 === 2 ? 1 : -0.4) * peak(n, 7 + 16 * x, 5) * 0.65
    case 'monster':
      return (n % 3 ? -0.36 : 0.83) * (peak(n, 6 + 12 * x, 3) + 0.52 * peak(n, 21 - 12 * x, 2))
    case 'spectral':
      return (n & (n - 1)) === 0 ? 0.66 * peak(Math.log2(n), 1 + x * 5, 1.1) : 0
    case 'string':
      return (1 - 0.72 * Math.cos(n * (0.42 + 1.1 * x))) / n ** (1.4 - 0.4 * x)
    case 'vocal':
      return 0.74 * peak(n, 2 + 4 * x, 1) - 0.48 * peak(n, 13 - 5 * x, 1.6)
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
  osc1_amount: 0,
  osc1_bank: 'basic',
  osc1_mode: 'classic',
  osc1_position: 0.5,
  osc1_warp: 'off',
  osc2_amount: 0,
  osc2_bank: 'basic',
  osc2_mode: 'classic',
  osc2_position: 0.5,
  osc2_warp: 'off'
}

export function waveform(bank: Bank, position: number, mode: Warp = 'off', amount = 0): string {
  const data = tables(bank)
  return Array.from(
    { length: 513 },
    (_, i) =>
      i +
      ',' +
      (
        50 -
        48 * lookup(data, warpPhase(i / 512, amount * direction(mode)), position, 1 / 1024)
      ).toFixed(2)
  ).join(' ')
}
