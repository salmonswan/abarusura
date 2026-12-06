<script lang="ts">
  import { tick } from 'svelte'
  import type { AlbumHighlight } from '../albums-api'
  import { embedUrl, highlightLabel, watchUrl } from '../youtube'

  let { highlights }: { highlights: AlbumHighlight[] } = $props()

  // Only highlights with a valid id are shown. URLs are rebuilt from the id, never taken from the CMS text.
  const items = $derived(highlights.flatMap((highlight) => {
    const embed = embedUrl(highlight.id)
    const watch = watchUrl(highlight.id)
    return embed === null || watch === null ? [] : [{ id: highlight.id, title: highlight.title, embed, watch }]
  }))

  // Nothing is requested from YouTube until a visitor chooses to play a highlight.
  let playing = $state<Record<number, boolean>>({})
  const frames: HTMLIFrameElement[] = []

  async function play(index: number) {
    playing[index] = true
    await tick()
    frames[index]?.focus()
  }

  function frameTitle(title: string | null, index: number, total: number) {
    const text = title?.trim() ?? ''
    return text === '' ? `YouTube player: highlight ${index} of ${total}` : `YouTube player: ${text}`
  }
</script>

{#if items.length > 0}
  <div class="highlights">
    <h2>Highlights</h2>
    <ul>
      {#each items as item, index (index)}
        <li>
          <div class="box">
            {#if playing[index]}
              <iframe
                bind:this={frames[index]}
                src={item.embed}
                title={frameTitle(item.title, index + 1, items.length)}
                referrerpolicy="strict-origin-when-cross-origin"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                allowfullscreen
              ></iframe>
            {:else}
              <button type="button" class="facade" onclick={() => play(index)}>
                <svg class="disc" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">
                  <circle cx="32" cy="32" r="32" fill="#E62529" />
                  <path d="M25 19 L47 32 L25 45 Z" fill="#ffffff" />
                </svg>
                <span class="label">{highlightLabel(item.title, index + 1, items.length)}</span>
              </button>
            {/if}
          </div>
          <a class="watch" href={item.watch}>Watch on YouTube</a>
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .highlights { margin: 24px 0 0; }
  h2 {
    font-family: Oswald, Impact, 'Arial Narrow', sans-serif;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    margin: 0 0 12px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
    gap: 16px;
  }
  li { min-width: 0; }
  .box {
    width: 100%;
    aspect-ratio: 16 / 9;
    display: grid;
    background: var(--navy);
    border-radius: 4px;
  }
  .facade {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 12px;
    border: 0;
    border-radius: 4px;
    background: var(--navy);
    color: var(--white);
    font: inherit;
    font-weight: 700;
    text-align: center;
    cursor: pointer;
  }
  .facade:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: 3px;
  }
  .disc { flex: none; }
  .label {
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  iframe {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    border: 0;
    border-radius: 4px;
  }
  iframe:focus-visible {
    outline: 3px solid var(--navy);
    outline-offset: 3px;
  }
  .watch {
    display: inline-block;
    margin-top: 6px;
    color: var(--navy);
    font-weight: 700;
    text-decoration: underline;
  }
  .watch:focus-visible { outline-color: var(--navy); }
</style>
