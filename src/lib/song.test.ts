import { expect, test, vi } from 'vitest'

import type { Loop, SongDoc } from './types.js'

import { STEPS } from './drums/engine.js'
import { TRACKS } from './drums/kits.js'
import { presetSchema, songSchema } from './server/validation.js'
import { DEFAULT_PATTERN, DEFAULT_WALTZ, fillOf, SongStore, STEP } from './song.svelte.js'

const loop = (slot: number, midi = 60): Loop => ({
  bpm: 120,
  events: [
    { midi, on: true, t: 0 },
    { midi, on: false, t: 1 }
  ],
  length: 2,
  params: { osc1_wave: 'sine' },
  slot
})

const song: SongDoc = {
  arrangement: [{ bars: 8, drums: true, name: 'Drop', pads: [2], pattern: 1 }],
  drums: { bpm: 140, patterns: [{ kick: [true] }], volume: 0.5 },
  effects: null,
  loops: [loop(2)],
  performance: null,
  synth: { filter_cutoff: 300 }
}

test('a saved song loads into the mirrors and saves back the same', () => {
  const store = new SongStore(song)

  expect(store.synth).toStrictEqual({ filter_cutoff: 300 })
  expect(store.drums.bpm).toBe(140)
  expect(store.drums.patterns).toHaveLength(8) // saved with four: E-H start empty
  expect(store.drums.patterns[0]?.kick[0]?.on).toBe(true)
  expect(store.loops[2]).toStrictEqual(loop(2))
  expect(store.arrangement[0]).toMatchObject({ bars: 8, name: 'Drop', pattern: 1 })

  const saved = store.toSongDoc()
  expect(saved.synth).toStrictEqual({ filter_cutoff: 300 })
  expect(saved.loops).toStrictEqual([loop(2)])
  expect(saved.arrangement).toStrictEqual(song.arrangement)
  expect(saved.drums?.patterns[0]?.kick).toStrictEqual([true, ...Array<boolean>(15).fill(false)])
})

test('a new song starts with default drums and nothing to undo', () => {
  const onchange = vi.fn()
  const store = new SongStore(null, onchange)

  expect(store.drums.bpm).toBe(110)
  expect(store.drums.patterns[0]).toStrictEqual(DEFAULT_PATTERN)
  expect(store.drums.patterns[3]).toStrictEqual(
    Object.fromEntries(TRACKS.map(({ id }) => [id, Array<unknown>(STEPS).fill(STEP)]))
  )
  expect(store.drums).toMatchObject({ kit: 'classic', swing: 50 })
  expect(store.toSongDoc().synth).toBe(null)
  expect(store.toSongDoc().performance).toBe(null)
  expect(store.performance).toStrictEqual({ arp: 'off', arp_rate: '1/16', chord: 'off' })
  expect(store.canUndo).toBe(false)
  expect(onchange).not.toHaveBeenCalled()
})

test('edits across instruments undo and redo, and each reports a change', () => {
  const onchange = vi.fn()
  const store = new SongStore(song, onchange)

  store.setParams({ ...store.synth, filter_cutoff: 900 } as never)
  store.setStep(1, 'snare', 4, { on: true })
  store.setLoop(loop(5, 72))
  store.removeSection(0)
  expect(onchange).toHaveBeenCalledTimes(4)
  expect(store.canUndo).toBe(true)

  store.undo()
  expect(store.arrangement).toHaveLength(1)
  store.undo()
  expect(store.loops[5]).toBe(null)
  store.undo()
  expect(store.drums.patterns[1]?.snare[4]?.on).toBe(false)
  store.undo()
  expect(store.synth).toStrictEqual({ filter_cutoff: 300 })
  expect(store.canUndo).toBe(false)
  expect(onchange).toHaveBeenCalledTimes(8)

  store.redo()
  store.redo()
  expect(store.synth.filter_cutoff).toBe(900)
  expect(store.drums.patterns[1]?.snare[4]?.on).toBe(true)
  expect(store.canRedo).toBe(true)
})

test('step settings survive switching off and saving; plain steps save as on/off', () => {
  const store = new SongStore(song)
  store.setStep(0, 'kick', 2, { accent: true, on: true, probability: 0.5, ratchet: 3 })
  store.setStep(0, 'kick', 2, { on: false })

  const saved = store.toSongDoc().drums?.patterns[0]?.kick
  expect(saved?.slice(0, 3)).toStrictEqual([
    true,
    false,
    { accent: true, on: false, probability: 0.5, ratchet: 3, velocity: 1 }
  ])
  const reopened = new SongStore({ ...song, drums: store.toSongDoc().drums })
  expect(reopened.drums.patterns[0]?.kick[2]).toStrictEqual({
    ...STEP,
    accent: true,
    probability: 0.5,
    ratchet: 3
  })
})

