<script lang="ts">
  import { resolve } from '$app/paths'
  import { ChevronDown, FolderOpen, Search } from '@lucide/svelte'
  import { untrack } from 'svelte'

  import type { ExampleSummary, PresetSummary } from './types.js'

  import { SongList } from './song_list.svelte.js'
  import Tabs from './Tabs.svelte'

  // The song bar's Open menu: the user's songs, loaded as the menu opens and as it's
  // scrolled, and the examples. The search box searches both. Signed out, there are
  // only the examples.
  let {
    examples,
    openExample,
    openSong,
    signedIn
  }: {
    examples: ExampleSummary[]
    // The slug of the example that's open, if one is.
    openExample: null | string
    // The song that's open, if it's saved.
    openSong: null | PresetSummary
    signedIn: boolean
  } = $props()

  const list = new SongList()
  let open = $state(false)
  let tab: 'examples' | 'songs' = $state('songs')
  let query = $state('')
  const shownExamples = $derived(
    examples.filter((ex) => ex.name.toLowerCase().includes(query.trim().toLowerCase()))
  )

  // Loads the songs as the menu opens, and again if the song is saved (perhaps under a
  // new name) while it's open.
  $effect(() => {
    void openSong
    if (open && signedIn) untrack(() => void list.search(query))
  })

  // Searches once typing pauses.
  let pause: ReturnType<typeof setTimeout> | undefined
  // The end of the list: loads more as it comes near.
  function loadMore(end: HTMLElement) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void list.more()
      },
      { root: end.closest('ul'), rootMargin: '120px' }
    )
    observer.observe(end)
    return () => observer.disconnect()
  }

  function onSearch() {
    clearTimeout(pause)
    if (signedIn) pause = setTimeout(() => void list.search(query), 200)
  }

  const close = () => (open = false)
  const scroller = 'max-h-[min(20rem,calc(100dvh-16rem))] overflow-y-auto'
  const item = 'block truncate rounded-md px-3 py-2 text-sm transition hover:bg-zinc-800'
  const note = 'px-3 py-2 text-sm text-zinc-500'
</script>

{#snippet exampleList()}
  <ul id="open-examples" aria-label="Examples" class={scroller}>
    {#each shownExamples as ex (ex.slug)}
      <li>
        <a
          id={'open-example-' + ex.slug}
          href={resolve('/examples/[slug]', { slug: ex.slug })}
          onclick={close}
          class={[item, openExample === ex.slug ? 'text-amber-300' : 'text-zinc-200']}
        >
          {ex.name}
        </a>
      </li>
    {:else}
      <li class={note}>No examples match</li>
    {/each}
  </ul>
{/snippet}

<details id="song-menu" class="group relative shrink-0 max-sm:static sm:order-1" bind:open>
  <summary
    title="Open a song"
    class="flex cursor-pointer list-none items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-sm font-medium text-zinc-200 transition hover:border-amber-400/60 hover:bg-zinc-700 sm:px-3"
  >
    <FolderOpen class="size-4 sm:hidden" />
    <span class="max-sm:sr-only">Open</span>
    <ChevronDown class="size-4 transition group-open:rotate-180 max-sm:hidden" />
  </summary>
  <div
    class="absolute right-0 z-20 mt-2 w-72 space-y-2 rounded-lg border border-zinc-700 bg-zinc-900 p-2 shadow-xl shadow-black/60 max-sm:right-2"
  >
    <div class="relative">
      <Search
        class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-zinc-500"
      />
      <input
        id="open-search"
        type="search"
        maxlength="60"
        autocomplete="off"
        placeholder={signedIn ? 'Search songs' : 'Search examples'}
        aria-label={signedIn ? 'Search songs' : 'Search examples'}
        bind:value={query}
        oninput={onSearch}
        class="w-full rounded-md border border-zinc-700 bg-zinc-950 py-1.5 pr-2 pl-8 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none sm:text-sm"
      />
    </div>

    {#if signedIn}
      <Tabs
        id="open-tabs"
        label="What to open"
        tabs={[
          ['songs', 'Your songs'],
          ['examples', 'Examples']
        ]}
        bind:value={tab}
      >
        {#if tab === 'examples'}
          {@render exampleList()}
        {:else}
          <ul
            id="open-songs"
            aria-label="Your songs"
            aria-busy={list.status === 'loading'}
            class={scroller}
          >
            {#each list.songs as s (s.id)}
              <li>
                <a
                  id={'open-song-' + s.id}
                  href={resolve('/songs/[id]', { id: s.id })}
                  onclick={close}
                  class={[item, openSong?.id === s.id ? 'text-amber-300' : 'text-zinc-200']}
                >
                  {s.name}
                </a>
              </li>
            {/each}
            {#if list.status === 'loading'}
              <li class={note}>Loading…</li>
            {:else if list.status === 'failed'}
              <li class={note}>
                Couldn't load your songs.
                <button
                  id="retry-songs"
                  type="button"
                  class="cursor-pointer text-amber-300 hover:underline"
                  onclick={() => void list.retry()}>Try again</button
                >
              </li>
            {:else if list.next !== null}
              <li aria-hidden="true" class="h-px" {@attach loadMore}></li>
            {:else if list.songs.length === 0}
              <li class={note}>{query.trim() ? 'No songs match' : 'No saved songs yet'}</li>
            {/if}
          </ul>
          <a
            id="manage-songs"
            href={resolve('/songs')}
            onclick={close}
            class={[item, 'text-zinc-400']}>All my songs and sharing…</a
          >
        {/if}
      </Tabs>
    {:else}
      {@render exampleList()}
    {/if}
  </div>
</details>
