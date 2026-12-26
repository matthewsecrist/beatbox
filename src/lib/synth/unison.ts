// Twelve extra pairs shared across all notes, including release tails.
export const MAX_EXTRA_OSCILLATORS = 24
export const DEFAULT_UNISON = {
  unison_count: 1,
  unison_detune: 12,
  unison_drift: 0,
  unison_width: 0.6
}

// One short control buffer per stack size, played 16x slower for a 32s cycle.
// Each channel steers one pair of oscillators. Subtract the mean at every
// waypoint so the stack stays centred, then interpolate across the loop seam.
const patterns = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>()
const POINTS = 32
const STRIDE = 500

export function driftPattern(ctx: BaseAudioContext, count: number): AudioBuffer {
  let cache = patterns.get(ctx)
  if (!cache) {
    cache = new Map<number, AudioBuffer>()
    patterns.set(ctx, cache)
  }
  const existing = cache.get(count)
  if (existing) return existing
  const buffer = ctx.createBuffer(count, POINTS * STRIDE, 8000)
  const channels = Array.from({ length: count }, (_, i) => buffer.getChannelData(i))
  const points = Array.from({ length: POINTS }, () => {
    const values = channels.map(() => Math.random() * 2 - 1)
    const mean = values.reduce((a, b) => a + b, 0) / count
    const scale = Math.max(1, ...values.map((v) => Math.abs(v - mean)))
    return values.map((v) => (v - mean) / scale)
  })
  points.forEach((point, i) => {
    const next = points[(i + 1) % POINTS]
    for (let j = 0; j < STRIDE; j++) {
      const x = j / STRIDE
      const weight = x * x * (3 - 2 * x)
      point.forEach((value, k) => {
        const channel = channels[k]
        if (channel) channel[i * STRIDE + j] = value + ((next?.[k] ?? value) - value) * weight
      })
    }
  })
  cache.set(count, buffer)
  return buffer
}