test("only an empty pattern's grid changes; the grid saves and undoes", () => {
  const store = new SongStore(song)
  // Pattern A has the song's kick: its grid stays, with every hit where it was.
  store.setGrid(0, 12)
  expect(store.drums.patterns[0]?.kick).toHaveLength(16)
  expect(store.canUndo).toBe(false)

  // Pattern B is empty: it moves to 8th triplets, 12 steps a row.
  store.setGrid(1, 12)
  expect(store.drums.patterns[1]?.kick).toStrictEqual(Array<unknown>(12).fill(STEP))
  store.setStep(1, 'kick', 3, { on: true })

  const saved = store.toSongDoc().drums
  expect(saved?.grids).toStrictEqual([16, 12, ...Array<number>(6).fill(16)])
  const reopened = new SongStore({ ...song, drums: saved ?? null })
  expect(reopened.drums.patterns[1]?.kick).toHaveLength(12)
  expect(reopened.drums.patterns[1]?.kick[3]?.on).toBe(true)

  store.undo() // the hit
  store.undo() // the grid
  expect(store.drums.patterns[1]?.kick).toHaveLength(16)
  expect(store.toSongDoc().drums?.grids).toBe(undefined) // all 16ths: saved as before
})

test('a track length stays within its grid, saves only when set, and resets with the grid', () => {
  const store = new SongStore(song)
  expect(store.toSongDoc().drums?.lengths).toBe(undefined)

  store.setLength(1, 'chat', 12)
  store.setLength(1, 'kick', 0) // at least one step
  store.setLength(1, 'snare', 99) // the whole pattern: no length of its own
  expect(store.drums.lengths[1]).toStrictEqual({ chat: 12, kick: 1 })

  const saved = store.toSongDoc().drums
  expect(saved?.lengths).toStrictEqual([{}, { chat: 12, kick: 1 }, ...Array<object>(6).fill({})])
  const reopened = new SongStore({ ...song, drums: saved ?? null })
  expect(reopened.drums.lengths[1]).toStrictEqual({ chat: 12, kick: 1 })

  // Pattern B is empty: a new grid starts its tracks on whole bars again.
  store.setGrid(1, 12)
  expect(store.drums.lengths[1]).toStrictEqual({})
  store.undo()
  expect(store.drums.lengths[1]).toStrictEqual({ chat: 12, kick: 1 })
})

test('a step keeps its locks through saving; clearing one gives it back, undoably', () => {
  const store = new SongStore(song)
  store.setLocks(0, 'tom', 5, { tune: 7 })
  store.setLocks(0, 'tom', 5, { decay: 0.5 }) // part of the same drag: one undo step

  const saved = store.toSongDoc().drums?.patterns[0]?.tom?.[5]
  expect(saved).toStrictEqual({ ...STEP, decay: 0.5, tune: 7 }) // a lock on an off step saves
  const reopened = new SongStore({ ...song, drums: store.toSongDoc().drums })
  expect(reopened.drums.patterns[0]?.tom[5]).toStrictEqual({ ...STEP, decay: 0.5, tune: 7 })

  store.setLocks(0, 'tom', 5, { tune: null })
  expect(store.drums.patterns[0]?.tom[5]).toStrictEqual({ ...STEP, decay: 0.5 })
  store.setLocks(0, 'tom', 5, { decay: null })
  expect(store.toSongDoc().drums?.patterns[0]?.tom?.[5]).toBe(false) // plain again

  store.undo()
  expect(store.drums.patterns[0]?.tom[5]).toStrictEqual({ ...STEP, decay: 0.5 })
  store.undo()
  store.undo()
  expect(store.drums.patterns[0]?.tom[5]).toStrictEqual(STEP)
})

test("a section's ramps save with it; removing a lane takes it out of every section at once", () => {
  const store = new SongStore(song)
  store.addSection()
  store.addSection()
  store.setRamp(0, 'master_filter', [0, 0.8])
  store.setRamp(1, 'master_filter', [0.8, 0])
  store.setRamp(1, 'synth_filter', [-2, 0])
  store.duplicateSection(1) // copies its ramps

  const saved = store.toSongDoc().arrangement
  expect(saved.map((s) => s.automation)).toStrictEqual([
    { master_filter: [0, 0.8] },
    { master_filter: [0.8, 0], synth_filter: [-2, 0] },
    { master_filter: [0.8, 0], synth_filter: [-2, 0] },
    undefined // a section without automation saves as before
  ])
  const reopened = new SongStore({ ...song, arrangement: saved })
  expect(reopened.arrangement[1]?.automation).toStrictEqual(saved[1]?.automation)

  store.clearLane('master_filter')
  expect(store.arrangement.map((s) => s.automation)).toStrictEqual([
    undefined,
    { synth_filter: [-2, 0] },
    { synth_filter: [-2, 0] },
    undefined
  ])
  store.undo()
  expect(store.arrangement[0]?.automation).toStrictEqual({ master_filter: [0, 0.8] })
  store.setRamp(1, 'synth_filter', null)
  expect(store.arrangement[1]?.automation).toStrictEqual({ master_filter: [0.8, 0] })
})

