import type { PresetSummary, SongBatch } from './types.js'

// The user's saved songs as the Open menu lists them: loaded from the server a batch
// at a time, as the list is scrolled, and searched by name.
export class SongList {
  // The name to carry on after; null once every song is listed.
  next: null | string = $state(null)
  songs: PresetSummary[] = $state.raw([])
  // 'ready' only once a batch has arrived, so an empty list really means no songs.
  status: 'failed' | 'loading' | 'ready' = $state('loading')

  // Where the latest request started (undefined: from the top), to try it again.
  #after: string | undefined
  #fetch: typeof fetch
  #query = ''
  // Counts requests, so a slow reply to an earlier search is ignored.
  #request = 0

  constructor(fetcher: typeof fetch = (...args) => fetch(...args)) {
    this.#fetch = fetcher
  }

  // Loads the next batch, if there is one and nothing is loading already.
  async more(): Promise<void> {
    if (this.status === 'ready' && this.next !== null) await this.#load(this.next)
  }

  async retry(): Promise<void> {
    await this.#load(this.#after)
  }

  // Starts the list again from the top. What's listed stays until the reply is in.
  async search(query: string): Promise<void> {
    this.#query = query
    await this.#load(undefined)
  }

  async #load(after: string | undefined): Promise<void> {
    const request = ++this.#request
    this.#after = after
    this.status = 'loading'
    const batch = await this.#read(after)
    if (request !== this.#request) return
    if (!batch) {
      this.status = 'failed'
      return
    }
    // A song renamed since the last batch could come round again.
    const listed = after === undefined ? [] : this.songs
    this.songs = [...listed, ...batch.songs.filter((s) => !listed.some(({ id }) => id === s.id))]
    this.next = batch.next
    this.status = 'ready'
  }

  // The batch after `after`, or null if it couldn't be loaded.
  async #read(after: string | undefined): Promise<null | SongBatch> {
    const params = [`q=${encodeURIComponent(this.#query)}`]
    if (after !== undefined) params.push(`after=${encodeURIComponent(after)}`)
    try {
      const res = await this.#fetch(`/api/songs?${params.join('&')}`)
      return res.ok ? ((await res.json()) as SongBatch) : null
    } catch {
      return null
    }
  }
}
