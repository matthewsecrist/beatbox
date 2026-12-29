<script lang="ts">
  import { enhance } from '$app/forms'
  import { afterNavigate } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import {
    Check,
    ChevronLeft,
    ChevronRight,
    Copy,
    ExternalLink,
    Eye,
    Heart,
    Link,
    Search,
    Trash2,
    Unlink
  } from '@lucide/svelte'
  import { untrack } from 'svelte'

  import type { PageProps } from './$types'

  // The user's songs: open one, share it (or stop sharing), and see how shared
  // songs are doing. "Shared" narrows the list to the songs with a live link. The
  // search, the tab and the page are in the address, so Back and reloading keep them.
  let { data, form }: PageProps = $props()
  let copied: null | string = $state(null)

  const { list, onlyShared } = $derived(data)

  // What's typed, which runs ahead of the results (`data.q`): searching waits for a
  // pause. Following a link or going back shows that address's search instead.
  let query = $state(untrack(() => data.q))
  let searchForm: HTMLFormElement | undefined = $state()
  let pause: ReturnType<typeof setTimeout> | undefined
  function onSearch() {
    clearTimeout(pause)
    pause = setTimeout(() => searchForm?.requestSubmit(), 250)
  }
  afterNavigate(({ type }) => {
    if (type === 'form') return
    clearTimeout(pause)
    query = data.q
  })

  // This page's address for a tab and page, keeping the search.
  function address(shared: boolean, page = 1): `/songs?${string}` {
    const params = [
      ...(data.q ? [`q=${encodeURIComponent(data.q)}`] : []),
      ...(shared ? ['shared=1'] : []),
      ...(page > 1 ? [`page=${page}`] : [])
    ]
    return `/songs?${params.join('&')}`
  }
  const shareUrl = (shareId: string) =>
    new URL(resolve('/s/[shareId]', { shareId }), page.url.origin).toString()
  const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const plural = (n: number, word: string) => (n === 1 ? word : word + 's')

  async function copy(shareId: string) {
    await navigator.clipboard.writeText(shareUrl(shareId))
    copied = shareId
    setTimeout(() => (copied = copied === shareId ? null : copied), 2000)
  }

  const tab = (on: boolean) => [
    'rounded-md px-3 py-1 text-sm font-medium transition',
    on ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
  ]
  const small =
    'flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-amber-400/60 hover:bg-zinc-800'
</script>

<svelte:head>
  <title>My songs · Beatbox</title>
</svelte:head>

<section
  id="my-songs"
  class="mx-auto max-w-4xl space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-3 text-zinc-100 shadow-2xl shadow-black/50 sm:p-6"
