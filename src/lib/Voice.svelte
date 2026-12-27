<script lang="ts">
  import { Square, Volume2 } from '@lucide/svelte'
  import { onMount } from 'svelte'

  import type { Synth } from './synth/engine.js'
  import type { SynthParams, TransportDetail } from './types.js'

  import { getContext } from './audio.js'
  import { effects } from './effects.js'
  import { help } from './help.js'
  import Info from './Info.svelte'
  import { CHARACTERS, voiceOf, type VoiceSettings } from './vocals/characters.js'
  import { createSpeaker } from './vocals/speaker.js'
  import { MAX_SPEECH_CHARS } from './vocals/speech.js'

  // The synth editor's Voice tab: type words and hear them in a robotic voice. The
  // words are only a preview, not part of the song; the parent keeps `text` while
  // another tab is open. `level` is the synth's volume.
  let {
    apply,
    enabled,
    level,
    locked,
    sound,
    synth,
    text = $bindable()
  }: {
    apply: (voice: VoiceSettings) => void
    enabled: boolean
    level: number
    locked: boolean
    sound: SynthParams
    synth: null | Synth
    text: string
  } = $props()
  const current = $derived(voiceOf(sound))

  let speaking = $state(false)
  let status = $state('')
  const speaker = createSpeaker(
    getContext,
    () => synth?.speakThrough?.($state.snapshot(sound)) ?? effects.channel('synth'),
    (on) => {
      speaking = on
      if (!on) synth?.stopSpeech?.()
    }
  )

  // The song bar's Stop stops everything, this included.
  function onTransport({ detail }: CustomEvent<TransportDetail>) {
    if (!detail.play) speaker.stop()
  }

  function speak(voice = current, demo = false) {
    status = ''
    speaker
      .speak(
        demo ? 'hello robot' : text,
        enabled && sound.vocoder_mix ? 1 : level,
        undefined,
        voice,
        demo
      )
      .then(
        (spoke) => {
          if (!spoke) status = 'Type a word with letters or numbers'
        },
        () => (status = 'Could not generate speech')
      )
  }

  onMount(() => {
    window.addEventListener('beatbox:transport', onTransport)
    return () => {
      window.removeEventListener('beatbox:transport', onTransport)
      speaker.stop()
    }
  })
</script>

<section
  id="voice"
  class="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 shadow-inner shadow-black/40"
>
  <h3 class="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-amber-400">
    Robot voice<Info label="Robot voice" text={help('panel_voice') ?? ''} />
  </h3>
  <div class="flex flex-wrap gap-2" id="voice-presets">
    {#each Object.entries(CHARACTERS) as [name, voice] (name)}
      <button
        type="button"
        aria-pressed={JSON.stringify(current) === JSON.stringify(voice)}
        class="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm hover:border-amber-400 aria-pressed:border-amber-400 aria-pressed:text-amber-300"
        onclick={() => {
          if (!locked) apply(voice)
          speak(voice, true)
        }}>{name}</button
      >
    {/each}
  </div>
  <p class="text-xs text-zinc-400">
    {locked
      ? 'Select a voice to preview it.'
      : 'Select a voice to apply it and hear “hello robot”. Open a pad before switching to Voice to change its singer.'}
  </p>
  {#if sound.vocoder_mix}
    <p class="text-sm text-amber-200" role="status">
      {enabled
        ? 'Hold a chord and press Speak, or let Beatbox play a demo chord. On lyric pads, add overlapping notes to harmonize the words.'
        : 'Vocoder unavailable. Playing the original voice.'}
    </p>
  {/if}
  <form
    id="voice-form"
    class="flex flex-wrap items-center gap-2"
    onsubmit={(e) => {
      e.preventDefault()
      speak()
    }}
  >
    <input
      id="voice-text"
      type="text"
      aria-label="Words to speak"
      autocomplete="off"
      maxlength={MAX_SPEECH_CHARS}
      placeholder="Type something, like: hello, robot"
      bind:value={text}
      class="min-w-0 flex-1 basis-60 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition focus:border-amber-400 focus:outline-none"
    />
    <button
      id="voice-speak"
      type="submit"
      disabled={text.trim() === ''}
      class="flex items-center gap-1.5 rounded-md bg-amber-400 px-4 py-1.5 text-sm font-semibold text-zinc-900 shadow shadow-amber-400/20 transition hover:bg-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
    >
      <Volume2 class="size-4" />Speak
    </button>
    <button
      id="voice-stop"
      type="button"
      disabled={!speaking}
      onclick={() => speaker.stop()}
      class="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm font-medium text-zinc-200 transition hover:border-amber-400/60 hover:bg-zinc-700 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
    >
      <Square class="size-3.5" />Stop
    </button>
  </form>
  <p id="voice-status" class="text-xs text-zinc-400" aria-live="polite">{status}</p>
</section>