test("writing a track's hits keeps each step's settings, and undoes as one step", () => {
  const store = new SongStore(song)
  store.setStep(0, 'rim', 3, { accent: true, velocity: 0.5 })

  store.setHits(0, 'rim', [true, false, false, true])
  expect(store.drums.patterns[0]?.rim.map((s) => s.on).slice(0, 5)).toStrictEqual([
    true,
    false,
    false,
    true,
    false
  ])
  expect(store.drums.patterns[0]?.rim[3]).toStrictEqual({
    ...STEP,
    accent: true,
    on: true,
    velocity: 0.5
  })

  store.undo()
  expect(store.drums.patterns[0]?.rim.filter((s) => s.on)).toHaveLength(0)
})

test('choosing a kit resets voice tweaks, and undoes as one step', () => {
  const drums = { bpm: 140, patterns: [], voices: { kick: { tune: 5 } }, volume: 0.5 }
  const store = new SongStore({ ...song, drums })
  expect(store.drums.voices.kick).toStrictEqual({ decay: 1, tune: 5 })

  store.setKit('808')
  expect(store.drums.kit).toBe('808')
  expect(store.drums.voices.kick).toStrictEqual({ decay: 1, tune: 0 })

  store.undo()
  expect(store.drums.kit).toBe('classic')
  expect(store.drums.voices.kick.tune).toBe(5)
})

test("a saved kit replaces every track's tweaks, as one undo step", () => {
  const drums = { bpm: 140, patterns: [], voices: { kick: { tune: 5 } }, volume: 0.5 }
  const store = new SongStore({ ...song, drums })

  store.setKit('trap', { snare: { decay: 0.5, sound: '909-snare' } })
  expect(store.drums.kit).toBe('trap')
  expect(store.drums.voices.kick).toStrictEqual({ decay: 1, tune: 0 })
  expect(store.drums.voices.snare).toStrictEqual({ decay: 0.5, sound: '909-snare', tune: 0 })

  store.undo()
  expect(store.drums.kit).toBe('classic')
  expect(store.drums.voices.kick.tune).toBe(5)
  expect(store.drums.voices.snare.sound).toBe(undefined)
})

test("a track's picked sound saves with the song; the kit's own sound, or a new kit, drops it", () => {
  const store = new SongStore({
    ...song,
    drums: { bpm: 140, kit: '808', patterns: [], volume: 0.5 }
  })
  // Songs saved before the percussion tracks load them empty.
  expect(store.drums.patterns[0]?.cowbell.every((s) => !s.on)).toBe(true)

  store.setSound('snare', '909-snare')
  store.setVoice('snare', { tune: 3 })
  expect(store.toSongDoc().drums?.voices?.snare).toStrictEqual({
    decay: 1,
    sound: '909-snare',
    tune: 3
  })

  store.setSound('snare', '808-snare')
  expect(store.toSongDoc().drums?.voices?.snare).toStrictEqual({ decay: 1, tune: 3 })

  store.setSound('cowbell', 'lofi-cowbell')
  store.setKit('909') // a new kit gives every track its own sound again
  expect(store.drums.voices.cowbell).toStrictEqual({ decay: 1, tune: 0 })

  store.undo()
  expect(store.drums.voices.cowbell.sound).toBe('lofi-cowbell')
})

test('a slider drag is one undo step; a discrete edit after it is another', () => {
  const store = new SongStore(song)

  for (const cutoff of [400, 500, 600]) store.setParam('filter_cutoff', cutoff)
  store.setDrums({ bpm: 150 })
  store.deleteLoop(2)

  store.undo() // the deleted loop comes back
  expect(store.loops[2]).toStrictEqual(loop(2))
  store.undo() // the drag and the tempo change, made in one gesture window
  expect(store.synth.filter_cutoff).toBe(300)
  expect(store.drums.bpm).toBe(140)
})

test('unchanged loops keep their identity when another pad changes', () => {
  const store = new SongStore(song)
  const before = store.loops[2]

  store.setLoop(loop(0, 64))

  expect(store.loops[2]).toBe(before)
  expect(store.loops[0]?.events[0]?.midi).toBe(64)
})

test('arrangement sections add, move, duplicate and rename with stable ids', () => {
  const store = new SongStore(song)
  store.addSection() // copies the last section, unnamed
  store.updateSection(1, { name: 'Outro' })
  const outro = store.arrangement[1]?.id

  store.moveSection(1, -1)
  expect(store.arrangement.map((s) => s.name)).toStrictEqual(['Outro', 'Drop'])
  store.duplicateSection(0)
  expect(store.arrangement.map((s) => s.name)).toStrictEqual(['Outro', 'Outro', 'Drop'])
  expect(new Set(store.arrangement.map((s) => s.id)).size).toBe(3)

  store.updateSection(2, { name: 'Drop 2' })
  expect(store.arrangement[0]?.id).not.toBe(undefined)
  expect(outro).not.toBe(undefined)

  store.undo()
  expect(store.arrangement[2]?.name).toBe('Drop')
  expect(store.toSongDoc().arrangement.every((s) => !('id' in s))).toBe(true)
})

