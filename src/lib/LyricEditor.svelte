<script lang="ts">
  import { onDestroy, onMount } from 'svelte'

  import type { Note } from './synth/notes.js'
  import type { Lyrics, LyricSyllable } from './types.js'

  import { getContext } from './audio.js'
  import { effects } from './effects.js'
  import { lyricSyllables } from './vocals/alignment.js'
  import { voiceOf, type VoiceSettings } from './vocals/characters.js'
  import { divide, laneWords, movePart, pronunciation, replaceParts } from './vocals/lane.js'
  import { convertLyrics } from './vocals/lyrics.js'
  import { createSpeaker } from './vocals/speaker.js'
  let {
    change,
    index,
    label,
    lyrics,
    notes,
    sound
  }: {
    change: (notes: Note[], parts: LyricSyllable[], index: number) => void
    index: number
    label: (midi: number) => string
    lyrics: Lyrics
    notes: Note[]
    sound: Partial<VoiceSettings>
  } = $props()
  const parts = $derived(laneWords(lyrics))
  const part = $derived(parts[index])
  const group = $derived(parts.filter((s) => s.word === part?.word && !s.pause))
  const word = $derived(
    (lyrics.text.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|[0-9]/gu) ?? [])[part?.word ?? -1]
  )
  const first = $derived(parts.findIndex((s) => s.word === part?.word))
  let phones = $derived(pronunciation(group))
  let cut = $state(1)
  let message = $state('')
  let speaking = $state(false)
  const speaker = createSpeaker(
    getContext,
    () => effects.channel('synth'),
    (on) => (speaking = on)
  )
  onDestroy(() => speaker.stop())
  onMount(() => {
    const stop = () => speaker.stop()
    window.addEventListener('beatbox:transport', stop)
    return () => window.removeEventListener('beatbox:transport', stop)
  })
  const style =
    'rounded border border-zinc-600 bg-zinc-800 px-2 py-1.5 text-xs text-zinc-100 disabled:opacity-40'
  function edit(run: () => void) {
    message = ''
    try {
      run()
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not edit lyrics'
    }
  }
  function join() {
    const a = parts[index],
      b = parts[index + 1]
    if (!a || !b) return
    replace(index, 2, [
      {
        ...a,
        phonemes: [...a.phonemes, ...b.phonemes],
        text: a.text + (['—', '+'].includes(b.text) ? '' : b.text)
      }
    ])
  }
  async function pronounce(reset: boolean) {
    if (!word || !part) return
    const original = lyrics,
      selected = index
    message = ''
    try {
      if (!reset && !phones.trim()) throw new Error('Enter phonemes first')
      const converted = lyricSyllables(
        await convertLyrics(word, reset ? undefined : new Map([[0, phones]]))
      )
      if (original !== lyrics || selected !== index) return
      if (parts.slice(first, first + group.length).some((s) => s.pause))
        throw new Error('Remove the pause inside this word first')
      const id = part.word
      if (id !== undefined)
        replace(
          first,
          group.length,
          converted.map((s) => ({ ...s, word: id }))
        )
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not change pronunciation'
    }
  }
  function replace(start: number, count: number, insert: LyricSyllable[]) {
    const result = replaceParts(notes, parts, start, count, insert)
    change(result.notes, result.syllables, Math.min(start, result.syllables.length - 1))
  }
</script>

{#if part}
  <div id="lyric-edit" class="flex flex-wrap items-center gap-2 rounded bg-zinc-900 p-2 text-xs">
    <label
      >Move {part.text}
      <select
        id="lyric-target"
        class={style}
        value={notes.find((n) => n.syllable === index)?.id ?? -1}
        onchange={(e) =>
          edit(() =>
            change(
              movePart(
                notes,
                index,
                Number(e.target instanceof HTMLSelectElement ? e.target.value : -1)
              ),
              parts,
              index
            )
          )}
      >
        <option value={-1} disabled>Choose note</option>
        {#each notes.toSorted((a, b) => a.start - b.start) as n (n.id)}
          <option value={n.id}
            >{label(n.midi)} · beat {+(n.start + 1).toFixed(2)}
            {parts[n.syllable ?? -1]?.text ?? ''}</option
          >
        {/each}
      </select></label
    >
    {#if part.pause}
      <button class={style} onclick={() => edit(() => replace(index, 1, []))}
        >Remove {part.pause}</button
      >
    {:else}
      {#if part.phonemes.length > 1}
        <label
          >Split after <select class={style} bind:value={cut}>
            {#each part.phonemes.slice(0, -1) as sound, i (i)}<option value={i + 1}
                >{i + 1} · {sound}</option
              >{/each}
          </select></label
        >
        <button
          class={style}
          onclick={() => edit(() => part && replace(index, 1, divide(part, cut, false)))}
          >Split</button
        >
      {/if}
      <button
        class={style}
        disabled={parts[index + 1]?.word !== part.word}
        onclick={() => edit(join)}>Join next</button
      >
      <button
        class={style}
        onclick={() => edit(() => part && replace(index, 1, divide(part, cut, true)))}
        >Hold vowel</button
      >
      {#each ['breath', 'rest'] as pause (pause)}
        <button
          class={style}
          onclick={() =>
            edit(() =>
              replace(index, 0, [
                {
                  pause: pause === 'rest' ? 'rest' : 'breath',
                  phonemes: ['HH'],
                  stress: 0,
                  text: pause
                }
              ])
            )}>Insert {pause}</button
        >
      {/each}
      {#if word}
        <div class="flex w-full flex-wrap items-center gap-2">
          <label class="flex flex-wrap items-center gap-2"
            >Pronounce “{word}”
            <input id="word-phones" class={style} maxlength="500" bind:value={phones} /></label
          >
          <button
            class={style}
            onclick={() => {
              message = ''
              if (speaking) speaker.stop()
              else if (word && phones.trim())
                void speaker
                  .speak(word, 0.7, phones, voiceOf(sound))
                  .catch(() => (message = 'Check the pronunciation and stress digits'))
            }}>{speaking ? 'Stop' : 'Preview word'}</button
          >
          <button class={style} onclick={() => void pronounce(false)}>Apply sounds</button>
          <button class={style} onclick={() => void pronounce(true)}>Reset word</button>
        </div>
      {/if}
    {/if}
    {#if message}<span role="alert" class="text-red-300">{message}</span>{/if}
  </div>
{/if}
