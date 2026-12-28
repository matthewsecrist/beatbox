export const SOURCES = {
  env1: 'Envelope 1',
  env2: 'Envelope 2',
  lfo1: 'LFO 1',
  lfo2: 'LFO 2',
  velocity: 'Velocity'
}
export const TARGETS = {
  drive: 'Drive',
  filter: 'Filter cutoff',
  gain: 'Gain',
  mix: 'Oscillator balance',
  morph: 'Vowel morph',
  noise: 'Noise',
  pitch: 'Pitch',
  spread: 'Unison width',
  table1: 'Position 1',
  table2: 'Position 2',
  warp1: 'Warp 1',
  warp2: 'Warp 2'
}
export const MAX_ROUTES = 12
export interface Route {
  amount: number
  bypass: boolean
  source: Source
  target: Target
}
export type Source = keyof typeof SOURCES
export type Target = keyof typeof TARGETS
export const DEFAULT_MATRIX: { routes: Route[] } = { routes: [] }

// Keep the signed proportions when several sources share a destination.
// With every source bounded by one, total modulation stays within one range.
export function activeRoutes(routes: Route[]): Route[] {
  const live = routes.slice(0, MAX_ROUTES).filter((r) => !r.bypass && r.amount !== 0)
  const totals: Partial<Record<Target, number>> = {}
  for (const { amount, target } of live) totals[target] = (totals[target] ?? 0) + Math.abs(amount)
  return live.map((r) => ({ ...r, amount: r.amount / Math.max(1, totals[r.target] ?? 0) }))
}

export function routed(routes: Route[], target: Target): boolean {
  return routes.some((r) => r.target === target && !r.bypass && r.amount !== 0)
}
