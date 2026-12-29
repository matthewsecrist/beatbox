import { expect, test } from 'vitest'

import type { SongDoc } from './types.js'

import { draftKey, dropDraft, keepDraft, loadDraft } from './drafts.js'

// An in-memory stand-in for localStorage; `full` makes writes throw like a full
// (or private-mode) browser store.
class FakeStorage implements Storage {
  full = false
  get length(): number {
    return this.items.size
  }

  private items = new Map<string, string>()

  clear(): void {
    this.items.clear()
  }

  getItem(key: string): null | string {
    return this.items.get(key) ?? null
  }

  key(index: number): null | string {
    return [...this.items.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.items.delete(key)
  }

  setItem(key: string, value: string): void {
    if (this.full) throw new DOMException('full', 'QuotaExceededError')
    this.items.set(key, value)
  }
}

const song: SongDoc = {
  arrangement: [{ bars: 4, drums: true, name: 'Intro', pads: [0], pattern: 0 }],
  drums: { bpm: 128, patterns: [{ kick: [true] }], volume: 0.7 },
  effects: { synth_reverb: 0.3 },
  loops: [],
  performance: { arp: 'up' },
  synth: { filter_cutoff: 800 }
}

test('a draft stays until it is dropped', () => {
  const storage = new FakeStorage()

  expect(keepDraft('new', { name: 'Jam', song }, storage)).toBe(true)
  expect(loadDraft('new', storage)).toStrictEqual({ name: 'Jam', song })
  expect(loadDraft('new', storage)).toStrictEqual({ name: 'Jam', song })

  dropDraft('new', storage)
  expect(loadDraft('new', storage)).toBe(null)
})

test('each song has its own draft', () => {
  const storage = new FakeStorage()
  const keys = [
    draftKey(null, null),
    draftKey(null, { slug: 'trance' }),
    draftKey({ id: 'a' }, null),
    // An example saved as the user's own copy is that song from then on.
    draftKey({ id: 'b' }, { slug: 'trance' })
  ]
  for (const key of keys) keepDraft(key, { name: key, song }, storage)

  expect(storage.length).toBe(4)
  for (const key of keys) expect(loadDraft(key, storage)?.name).toBe(key)
})

test('something unreadable gives null', () => {
  const storage = new FakeStorage()

  for (const junk of ['not json', '[]', '{"name":"x"}', '{"name":"x","song":{}}', 'null']) {
    storage.setItem('beatbox:draft:new', junk)
    expect(loadDraft('new', storage), junk).toBe(null)
  }
})

test('keeping reports failure when the browser refuses', () => {
  const storage = new FakeStorage()
  storage.full = true

  expect(keepDraft('new', { name: 'Jam', song }, storage)).toBe(false)
})
