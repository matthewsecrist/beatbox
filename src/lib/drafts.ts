import type { SongDoc } from './types.js'

// Autosaved drafts: a copy of each song with unsaved changes, kept in this browser
// (localStorage) until the song is saved or its changes are discarded. Whatever
// takes the page away (a swipe back, a closed tab, signing in), opening the same
// song again brings the changes back.

const PREFIX = 'beatbox:draft:'

export interface Draft {
  name: string
  song: SongDoc
}

// Which song a draft belongs to: a saved one, a changed example, or the new song.
export function draftKey(song: null | { id: string }, example: null | { slug: string }): string {
  if (song) return `song:${song.id}`
  return example ? `example:${example.slug}` : 'new'
}

export function dropDraft(key: string, storage?: Storage): void {
  try {
    ;(storage ?? localStorage).removeItem(PREFIX + key)
  } catch {
    // Storage is blocked, so there's no draft either.
  }
}

// Keeps the draft; false if the browser won't store it (blocked or full storage).
export function keepDraft(key: string, draft: Draft, storage?: Storage): boolean {
  try {
    ;(storage ?? localStorage).setItem(PREFIX + key, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function loadDraft(key: string, storage?: Storage): Draft | null {
  try {
    const draft = JSON.parse((storage ?? localStorage).getItem(PREFIX + key) ?? 'null') as unknown
    return isDraft(draft) ? { name: draft.name, song: draft.song } : null
  } catch {
    return null
  }
}

// Only a loose check that it's the shape we wrote; the server validates the song
// when it's saved.
function isDraft(value: unknown): value is Draft {
  if (typeof value !== 'object' || value === null) return false
  const { name, song } = value as Partial<Record<keyof Draft, unknown>>
  if (typeof name !== 'string' || typeof song !== 'object' || song === null) return false
  const { arrangement, loops } = song as Partial<Record<keyof SongDoc, unknown>>
  return Array.isArray(arrangement) && Array.isArray(loops)
}