test('replace swaps in a whole song, with no history and no change reported', () => {
  const onchange = vi.fn()
  const store = new SongStore(null, onchange)
  store.setDrums({ bpm: 90 })
  store.setLoop(loop(5))
  onchange.mockClear()

  store.replace(song)

  expect(onchange).not.toHaveBeenCalled()
  expect(store.canUndo).toBe(false)
  expect(store.synth).toStrictEqual({ filter_cutoff: 300 })
  expect(store.drums.bpm).toBe(140)
  expect(store.loops[5]).toBe(null)
  expect(store.loops[2]).toStrictEqual(loop(2))
  expect(store.toSongDoc().arrangement).toStrictEqual(song.arrangement)

  // Edits after it undo back to the replaced song, not before it.
  store.setDrums({ bpm: 100 })
  expect(onchange).toHaveBeenCalled()
  store.undo()
  expect(store.drums.bpm).toBe(140)
  expect(store.canUndo).toBe(false)
})

test('changing an LFO target rescales its depth, as one undo step', () => {
  const store = new SongStore({ ...song, synth: { lfo1_depth: 1, lfo2_depth: 10 } })

  store.setLfoTarget(1, 'pitch')
  expect(store.synth).toStrictEqual({ lfo1_depth: 25, lfo1_target: 'pitch', lfo2_depth: 10 })
  store.setLfoTarget(2, 'amp') // from pitch (its default): 10 of 100 cents
  expect(store.synth).toMatchObject({ lfo2_depth: 0.1, lfo2_target: 'amp' })

  store.undo()
  expect(store.synth).toStrictEqual({ lfo1_depth: 25, lfo1_target: 'pitch', lfo2_depth: 10 })
  store.undo()
  expect(store.toSongDoc().synth).toStrictEqual({ lfo1_depth: 1, lfo2_depth: 10 })
})

test("a pad's own sound changes without touching its notes or the keyboard's", () => {
  const store = new SongStore(song)
  const before = store.loops[2]

  store.setParam('filter_cutoff', 500, 2)
  store.setParams({ ...store.synth, osc1_wave: 'square', volume: 0.2 } as never, 2)
  store.setLfoTarget(1, 'pitch', 2)

  expect(store.loops[2]?.events).toBe(before?.events) // a playing pad keeps going
  expect(store.loops[2]?.params).toStrictEqual({
    filter_cutoff: 300, // from the settings setParams was given
    lfo1_depth: 0,
    lfo1_target: 'pitch',
    osc1_wave: 'square'
  })
  expect(store.synth).toStrictEqual({ filter_cutoff: 300 })
  store.setParam('filter_cutoff', 700, 5) // empty pad: nothing to change
  expect(store.loops[5]).toBe(null)

  store.undo()
  store.undo()
  expect(store.loops[2]?.params).toStrictEqual({ filter_cutoff: 500, osc1_wave: 'sine' })
})

test("each pad's pan is its own, saves with the song, and a drag undoes as one step", () => {
  const store = new SongStore(song)
  store.setParam('pan', -0.2, 2)
  store.setParam('pan', -0.4, 2)

  expect(store.soundOf(2).pan).toBe(-0.4)
  expect(store.synth.pan).toBe(undefined) // the keyboard stays where it was
  expect(new SongStore(store.toSongDoc()).soundOf(2).pan).toBe(-0.4)
  store.undo()
  expect(store.soundOf(2).pan).toBe(undefined)
})

test("each pad's volume is its own, saves with the song, and a drag undoes as one step", () => {
  const store = new SongStore(song)
  const notes = store.loops[2]?.events
  store.setParam('level', 0.8, 2)
  store.setParam('level', 0.5, 2)

  expect(store.soundOf(2).level).toBe(0.5)
  expect(store.loops[2]?.events).toBe(notes) // the same notes, so it plays on
  expect(store.synth.level).toBe(undefined) // the keyboard stays as loud as it was
  expect(new SongStore(store.toSongDoc()).soundOf(2).level).toBe(0.5)
  store.undo()
  expect(store.soundOf(2).level).toBe(undefined)
})

test('chord and arp settings load with defaults filled in, save, and undo one at a time', () => {
  const store = new SongStore({ ...song, performance: { chord: 'min' } })
  expect(store.performance).toStrictEqual({ arp: 'off', arp_rate: '1/16', chord: 'min' })

  store.setPerformance({ arp: 'updown' })
  store.setPerformance({ arp_rate: '1/8t' })
  expect(store.toSongDoc().performance).toStrictEqual({
    arp: 'updown',
    arp_rate: '1/8t',
    chord: 'min'
  })

  store.undo()
  expect(store.performance.arp_rate).toBe('1/16')
  expect(store.performance.arp).toBe('updown')
  store.undo()
  expect(store.toSongDoc().performance).toStrictEqual({ chord: 'min' })

  store.replace(song)
  expect(store.performance.chord).toBe('off')
})

