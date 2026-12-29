<script lang="ts">
  import type { UnsavedPrompt } from './types.js'

  // "You have unsaved changes": asks before anything that would leave or lose them.
  // Closing it any other way (Esc, a click outside) keeps editing.
  let {
    canSave,
    close,
    prompt,
    save,
    saving
  }: {
    canSave: boolean
    close: () => void
    prompt: UnsavedPrompt
    // Saves the song; false if it couldn't be.
    save: () => Promise<boolean>
    saving: boolean
  } = $props()

  function proceed() {
    const { proceed: go } = prompt
    close()
    go()
  }

  async function saveFirst() {
    const { proceed: go } = prompt
    const saved = await save()
    close()
    if (saved) go()
  }

  const button =
    'rounded-md px-3 py-1.5 text-sm font-medium transition active:scale-95 disabled:opacity-60'
</script>

<dialog
  id="unsaved-dialog"
  {@attach (node: HTMLDialogElement) => {
    node.showModal()
  }}
  oncancel={(e) => saving && e.preventDefault()}
  onclose={close}
  onclick={(e) => e.target === e.currentTarget && !saving && close()}
  aria-labelledby="unsaved-title"
  aria-describedby="unsaved-message"
  class="m-auto w-[min(28rem,92vw)] rounded-2xl border border-zinc-800 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/60 backdrop:bg-black/70"
>
  <div class="space-y-4 p-5">
    <h2 id="unsaved-title" class="text-lg font-semibold tracking-tight">
      You have unsaved changes
    </h2>
    <p id="unsaved-message" class="text-sm text-zinc-400">{prompt.message}</p>
    <div class="flex flex-wrap justify-end gap-2">
      <button
        id="unsaved-stay"
        type="button"
        disabled={saving}
        onclick={close}
        class={[button, 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700']}
      >
        Keep editing
      </button>
      <button
        id="unsaved-proceed"
        type="button"
        disabled={saving}
        onclick={proceed}
        class={[
          button,
          prompt.loses
            ? 'border border-red-400/40 text-red-300 hover:bg-red-400/10'
            : 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
        ]}
      >
        {prompt.action}
      </button>
      {#if canSave && prompt.saveAction}
        <button
          id="unsaved-save"
          type="button"
          disabled={saving}
          onclick={saveFirst}
          class={[button, 'bg-amber-400 font-semibold text-zinc-900 hover:bg-amber-300']}
        >
          {prompt.saveAction}
        </button>
      {/if}
    </div>
  </div>
</dialog>
