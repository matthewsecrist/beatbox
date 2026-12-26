import { afterEach, expect, test, vi } from 'vitest'

import { createSpeaker } from './speaker.js'

function setup() {
  const sources: { onended: () => void; start: () => void; stop: () => void }[] = []
  const ramps: [number, number][] = []
  const ctx = {
    createBuffer: () => ({ copyToChannel: vi.fn() }),
    createBufferSource: () => {
      const source = {
        connect: (node: unknown) => node,
        disconnect: vi.fn(),
        onended: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      }
      sources.push(source)
      return source
    },
    createGain: () => ({
      connect: (node: unknown) => node,
      context: ctx,
      disconnect: vi.fn(),
      gain: {
        linearRampToValueAtTime: (value: number, at: number) => ramps.push([value, at]),
        setValueAtTime: vi.fn(),
        value: 1
      }
    }),
    currentTime: 5
  }
  const states: boolean[] = []
  const speaker = createSpeaker(
    () => ctx as unknown as BaseAudioContext,
    () => ({}) as AudioNode,
    (on) => states.push(on)
  )
  return { ramps, sources, speaker, states }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('speaks on the audio clock, without the network, until the voice ends', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const { sources, speaker, states } = setup()
  expect(await speaker.speak('hello')).toBe(true)
  expect(sources[0]?.start).toHaveBeenCalledWith(5.02)
  expect(states.at(-1)).toBe(true)
  sources[0]?.onended()
  expect(states.at(-1)).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
})

test('stops at once with a short fade', async () => {
  const { ramps, sources, speaker, states } = setup()
  await speaker.speak('computer')
  speaker.stop()
  expect(ramps).toEqual([[0, 5.008]])
  expect(sources[0]?.stop).toHaveBeenCalledWith(5.008)
  expect(states.at(-1)).toBe(false)
})

test('speaking again restarts, and the old voice ending does not end the new one', async () => {
  const { sources, speaker, states } = setup()
  await speaker.speak('beatbox')
  await speaker.speak('beatbox')
  expect(sources).toHaveLength(2)
  expect(sources[0]?.stop).toHaveBeenCalledOnce()
  sources[0]?.onended()
  expect(states.at(-1)).toBe(true)
})

test('stop or a newer request wins while the words are still being worked out', async () => {
  const { sources, speaker, states } = setup()
  const stopped = speaker.speak('hello')
  speaker.stop()
  await stopped
  expect(sources).toHaveLength(0)
  expect(states.at(-1)).toBe(false)
  await Promise.all([speaker.speak('hello'), speaker.speak('robot')])
  expect(sources).toHaveLength(1)
})

test('says when there is nothing to speak', async () => {
  const { sources, speaker, states } = setup()
  expect(await speaker.speak('?!')).toBe(false)
  expect(sources).toHaveLength(0)
  expect(states.at(-1)).toBe(false)
})

test('stop skips renders during lookup and terminates an in-flight speech worker', async () => {
  const postMessage = vi.fn()
  const terminate = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = postMessage
      terminate = terminate
    }
  )
  const { sources, speaker } = setup()
  const first = speaker.speak('hello')
  speaker.stop()
  await first
  expect(postMessage).not.toHaveBeenCalled()
  const second = speaker.speak('robot')
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce())
  speaker.stop()
  await second
  expect(terminate).toHaveBeenCalledOnce()
  expect(sources).toHaveLength(0)
})