test('effects load with defaults filled in, save only what was set, and a drag undoes as one step', () => {
  const store = new SongStore({ ...song, effects: { delay_time: '1/4' } })
  expect(store.effects).toMatchObject({ delay_time: '1/4', synth_delay: 0, synth_reverb: 0 })

  for (const send of [0.2, 0.4, 0.5]) store.setEffects({ synth_reverb: send })
  expect(store.toSongDoc().effects).toStrictEqual({ delay_time: '1/4', synth_reverb: 0.5 })

  store.undo()
  expect(store.toSongDoc().effects).toStrictEqual({ delay_time: '1/4' })
  expect(new SongStore(song).toSongDoc().effects).toBe(null)
})

test('a read-only store refuses every edit and reports no change', () => {
  const onchange = vi.fn()
  const store = new SongStore(song, onchange, { readOnly: true })
  store.setParam('filter_cutoff', 900)
  store.setStep(0, 'kick', 1, { on: true })
  store.setLoop(loop(5))
  store.addSection()
  store.setEffects({ synth_reverb: 0.5 })
  store.setPadStart(0, 2, 2)

  expect(store.toSongDoc()).toStrictEqual(new SongStore(song).toSongDoc())
  expect(store.canUndo).toBe(false)
  expect(onchange).not.toHaveBeenCalled()
})

test("a section's own tempo saves with it; cleared, the section follows the song tempo again", () => {
  const store = new SongStore({
    ...song,
    arrangement: [...song.arrangement, { bars: 4, bpm: 70, drums: false, pads: [], pattern: 0 }]
  })
  expect(store.arrangement.map((s) => s.bpm)).toStrictEqual([undefined, 70])

  store.updateSection(0, { bpm: 90 })
  store.updateSection(1, { bpm: null })

  expect(store.toSongDoc().arrangement.map((s) => s.bpm)).toStrictEqual([90, undefined])
  store.undo()
  expect(store.toSongDoc().arrangement.map((s) => s.bpm)).toStrictEqual([90, 70])
})

test('a run of taps is one undo step, however slow; the next run is another', () => {
  vi.useFakeTimers()
  const store = new SongStore(null, vi.fn())
  store.tapTempo(90, true)
  for (const bpm of [92, 91]) {
    vi.advanceTimersByTime(700) // longer than a slider drag's undo step
    store.tapTempo(bpm, false)
  }
  vi.advanceTimersByTime(3000)
  store.tapTempo(140, true)

  expect(store.drums.bpm).toBe(140)
  store.undo()
  expect(store.drums.bpm).toBe(91)
  store.undo()
  expect(store.drums.bpm).toBe(110)
  vi.useRealTimers()
})

test('a pad set to play once keeps its notes and sound, saves the setting and undoes it', () => {
  const store = new SongStore(song, vi.fn())
  store.setLoopOnce(2, true)
  expect(store.loops[2]).toStrictEqual({ ...loop(2), once: true })
  expect(store.toSongDoc().loops[0]?.once).toBe(true)

  store.setLoopOnce(2, false)
  expect(store.toSongDoc().loops[0]).toStrictEqual(loop(2)) // looping again: nothing saved
  store.undo()
  expect(store.loops[2]?.once).toBe(true)
  store.setLoopOnce(5, true) // an empty pad: nothing to change
  expect(store.loops[5]).toBe(null)
})

test("a section's fill is saved only when it's on, and undoes as one step", () => {
  const store = new SongStore(song, vi.fn())
  store.updateSection(0, { fill: true })
  expect(store.toSongDoc().arrangement[0]?.fill).toBe(true)

  store.updateSection(0, { fill: false })
  expect(store.toSongDoc().arrangement[0]).not.toHaveProperty('fill')
  store.undo()
  expect(store.arrangement[0]?.fill).toBe(true)
})

test("a section's fill survives loading, duplicating and moving the section", () => {
  const withFill: SongDoc = {
    ...song,
    arrangement: [{ bars: 8, drums: true, fill: true, name: 'Drop', pads: [2], pattern: 1 }]
  }
  const store = new SongStore(withFill, vi.fn())
  expect(store.arrangement[0]?.fill).toBe(true)
  expect(store.toSongDoc().arrangement).toStrictEqual(withFill.arrangement)

  store.duplicateSection(0)
  store.moveSection(1, -1)
  expect(store.arrangement.map((s) => s.fill)).toStrictEqual([true, true])
})

