export const DEFAULT_ENVELOPES = {
  env1_attack: 0.01,
  env1_decay: 0.25,
  env1_release: 0.15,
  env1_sustain: 0,
  env2_attack: 0.6,
  env2_decay: 0.4,
  env2_release: 0.5,
  env2_sustain: 0.8
}
export type EnvelopeId = 'env1' | 'env2'
export type EnvelopeSettings = typeof DEFAULT_ENVELOPES
export interface ModEnvelope {
  attack: number
  decay: number
  node: ConstantSourceNode
  release: number
  sustain: number
}

// If a route is added while a key is held, catch up to the note's timeline.
export function startEnvelope(
  ctx: BaseAudioContext,
  p: EnvelopeSettings,
  id: EnvelopeId,
  start: number,
  now: number
): ModEnvelope {
  const attack = p[`${id}_attack`],
    decay = p[`${id}_decay`],
    sustain = p[`${id}_sustain`]
  const node = ctx.createConstantSource()
  const age = Math.max(0, now - start)
  const level =
    age < attack ? age / attack : 1 + (sustain - 1) * Math.min(1, (age - attack) / decay)
  node.offset.setValueAtTime(level, now)
  if (age < attack) node.offset.linearRampToValueAtTime(1, start + attack)
  if (age < attack + decay) node.offset.linearRampToValueAtTime(sustain, start + attack + decay)
  node.start(now)
  return { attack, decay, node, release: p[`${id}_release`], sustain }
}
