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
  const thumbs: HTMLButtonElement[] = []

  function closeViewer(index: number) {
    viewing = null
    // Back on the thumbnail of the photo last shown in the viewer, without scrolling the album.
    thumbs[index]?.focus({ preventScroll: true })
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
    {#if album.highlights.length > 0}
      <Highlights highlights={album.highlights} />
    {/if}
    {#if album.photos.length === 0}
      <p>No photos in this album yet.</p>
    {:else}
      <ul class="photos">
        {#each album.photos as photo, index}
          <li>
            <button type="button" class="thumb" bind:this={thumbs[index]} onclick={() => { viewing = index }}>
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
    padding: 18px clamp(16px, 4vw, 40px) 40px;
    min-height: 420px;
  }
  .album:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: -5px;
  }
  p[role="status"]:empty { margin: 0; }
  .meta { font-weight: 700; }
  .description {
    max-width: 70ch;
    overflow-wrap: anywhere;
  }
  .photos {
    list-style: none;
    margin: 20px 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
    gap: 8px;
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
  .back { margin: 28px 0 0; }
  .back a {
    color: var(--navy);
    font-weight: 700;
    text-decoration: underline;
  }
  .back a:focus-visible { outline-color: var(--navy); }
  .retry { background: var(--navy); color: var(--white); }
  .retry:focus-visible { outline-color: var(--navy); }
</style>