test("a pattern's fill is the pattern until it's edited, then its own, and Reset follows again", () => {
  const store = new SongStore(song, vi.fn())
  const fill = fillOf(0)
  expect(store.drumPattern(fill)).toStrictEqual(store.drums.patterns[0])
  expect(store.toSongDoc().drums).not.toHaveProperty('fills')

  // The first edit copies the pattern, then changes only that step.
  store.setStep(fill, 'snare', 12, { on: true })
  expect(store.drums.customFills).toStrictEqual([true, ...Array<boolean>(7).fill(false)])
  expect(store.drumPattern(fill)?.kick).toStrictEqual(store.drums.patterns[0]?.kick)
  expect(store.drumPattern(fill)?.snare[12]?.on).toBe(true)
  expect(store.drums.patterns[0]?.snare[12]?.on).toBe(false) // the pattern is untouched
  const saved = store.toSongDoc().drums
  expect(saved?.fills?.[0]?.snare?.[12]).toBe(true)
  expect(saved?.fills?.slice(1)).toStrictEqual(Array<null>(7).fill(null))

  // Edited on its own from now: a change to the pattern no longer reaches it.
  store.setStep(0, 'chat', 3, { on: true })
  expect(store.drumPattern(fill)?.chat[3]?.on).toBe(false)

  store.resetFill(0)
  expect(store.drums.customFills[0]).toBe(false)
  expect(store.drumPattern(fill)).toStrictEqual(store.drums.patterns[0])
  store.undo()
  expect(store.drumPattern(fill)?.snare[12]?.on).toBe(true)
})

test("a saved fill loads on its pattern's grid, with its own track lengths", () => {
  const withFills: SongDoc = {
    ...song,
    drums: {
      bpm: 120,
      fillLengths: [{ snare: 6 }],
      fills: [{ snare: [false, false, false, false, true] }],
      patterns: [{ kick: [true] }],
      volume: 0.5
    }
  }
  const store = new SongStore(withFills, vi.fn())
  expect(store.drumPattern(fillOf(0))?.snare).toHaveLength(STEPS)
  expect(store.drumPattern(fillOf(0))?.snare[4]?.on).toBe(true)
  expect(store.drumLengths(fillOf(0))).toStrictEqual({ snare: 6 })
  expect(store.toSongDoc().drums?.fillLengths?.[0]).toStrictEqual({ snare: 6 })
  // The other patterns' fills follow them.
  expect(store.drums.customFills).toStrictEqual([true, ...Array<boolean>(7).fill(false)])
})

test('a longer pattern repeats its bars and a shorter one drops them; bars save and undo, and the fill follows the last bar', () => {
  const store = new SongStore(song, vi.fn())
  store.setLength(0, 'chat', 12)
  store.setBars(0, 3)
  const kick = store.drums.patterns[0]?.kick
  expect(kick).toHaveLength(48)
  expect(kick?.filter((s) => s.on).length).toBe(3) // the song's downbeat, in every bar
  expect(kick?.[32]?.on).toBe(true)

  store.setStep(0, 'snare', 44, { on: true }) // bar 3, beat 4
  const fill = store.drumPattern(fillOf(0))
  expect(fill?.snare).toHaveLength(16)
  expect(fill?.snare[12]?.on).toBe(true) // the last bar's snare
  expect(store.drumLengths(fillOf(0))).toStrictEqual({ chat: 12 })

  const saved = store.toSongDoc().drums
  expect(saved?.bars).toStrictEqual([3, ...Array<number>(7).fill(1)])
  expect(saved?.grids).toBe(undefined) // still 16ths
  const reopened = new SongStore({ ...song, drums: saved ?? null })
  expect(reopened.drums.patterns[0]?.snare[44]?.on).toBe(true)
  expect(reopened.drumBars(0)).toBe(3)

  // Down to one bar: bar 3's snare goes, and a length past the end with it.
  store.setLength(0, 'chat', 20)
  store.setBars(0, 1)
  expect(store.drums.patterns[0]?.snare.some((s) => s.on)).toBe(false)
  expect(store.drums.lengths[0]).toStrictEqual({})
  expect(store.toSongDoc().drums).not.toHaveProperty('bars')
  store.undo()
  expect(store.drumBars(0)).toBe(3)
  expect(store.drums.lengths[0]).toStrictEqual({ chat: 20 })
})

test('a loop bend saves, reloads and follows undo/redo; read-only songs refuse its edit', () => {
  const bend = { in: { duration: 0.25, semitones: -2 }, out: { duration: 1, semitones: 12 } }
  const bent: Loop = {
    ...loop(2),
    events: [
      { bend, midi: 60, on: true, t: 0 },
      { midi: 60, on: false, t: 1 }
    ]
  }
  const store = new SongStore(song, vi.fn())
  store.setLoop(bent)
  expect(new SongStore(store.toSongDoc()).loops[2]).toStrictEqual(bent)
  store.undo()
  expect(store.loops[2]).toStrictEqual(loop(2))
  store.redo()
  expect(store.loops[2]).toStrictEqual(bent)
  const readonly = new SongStore(store.toSongDoc(), vi.fn(), { readOnly: true })
  readonly.setLoop(loop(2, 72))
  readonly.undo()
  expect(readonly.toSongDoc().loops).toStrictEqual([bent])
  expect(readonly.canUndo).toBe(false)
})

