import { expect, test, vi } from 'vitest'

import type { SongBatch } from './types.js'

import { SongList } from './song_list.svelte.js'

const batch = (names: string[], next: null | string = null): SongBatch => ({
  next,
  songs: names.map((name) => ({ id: name.toLowerCase(), name }))
})
const names = (list: SongList) => list.songs.map((s) => s.name)

test('scrolling adds batches until there are no more', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(batch(['A', 'B & C'], 'B & C')))
    .mockResolvedValueOnce(Response.json(batch(['B & C', 'D'])))
  const list = new SongList(fetcher)

  await list.search('')
  expect(names(list)).toStrictEqual(['A', 'B & C'])
  await list.more()
  expect(names(list)).toStrictEqual(['A', 'B & C', 'D']) // a repeated song is listed once
  await list.more()
  expect(fetcher.mock.calls.map(([url]) => url)).toStrictEqual([
    '/api/songs?q=',
    '/api/songs?q=&after=B%20%26%20C'
  ])
})

test('a slow reply to an earlier search is ignored', async () => {
  let reply: (res: Response) => void = () => undefined
  const slow = new Promise<Response>((resolve) => (reply = resolve))
  const fetcher = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(slow)
    .mockResolvedValueOnce(Response.json(batch(['Jam'])))
  const list = new SongList(fetcher)

  const first = list.search('j')
  await list.search('jam')
  reply(Response.json(batch(['Jam', 'Jazz'])))
  await first
  expect(names(list)).toStrictEqual(['Jam'])
})

test('a batch that fails to load keeps the list, and can be tried again', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(batch(['A'], 'A')))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json(batch(['B'])))
  const list = new SongList(fetcher)

  await list.search('')
  await list.more()
  expect(list.status).toBe('failed')
  expect(names(list)).toStrictEqual(['A'])
  await list.retry()
  expect(list.status).toBe('ready')
  expect(names(list)).toStrictEqual(['A', 'B'])
})
