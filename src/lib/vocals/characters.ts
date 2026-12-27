// Only sound settings belong in a preset. Pitches and words live on the loop.
export const DEFAULT_VOICE = {
  voice_breath: 0,
  voice_clarity: 1,
  voice_consonants: 1,
  voice_formant: 0,
  voice_harmony: 0,
  voice_size: 1,
  voice_transition: 65,
  voice_vibrato: 0
}
export type VoiceSettings = typeof DEFAULT_VOICE

export function voiceOf(sound: Partial<VoiceSettings>): VoiceSettings {
  const voice = { ...DEFAULT_VOICE }
  for (const key of Object.keys(voice) as (keyof VoiceSettings)[])
    voice[key] = sound[key] ?? voice[key]
  return voice
}

export const CHARACTERS: Record<string, VoiceSettings> = {
  'Digital Choir': {
    ...DEFAULT_VOICE,
    voice_breath: 0.12,
    voice_harmony: 7,
    voice_size: 4,
    voice_transition: 92,
    voice_vibrato: 24
  },
  'Pocket Robot': {
    ...DEFAULT_VOICE,
    voice_consonants: 0.78,
    voice_formant: 4,
    voice_transition: 36,
    voice_vibrato: 18
  },
  'Retro Computer': {
    ...DEFAULT_VOICE,
    voice_clarity: 1.45,
    voice_consonants: 1.24,
    voice_formant: -3,
    voice_transition: 8
  },
  'Robo Singer': DEFAULT_VOICE,
  Whisper: { ...DEFAULT_VOICE, voice_breath: 0.96, voice_clarity: 1.25, voice_transition: 90 }
}
export const INTERVALS = [-12, -7, -5, -3, 0, 3, 4, 5, 7, 12] as const
export const MAX_SINGERS = 6

// Alternate root and harmony. Additional pairs drift a few cents apart.
export function ratios({ voice_harmony, voice_size }: VoiceSettings): number[] {
  return Array.from({ length: Math.min(MAX_SINGERS, voice_size) }, (_, i) => {
    const spread = [0, 0, -8, 8, 5, -5]
    const cents = voice_harmony ? (spread[i] ?? 0) : ([0, 7, -7, 12, -12, 4][i] ?? 0)
    return 2 ** (((i % 2) * voice_harmony + cents / 100) / 12)
  })
}