test('pad starts persist, undo independently, and copy with sections without sharing edits', () => {
  const store = new SongStore({ ...song, loops: [{ ...loop(2), length: 8 }] })
  store.setPadStart(0, 2, 3)
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 2: 3 })
  const saved = store.toSongDoc()
  expect(new SongStore(saved).toSongDoc().arrangement).toStrictEqual(saved.arrangement)
  store.setPadStart(0, 2, 1)
  expect(store.toSongDoc().arrangement[0]).not.toHaveProperty('padStarts')
  store.undo()
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 2: 3 })
  store.undo()
  expect(store.arrangement[0]).not.toHaveProperty('padStarts')
  store.redo()
  store.addSection()
  store.duplicateSection(0)
  store.moveSection(2, -2)
  expect(store.arrangement.map((s) => s.padStarts)).toStrictEqual([{ 2: 3 }, { 2: 3 }, { 2: 3 }])
  store.setPadStart(0, 2, 2)
  expect(store.arrangement.map((s) => s.padStarts)).toStrictEqual([{ 2: 2 }, { 2: 3 }, { 2: 3 }])
})

test('pad starts clamp to actual loop bars and reject invalid slots and nonfinite bars', () => {
  const store = new SongStore({
    ...song,
    loops: [
      { ...loop(2), length: 8 },
      { ...loop(3), bpm: null, length: 7 }
    ]
  })
  store.setPadStart(0, 2, 99)
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 2: 4 })
  store.setPadStart(0, 3, 99)
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 2: 4, 3: 5 })
  store.setPadStart(0, 2, 2.9)
  expect(store.arrangement[0]?.padStarts?.[2]).toBe(2)
  for (const slot of [-1, 8, 2.5, NaN]) store.setPadStart(0, slot, 3)
  for (const bar of [NaN, Infinity, -Infinity]) store.setPadStart(0, 2, bar)
  store.setPadStart(0, 1, 3)
  store.setPadStart(-1, 2, 3)
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 2: 2, 3: 5 })
  store.setPadStart(0, 2, -2)
  expect(store.arrangement[0]?.padStarts).toStrictEqual({ 3: 5 })
  store.setPadStart(0, 3, 0)
  expect(store.toSongDoc().arrangement[0]).not.toHaveProperty('padStarts')
})

test('read-only songs refuse pad start changes and clearing overrides', () => {
  const onchange = vi.fn()
  const store = new SongStore(
    {
      ...song,
      arrangement: [{ bars: 8, drums: true, pads: [2], padStarts: { 2: 3 }, pattern: 1 }],
      loops: [{ ...loop(2), length: 8 }]
    },
    onchange,
    { readOnly: true }
  )
  store.setPadStart(0, 2, 2)
  store.setPadStart(0, 2, 1)
  expect(store.toSongDoc().arrangement[0]?.padStarts).toStrictEqual({ 2: 3 })
  expect(store.canUndo).toBe(false)
  expect(onchange).not.toHaveBeenCalled()
})

test('3/4 drops each bar’s last beat and 4/4 adds an empty one, fills and grids too, as one undo step', () => {
  const store = new SongStore({
    ...song,
    drums: {
      bars: [2],
      bpm: 140,
      fills: [{ snare: [true, ...Array<boolean>(14).fill(false), true] }],
      grids: [16, 24],
      lengths: [{ chat: 28, clap: 5 }],
      // Hits on each bar's first and last steps, and on beat 2 of bar 2.
      patterns: [
        { kick: Array.from({ length: 32 }, (_, i) => [0, 15, 16, 20, 31].includes(i)) },
        { chat: Array.from({ length: 24 }, (_, i) => i === 17 || i === 18) }
      ],
      volume: 0.5
    }
  })
  const hits = (ref: number, track: 'chat' | 'kick' | 'snare') =>
    store.drumPattern(ref)?.[track].flatMap((s, i) => (s.on ? [i] : []))
  const before = store.toSongDoc()

  store.setBeatsPerBar(3)
  expect(store.drums.beatsPerBar).toBe(3)
  expect(store.drums.patterns[0]?.kick).toHaveLength(24)
  expect(hits(0, 'kick')).toStrictEqual([0, 12, 16])
  expect(store.drums.lengths[0]).toStrictEqual({ clap: 5 })
  expect(store.drums.patterns[1]?.chat).toHaveLength(18)
  expect(hits(1, 'chat')).toStrictEqual([17])
  expect(store.drumPattern(fillOf(0))?.snare).toHaveLength(12)
  expect(hits(fillOf(0), 'snare')).toStrictEqual([0])
  expect(store.drums.customFills[1]).toBe(false)

  // It saves, passes validation and loads back the same.
  const saved = songSchema.parse({ ...store.toSongDoc(), name: 'Waltz' })
  expect(saved.drums?.beatsPerBar).toBe(3)
  expect(saved.drums?.grids?.slice(0, 2)).toStrictEqual([16, 24])
  expect(new SongStore(saved).drums).toStrictEqual(store.drums)
  // A row too long for a 3/4 bar doesn't.
  expect(
    songSchema.safeParse({ ...before, drums: { ...before.drums, beatsPerBar: 3 }, name: 'Long' })
      .success
  ).toBe(false)

  store.undo()
  expect(store.toSongDoc()).toStrictEqual(before)
  store.redo()
  store.setBeatsPerBar(4)
  expect(store.drums.patterns[0]?.kick).toHaveLength(32)
  expect(hits(0, 'kick')).toStrictEqual([0, 16, 20])
  expect(store.toSongDoc().drums).not.toHaveProperty('beatsPerBar')
})

