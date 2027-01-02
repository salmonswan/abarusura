<script lang="ts">
  import { onMount } from 'svelte'
  import { loadAlbum, type Album } from '../albums-api'
  import { albumDate, kindLabel, photoAlt, thumbUrl } from '../gallery'
  import Highlights from './Highlights.svelte'
  import PageHeader from './PageHeader.svelte'
  import PhotoViewer from './PhotoViewer.svelte'

  let album = $state<Album | null>(null)
  let requestState = $state<'loading' | 'ready' | 'missing' | 'error'>('loading')
  let mounted = false
  let rawId: string | null = null
  let region: HTMLElement
  let viewing = $state<number | null>(null)
  let opener: HTMLButtonElement | undefined
  const thumbs: HTMLButtonElement[] = []

  function openViewer(index: number, button: HTMLButtonElement) {
    opener = button
    viewing = index
  }

  function focusIsVisible(button: HTMLButtonElement) {
    const { top, bottom, height } = button.getBoundingClientRect()
    const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
    const outline = 6 // Three pixels for the ring and three for its offset.
    const visible = Math.min(bottom, innerHeight - outline) - Math.max(top, headerBottom + outline, outline)
    return height > 0 && visible >= Math.min(height, 32)
  }

  function closeViewer(index: number) {
    viewing = null
    const thumbnail = thumbs[index]
    // A distant jump can leave the last thumbnail outside the viewport. Keep the original
    // scroll position and give focus back to the opener rather than an off-screen control.
    if (thumbnail && focusIsVisible(thumbnail)) thumbnail.focus({ preventScroll: true })
    else if (opener) opener.focus({ preventScroll: focusIsVisible(opener) })
  }

  const heading = $derived(
    requestState === 'ready' && album ? album.title : requestState === 'missing' ? 'Album not found' : 'Album',
  )

  async function refresh() {
    requestState = 'loading'
    try {
      const answer = await loadAlbum(rawId)
      if (!mounted) return
      album = answer
      requestState = answer === null ? 'missing' : 'ready'
    } catch {
      if (mounted) requestState = 'error'
    }
  }

  function retry() {
    region.focus()
    void refresh()
  }

  onMount(() => {
    mounted = true
    // The page is prerendered, so the id is read in the browser, not from the page URL at build time.
    rawId = new URLSearchParams(location.search).get('id')
    void refresh()
    return () => { mounted = false }
  })
</script>

<PageHeader kicker="GALLERY" title={heading} />

<section class="album" aria-label="Photos" aria-busy={requestState === 'loading'} tabindex="-1" bind:this={region}>
  <p role="status">{requestState === 'error' ? 'The album could not load.' : ''}</p>
  {#if requestState === 'loading'}
    <p>Loading the album</p>
  {:else if requestState === 'error'}
    <button class="btn retry" onclick={retry}>Retry</button>
  {:else if requestState === 'missing' || album === null}
    <p>The album may have been taken down, or the address is not right.</p>
  {:else}
    <p class="meta">{kindLabel(album.kind)} · <time datetime={album.date}>{albumDate(album.date)}</time></p>
    {#if album.description}
      <p class="description">{album.description}</p>
    {/if}
    {#if album.photos.length > 0}
      <button type="button" class="btn red theatre" onclick={(event) => openViewer(0, event.currentTarget)}>View in theatre</button>
    {/if}
    {#if album.highlights.length > 0}
      <Highlights highlights={album.highlights} />
    {/if}
    {#if album.photos.length === 0}
      <p>No photos in this album yet.</p>
    {:else}
      <ul class="photos">
        {#each album.photos as photo, index}
          <li>
            <button type="button" class="thumb" bind:this={thumbs[index]} onclick={(event) => openViewer(index, event.currentTarget)}>
              <img
                src={thumbUrl(photo)}
                alt={photoAlt(index + 1, album.photos.length, album.title)}
                width="480"
                height="360"
                loading="lazy"
                decoding="async"
              />
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
  <noscript><p>Turn on JavaScript to see the photos.</p></noscript>
  <p class="back"><a href="/gallery">Back to the gallery</a></p>
</section>

{#if viewing !== null && album !== null}
  <!-- Outside the Photos region, so the region holds thumbnails only. -->
  <PhotoViewer photos={album.photos} title={album.title} index={viewing} onclose={closeViewer} />
{/if}

<style>
  .album {
    background: var(--white);
    color: var(--navy);
    padding: var(--space-3) var(--page-gutter) var(--space-5);
    min-height: 420px;
  }
  .album:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: -5px;
  }
  p[role="status"]:empty { margin: 0; }
  .meta { font-weight: 700; margin: 0 0 var(--space-1); }
  .description {
    max-width: 70ch;
    overflow-wrap: anywhere;
    margin: 0;
  }
  .theatre { margin-top: var(--space-2); }
  .theatre:focus-visible { outline-color: var(--navy); }
  .photos {
    list-style: none;
    margin: var(--space-3) 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
    gap: var(--space-2);
  }
  .thumb {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    padding: 0;
    border: 0;
    background: #eef0f6;
    border-radius: 4px;
    overflow: hidden;
    cursor: zoom-in;
  }
  .thumb:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: 3px;
  }
  .photos img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .back { margin: var(--space-4) 0 0; }
  .back a {
    color: var(--navy);
    font-weight: 700;
    text-decoration: underline;
  }
  .back a:focus-visible { outline-color: var(--navy); }
  .retry { background: var(--navy); color: var(--white); }
  .retry:focus-visible { outline-color: var(--navy); }
</style>
