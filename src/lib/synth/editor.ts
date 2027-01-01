import type { SynthParams } from '../types.js'

export function preferences(): { advanced: boolean; favorites: string[] } {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('beatbox:stars') ?? '[]')
    return {
      advanced: localStorage.getItem('beatbox:editor') === 'advanced',
      favorites: Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : []
    }
  } catch {
    return { advanced: false, favorites: [] }
  }
}

export function remember(key: 'editor' | 'stars', value: string): void {
  try {
    localStorage.setItem('beatbox:' + key, value)
  } catch {
    // The editor still works for the session when storage is blocked.
  }
}

// Keep the instrument, performance settings, routing and output level intact.
export function variation(p: SynthParams, random = Math.random): SynthParams {
  const turn = (v: number, amount = 0.18) =>
    Math.round(100 * Math.max(0, Math.min(1, v + (2 * random() - 1) * amount))) / 100
  const next = { ...p, fx_reverb_mix: turn(p.fx_reverb_mix, 0.12) }
  if (p.sound_mode === 'pluck' || (p.sound_mode === 'bow' && p.bow_articulation === 'pizzicato')) {
    next.pluck_brightness = turn(p.pluck_brightness, 0.3)
    next.pluck_decay = Math.max(
      0.1,
      Math.min(10, Math.round(p.pluck_decay * (0.7 + 0.6 * random()) * 10) / 10)
    )
  } else if (p.sound_mode === 'bow') {
    next.bow_pressure = turn(p.bow_pressure)
    next.bow_position = turn(p.bow_position, 0.26)
    next.bow_vibrato = turn(p.bow_vibrato, 0.12)
  } else {
    next.filter_cutoff = Math.max(
      20,
      Math.min(18000, Math.round(p.filter_cutoff * 2 ** (random() * 1.6 - 0.8)))
    )
    next.release = Math.min(
      4,
      Math.max(0.01, Math.round(p.release * (0.65 + 0.8 * random()) * 1000) / 1000)
    )
    if (p.formant_mix) next.formant_morph = turn(p.formant_morph, 0.4)
    for (const n of [1, 2] as const)
      if (p[`osc${n}_mode`] === 'wavetable')
        next[`osc${n}_position`] = turn(p[`osc${n}_position`], 0.33)
    if (p.unison_count > 1)
      next.unison_detune = Math.max(
        0,
        Math.min(50, p.unison_detune + Math.round(random() * 12 - 6))
      )
  }
  return next
}