>
  <div class="flex flex-wrap items-center gap-3">
    <h1 class="mr-auto text-xs font-bold uppercase tracking-[0.2em] text-amber-400">My songs</h1>
    <div class="flex gap-1 rounded-lg bg-zinc-900 p-1" role="group" aria-label="Show">
      <a
        id="show-all"
        href={resolve(address(false))}
        aria-current={onlyShared ? undefined : 'true'}
        class={tab(!onlyShared)}
      >
        All ({list.total})
      </a>
      <a
        id="show-shared"
        href={resolve(address(true))}
        aria-current={onlyShared ? 'true' : undefined}
        class={tab(onlyShared)}
      >
        Shared ({list.shared})
      </a>
    </div>
  </div>

  <p class="text-sm text-zinc-400">
    Sharing a song makes a link anyone can open to listen to it. They can't change it. Stop sharing
    and the link stops working.
  </p>

  <form
    id="song-search-form"
    bind:this={searchForm}
    action={resolve('/songs')}
    role="search"
    class="relative"
    data-sveltekit-keepfocus
    data-sveltekit-noscroll
    data-sveltekit-replacestate
    onsubmit={() => clearTimeout(pause)}
  >
    <Search
      class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500"
    />
    <input
      id="song-search"
      name="q"
      type="search"
      maxlength="60"
      autocomplete="off"
      placeholder="Search your songs"
      aria-label="Search your songs"
      bind:value={query}
      oninput={onSearch}
      class="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pr-3 pl-9 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none sm:text-sm"
    />
    {#if onlyShared}<input type="hidden" name="shared" value="1" />{/if}
  </form>

  {#if form && 'error' in form}
    <p role="alert" class="text-sm text-red-300">{form.error}</p>
  {/if}

  <ul id="song-list" class="space-y-2">
    {#each list.songs as song (song.id)}
      <li
        id={'song-row-' + song.id}
        class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-zinc-800 bg-zinc-900/80 p-3"
      >
        <div class="mr-auto min-w-0">
          <a
            href={resolve('/songs/[id]', { id: song.id })}
            class="block truncate font-semibold text-zinc-100 hover:text-amber-300">{song.name}</a
          >
          <span class="text-xs text-zinc-500">Changed {when.format(song.updatedAt)}</span>
        </div>

        <span
          class="flex items-center gap-1 text-sm text-zinc-400"
          title="Visits by other people, once a day each"
        >
          <Eye class="size-4" />{song.views}<span class="sr-only">
            {plural(song.views, 'view')}</span
          >
        </span>
        <span class="flex items-center gap-1 text-sm text-zinc-400" title="Likes">
          <Heart class="size-4" />{song.likes}<span class="sr-only">
            {plural(song.likes, 'like')}</span
          >
        </span>

        {#if song.shareId}
          <div class="flex items-center gap-1.5">
            <button type="button" class={small} onclick={() => song.shareId && copy(song.shareId)}>
              {#if copied === song.shareId}<Check class="size-3.5" /> Copied{:else}<Copy
                  class="size-3.5"
                /> Copy link{/if}
            </button>
            <a
              class={small}
              href={resolve('/s/[shareId]', { shareId: song.shareId })}
              title="Open it the way others see it"
            >
              <ExternalLink class="size-3.5" /> Open
            </a>
            <form method="POST" action="?/unshare" use:enhance>
              <input type="hidden" name="id" value={song.id} />
              <button
                id={'unshare-' + song.id}
                type="submit"
                class={[small, 'hover:border-red-400/60 hover:text-red-300']}
              >
                <Unlink class="size-3.5" /> Stop sharing
              </button>
            </form>
          </div>
        {:else}
          <form method="POST" action="?/share" use:enhance>
            <input type="hidden" name="id" value={song.id} />
            <button
              id={'share-' + song.id}
              type="submit"
              class="flex items-center gap-1.5 rounded-md bg-amber-400 px-3 py-1 text-xs font-semibold text-zinc-900 transition hover:bg-amber-300"
            >
              <Link class="size-3.5" /> Share
            </button>
          </form>
        {/if}
        <form
          method="POST"
          action="?/delete"
          use:enhance={({ cancel }) => {
            if (!confirm(`Delete "${song.name}"? This can't be undone.`)) cancel()
          }}
        >
          <input type="hidden" name="id" value={song.id} />
          <button
            id={'delete-' + song.id}
            type="submit"
            title="Delete song"
            class={[small, 'hover:border-red-400/60 hover:text-red-300']}
          >
            <Trash2 class="size-3.5" /> Delete
          </button>
        </form>
      </li>
    {:else}
      <li
        class="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500"
      >
        {#if data.q}
          {onlyShared ? 'No shared songs' : 'No songs'} match “{data.q}”.
          <a
            id="clear-search"
            href={resolve(onlyShared ? '/songs?shared=1' : '/songs')}
            class="text-amber-300 hover:underline">Clear the search</a
          >
        {:else if onlyShared}
          None of your songs are shared yet. Press <span class="text-zinc-300">Share</span> on one to
          get its link.
        {:else}
          No saved songs yet. Make one and press <span class="text-zinc-300">Save</span>.
          <a href={resolve('/')} class="text-amber-300 hover:underline">Start a song</a>
        {/if}
      </li>
    {/each}
  </ul>

  {#if list.pages > 1}
    <nav id="song-pages" aria-label="Pages" class="flex items-center justify-center gap-3">
      {#if list.page > 1}
        <a id="previous-page" class={small} href={resolve(address(onlyShared, list.page - 1))}>
          <ChevronLeft class="size-3.5" /> Previous
        </a>
      {/if}
      <span class="text-sm text-zinc-400">Page {list.page} of {list.pages}</span>
      {#if list.page < list.pages}
        <a id="next-page" class={small} href={resolve(address(onlyShared, list.page + 1))}>
          Next <ChevronRight class="size-3.5" />
        </a>
      {/if}
    </nav>
  {/if}
</section>