test('the default groove becomes a waltz in 3/4, and back', () => {
  const store = new SongStore()
  store.setBeatsPerBar(3)
  expect(store.drums.patterns[0]).toStrictEqual(DEFAULT_WALTZ)
  store.setGrid(1, 12)
  expect(store.drums.patterns[1]?.kick).toHaveLength(9)
  store.setBeatsPerBar(4)
  expect(store.drums.patterns[0]).toStrictEqual(DEFAULT_PATTERN)
  expect(store.drums.patterns[1]?.kick).toHaveLength(12)
})

test('unison settings round trip independently on keyboard and pads', () => {
  const store = new SongStore(song)
  store.setParam('unison_count', 7)
  store.setParam('unison_count', 3, 2)
  store.setParam('unison_width', 0.75, 2)
  store.setParam('unison_detune', 24, 2)
  const saved = { ...store.toSongDoc(), name: 'Unison' }
  const parsed = songSchema.parse(saved)
  expect(parsed.synth?.unison_count).toBe(7)
  expect(parsed.loops?.[0]?.params).toMatchObject({
    unison_count: 3,
    unison_detune: 24,
    unison_width: 0.75
  })
  for (const invalid of [
    { unison_count: 0 },
    { unison_count: 8 },
    { unison_count: 2.5 },
    { unison_detune: 51 },
    { unison_width: -1 }
  ]) {
    expect(songSchema.safeParse({ ...saved, synth: invalid }).success).toBe(false)
  }
  store.undo()
  expect(store.loops[2]?.params.unison_detune).toBeUndefined()
})

test('vowels persist in presets and song pads, including a reversible LFO assignment', () => {
  const store = new SongStore(song)
  store.setParam('formant_a', 'Oo', 2)
  store.setParam('formant_b', 'Eh', 2)
  store.setParam('formant_morph', 0.3, 2)
  store.setParam('formant_mix', 0.85, 2)
  store.setLfoTarget(2, 'morph', 2)
  const saved = { ...store.toSongDoc(), name: 'Voice' }
  const parsed = songSchema.parse(saved)
  const params = parsed.loops[0]?.params
  expect(params).toMatchObject({
    formant_a: 'Oo',
    formant_b: 'Eh',
    formant_mix: 0.85,
    formant_morph: 0.3,
    lfo2_target: 'morph'
  })
  expect(presetSchema.parse({ name: 'Voice', params }).params).toEqual(params)
  expect(new SongStore(saved).loops[2]?.params).toEqual(params)
  store.undo()
  expect(store.loops[2]?.params.lfo2_target).toBeUndefined()
  for (const invalid of [
    { formant_a: 'X' },
    { formant_b: 'Y' },
    { formant_morph: 1.1 },
    { formant_mix: -1 }
  ])
    expect(presetSchema.safeParse({ name: 'bad', params: invalid }).success).toBe(false)
})

test('shared song and preset keep independent drift on keyboard and pad', () => {
  const store = new SongStore(song)
  store.setParam('unison_drift', 4)
  store.setParam('unison_drift', 6.5, 2)
  const saved = { ...store.toSongDoc(), name: 'Choir' }
  const parsed = songSchema.parse(saved)
  const copy = new SongStore(parsed, vi.fn(), { readOnly: true })
  expect(copy.synth.unison_drift).toBe(4)
  expect(copy.loops[2]?.params.unison_drift).toBe(6.5)
  expect(
    presetSchema.parse({ name: 'Choir', params: copy.loops[2]?.params }).params.unison_drift
  ).toBe(6.5)
  for (const unison_drift of [-1, 16])
    expect(presetSchema.safeParse({ name: 'Choir', params: { unison_drift } }).success).toBe(false)
  store.undo()
  expect(store.loops[2]?.params.unison_drift).toBeUndefined()
})

test('bow articulation on a pad survives sharing, undo and redo', () => {
  const store = new SongStore(song, vi.fn())
  store.setParam('sound_mode', 'bow', 2)
  store.setParam('bow_articulation', 'tremolo', 2)
  const doc = store.toSongDoc()
  expect(new SongStore(doc, vi.fn()).toSongDoc().loops[0]?.params).toMatchObject({
    sound_mode: 'bow',
    bow_articulation: 'tremolo'
  })
  store.undo()
  expect(store.toSongDoc().loops[0]?.params?.bow_articulation).not.toBe('tremolo')
  store.redo()
  expect(store.toSongDoc().loops[0]?.params?.bow_articulation).toBe('tremolo')
})
