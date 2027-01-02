<script lang="ts">
  import { onMount } from 'svelte'
  import { loadLatestAlbum, type Album } from '../albums-api'
  import { albumDate, albumHref, kindLabel, thumbUrl } from '../gallery'

  // Nothing shows until the request finishes with an album: no album, a failed request or
  // scripts off all leave the home page as it was.
  let album = $state<Album | null>(null)
  let mounted = false

  onMount(() => {
    mounted = true
    loadLatestAlbum().then((answer) => {
      if (mounted) album = answer
    }, () => {
      // The section stays hidden when the CMS is down or slow.
    })
    return () => { mounted = false }
  })
</script>

{#if album}
  <section class="latest-album" aria-labelledby="latest-album-heading">
    <h2 id="latest-album-heading" class="cond">Latest album</h2>
    <a href={albumHref(album.id)}>
      {#if album.photos.length > 0}
        <span class="cover">
          <img src={thumbUrl(album.photos[0]!)} alt="" width="480" height="360" loading="lazy" decoding="async" />
        </span>
      {/if}
      <span class="text">
        <span class="title">{album.title}</span>
        <span class="meta">{kindLabel(album.kind)} · <time datetime={album.date}>{albumDate(album.date)}</time></span>
      </span>
    </a>
  </section>
{/if}

<style>
  .latest-album {
    padding: var(--space-1) var(--page-gutter) var(--space-4);
  }
  h2 {
    margin: 0 0 var(--space-2);
    color: var(--white);
    font-size: 28px;
  }
  a {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    max-width: 760px;
    padding: var(--space-2);
    background: var(--white);
    color: var(--navy);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  a:focus-visible {
    outline: 3px solid var(--white);
    outline-offset: 3px;
  }
  .cover {
    display: block;
    flex: 0 1 240px;
    min-width: 0;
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
  .text {
    display: flex;
    flex: 1 1 200px;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .title {
    color: var(--navy);
    font-size: 22px;
    font-weight: 700;
    line-height: 1.2;
  }
  a:hover .title { text-decoration: underline; }
  .meta { font-size: 14px; }
</style>
