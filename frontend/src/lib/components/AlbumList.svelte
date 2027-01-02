<script lang="ts">
  import { onMount } from 'svelte'
  import { loadAlbums, type Album } from '../albums-api'
  import { albumDate, albumHref, kindLabel, thumbUrl } from '../gallery'

  let albums = $state<Album[]>([])
  let requestState = $state<'loading' | 'ready' | 'error'>('loading')
  let mounted = false
  let region: HTMLElement

  async function refresh() {
    requestState = 'loading'
    try {
      const answer = await loadAlbums()
      if (!mounted) return
      albums = answer
      requestState = 'ready'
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
    void refresh()
    return () => { mounted = false }
  })
</script>

<section class="albums" aria-label="Albums" aria-busy={requestState === 'loading'} tabindex="-1" bind:this={region}>
  <p role="status">{requestState === 'error' ? 'The albums could not load.' : ''}</p>
  {#if requestState === 'loading'}
    <p>Loading albums</p>
  {:else if requestState === 'error'}
    <button class="btn retry" onclick={retry}>Retry</button>
  {:else if albums.length === 0}
    <p>No albums yet.</p>
  {:else}
    <ul>
      {#each albums as album (album.id)}
        <li>
          <a href={albumHref(album.id)}>
            <span class="cover">
              {#if album.photos.length > 0}
                <img src={thumbUrl(album.photos[0]!)} alt="" width="480" height="360" loading="lazy" decoding="async" />
              {/if}
            </span>
            <h2 class="title">{album.title}</h2>
            <span class="meta">{kindLabel(album.kind)} · <time datetime={album.date}>{albumDate(album.date)}</time></span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
  <noscript><p>Turn on JavaScript to see the albums.</p></noscript>
</section>

<style>
  .albums {
    background: var(--white);
    color: var(--navy);
    padding: var(--space-3) var(--page-gutter) var(--space-5);
    min-height: 420px;
  }
  .albums:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: -5px;
  }
  p[role="status"]:empty { margin: 0; }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
    gap: var(--space-3);
  }
  a {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    color: var(--navy);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  a:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: 3px;
  }
  .cover {
    display: block;
    aspect-ratio: 4 / 3;
    background: #eef0f6;
    border-radius: 6px;
    overflow: hidden;
  }
  .cover img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .title {
    margin: 0;
    color: var(--navy);
    font-size: 22px;
    line-height: 1.2;
  }
  a:hover .title { text-decoration: underline; }
  .meta { font-size: 14px; }
  .retry { background: var(--navy); color: var(--white); }
  .retry:focus-visible { outline-color: var(--navy); }
</style>
