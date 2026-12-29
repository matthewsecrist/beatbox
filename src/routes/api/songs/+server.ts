import { requireUser } from '$lib/server/auth.js'
import { createSong, InvalidError, listSongs } from '$lib/server/music.js'
import { captureServerEvent } from '$lib/server/posthog.js'
import { describe, songSearchSchema } from '$lib/server/validation.js'
import { json } from '@sveltejs/kit'

import type { RequestHandler } from './$types'

// The user's songs by name, a batch at a time: ?q= searches the names, and ?after=
// (the last batch's `next`) carries on from there.
export const GET: RequestHandler = async ({ locals, url }) => {
  const user = requireUser(locals)
  const search = songSearchSchema.safeParse(Object.fromEntries(url.searchParams))
  if (!search.success) return json({ error: describe(search.error) }, { status: 422 })
  return json(await listSongs(user.id, search.data))
}

// Save a new song: { name, synth, drums, loops, arrangement }.
export const POST: RequestHandler = async ({ locals, platform, request }) => {
  const user = requireUser(locals)
  try {
    const song = await createSong(user.id, await request.json())
    captureServerEvent(platform, user.id, 'song_created')
    return json({ song: { id: song.id, name: song.name } })
  } catch (e) {
    if (e instanceof InvalidError) return json({ error: e.message }, { status: 422 })
    throw e
  }
}
