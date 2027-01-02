<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { photoAlt, photoCaption, stepPhoto, swipeStep, thumbUrl, viewerIndexes, webUrl } from '../gallery'

  type Props = {
    photos: string[]
    title: string
    index: number
    /** Called once the viewer has closed, with the index of the photo last shown. */
    onclose: (index: number) => void
  }

  let { photos, title, index, onclose }: Props = $props()

  let current = $state(untrack(() => index))
  let dialog: HTMLDialogElement
  let previousButton: HTMLButtonElement
  let nextButton: HTMLButtonElement
  let closeButton: HTMLButtonElement
  let titleBox: HTMLParagraphElement
  let stage: HTMLDivElement
  let filmstrip: HTMLDivElement | undefined = $state()
  let stripToggle: HTMLButtonElement | undefined = $state()
  let compact = $state(false)
  let stripOpen = $state(false)
  // A title too long for its space scrolls in place, and then takes keyboard focus so it can be scrolled.
  let titleScrolls = $state(false)
  let start: { id: number, x: number, y: number } | null = null
  let finished = false

  const count = $derived(photos.length)
  // Only the photo shown and its neighbours get an <img>, so only their web copies download.
  const loaded = $derived(viewerIndexes(current, count))
  const hasPrevious = $derived(stepPhoto(current, -1, count) !== null)
  const hasNext = $derived(stepPhoto(current, 1, count) !== null)

  function revealCurrent(focus = false) {
    const selected = filmstrip?.querySelector<HTMLButtonElement>('[aria-current="true"]')
    if (!filmstrip || !selected) return
    const rail = filmstrip.getBoundingClientRect()
    const item = selected.getBoundingClientRect()
    if (item.left < rail.left) filmstrip.scrollLeft += item.left - rail.left
    else if (item.right > rail.right) filmstrip.scrollLeft += item.right - rail.right
    if (focus) selected.focus({ preventScroll: true })
  }

  async function select(next: number, fromStrip = false) {
    const focused = document.activeElement
    current = next
    await tick()
    revealCurrent(fromStrip)
    // A button that has just turned off loses focus; keep focus on the other one.
    if (focused === nextButton && nextButton.disabled) previousButton.focus()
    else if (focused === previousButton && previousButton.disabled) nextButton.focus()
  }

  function step(delta: number, fromStrip = false) {
    const next = stepPhoto(current, delta, count)
    if (next !== null) void select(next, fromStrip)
  }

  async function toggleStrip() {
    stripOpen = !stripOpen
    await tick()
    if (stripOpen) revealCurrent()
    else stripToggle?.focus({ preventScroll: true })
  }

  /** Tab and Shift+Tab wrap round the enabled controls, so focus never leaves the viewer. */
  function wrapFocus(event: KeyboardEvent) {
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), [tabindex="0"]')]
    if (controls.length === 0) return
    const first = controls[0]
    const last = controls[controls.length - 1]
    const focused = document.activeElement
    if (event.shiftKey && (focused === first || !dialog.contains(focused))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (focused === last || !dialog.contains(focused))) {
      event.preventDefault()
      first.focus()
    }
  }

  function onkeydown(event: KeyboardEvent) {
    const fromStrip = event.target instanceof Node && (filmstrip?.contains(event.target) ?? false)
    if (event.key === 'Tab') {
      wrapFocus(event)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      step(event.key === 'ArrowRight' ? 1 : -1, fromStrip)
    } else if (fromStrip && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault()
      void select(event.key === 'Home' ? 0 : count - 1, true)
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (!event.isPrimary || !(event.target instanceof Node) || !stage.contains(event.target)) return
    start = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function onpointerup(event: PointerEvent) {
    if (start === null || event.pointerId !== start.id) return
    const delta = swipeStep(event.clientX - start.x, event.clientY - start.y)
    start = null
    if (delta !== 0) step(delta)
  }

  function onpointercancel() {
    start = null
  }

  // The close event comes in a later task, after the visitor may already have moved focus,
  // so the album is told straight away and the late event is ignored.
  function finish() {
    if (finished) return
    finished = true
    onclose(current)
  }

  function close() {
    if (dialog.open) dialog.close()
    finish()
  }

  function oncancel(event: Event) {
    event.preventDefault()
    close()
  }

  function measureTitle() {
    titleScrolls = titleBox.scrollHeight > titleBox.clientHeight + 1
  }

  onMount(() => {
    const shortScreen = matchMedia('(max-height: 400px)')
    compact = shortScreen.matches
    dialog.showModal()
    closeButton.focus()
    measureTitle()
    const observer = new ResizeObserver(() => {
      measureTitle()
      revealCurrent()
    })
    observer.observe(titleBox)
    observer.observe(dialog)
    void tick().then(() => revealCurrent())
    const resizeStrip = async () => {
      const focused = document.activeElement
      const hadStripFocus = filmstrip?.contains(focused)
      const hadToggleFocus = focused === stripToggle
      compact = shortScreen.matches
      stripOpen = false
      await tick()
      revealCurrent(!compact && !!hadToggleFocus)
      if (compact && hadStripFocus) stripToggle?.focus({ preventScroll: true })
    }
    shortScreen.addEventListener('change', resizeStrip)
    return () => {
      observer.disconnect()
      shortScreen.removeEventListener('change', resizeStrip)
    }
  })
</script>

<dialog
  class="viewer"
  aria-label={title}
  bind:this={dialog}
  onclose={finish}
  {oncancel}
  {onkeydown}
  {onpointerdown}
  {onpointerup}
  {onpointercancel}
>
  <div class="bar">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <p class="title" bind:this={titleBox} tabindex={titleScrolls ? 0 : undefined}>{title}</p>
    <button type="button" class="control close" bind:this={closeButton} onclick={close}>Close</button>
  </div>
  <div class="stage" bind:this={stage}>
    {#each loaded as i (i)}
      <img
        src={webUrl(photos[i])}
        alt={photoAlt(i + 1, count, title)}
        hidden={i !== current}
        draggable="false"
        decoding="async"
      />
    {/each}
  </div>
  <div class="controls">
    <div class="bar nav" class:compact-nav={compact && count > 1}>
      <button type="button" class="control" aria-label="Previous photo" disabled={!hasPrevious} bind:this={previousButton} onclick={() => step(-1)}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <p class="caption" aria-live="polite">{photoCaption(current + 1, count)}</p>
      {#if compact && count > 1}
        <button type="button" class="control strip-toggle" bind:this={stripToggle}
          aria-label={stripOpen ? 'Hide filmstrip' : 'Show filmstrip'} title={stripOpen ? 'Hide filmstrip' : 'Show filmstrip'}
          aria-expanded={stripOpen} aria-controls="photo-filmstrip" onclick={toggleStrip}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M3 6h18v12H3zM9 6v12m6-12v12" /></svg>
        </button>
      {/if}
      <button type="button" class="control" aria-label="Next photo" disabled={!hasNext} bind:this={nextButton} onclick={() => step(1)}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
    {#if count > 1}
      <div id="photo-filmstrip" class="filmstrip" class:compact role="group" aria-label="Filmstrip" bind:this={filmstrip} hidden={compact && !stripOpen}>
        {#if !compact || stripOpen}
          {#each photos as photo, i}
            <button type="button" class="frame" aria-label={`Jump to photo ${i + 1} of ${count}`} aria-current={i === current ? 'true' : undefined}
              tabindex={i === current ? 0 : -1} onclick={() => select(i, true)}>
              <img src={thumbUrl(photo)} alt="" loading="lazy" decoding="async" draggable="false" />
            </button>
          {/each}
        {/if}
      </div>
    {/if}
  </div>
</dialog>

<style>
  .viewer {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: var(--navy);
    color: var(--white);
    display: flex;
    flex-direction: column;
    /* Only on very short screens, where even the smallest photo space does not fit. */
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .viewer:not([open]) { display: none; }
  .viewer::backdrop { background: var(--navy); }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--page-gutter);
    min-width: 0;
  }
  .title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-weight: 700;
    overflow-wrap: anywhere;
    /* The whole title shows when the screen has room. On a very short screen it keeps
       about two lines and scrolls in place, so the photo and controls keep their space. */
    max-height: max(3em, calc(100dvh - 240px));
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .title:focus-visible {
    outline: 3px solid var(--white);
    outline-offset: 2px;
  }
  .stage {
    flex: 1 0 var(--space-12);
    min-height: var(--space-12);
    min-width: 0;
    position: relative;
    background: #080d20;
    /* Horizontal gestures here switch photos, but not in the scrollable strip. */
    touch-action: pan-y pinch-zoom;
  }
  .stage img {
    position: absolute;
    inset: 0;
    margin: auto;
    max-width: calc(100% - 2 * var(--space-1));
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    user-select: none;
    -webkit-user-drag: none;
  }
  .stage img[hidden] { display: none; }
  .controls { position: relative; flex: none; background: var(--navy); }
  .nav { justify-content: space-between; }
  .caption {
    margin: 0;
    font-weight: 700;
    text-align: center;
  }
  .control {
    flex: none;
    min-width: var(--space-6);
    min-height: var(--space-6);
    padding: 0 var(--space-1);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgb(12 20 50 / 80%);
    color: var(--white);
    border: 1px solid var(--white);
    border-radius: 22px;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .control:disabled {
    border-color: transparent;
    cursor: default;
  }
  .control:disabled svg { visibility: hidden; }
  .control:focus-visible {
    outline: 3px solid var(--white);
    outline-offset: 2px;
  }
  .strip-toggle[aria-expanded='true'] { background: var(--navy2); border-color: var(--red-text); }
  @media (max-height: 400px) {
    .bar { padding-inline: var(--space-1); }
    .title { max-height: min(3em, var(--space-8)); }
    .stage { flex-basis: var(--space-6); min-height: var(--space-6); }
    .compact-nav {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
    }
    .caption { overflow-wrap: anywhere; }
    .control { min-inline-size: var(--space-6); }
  }
  .filmstrip {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1) var(--page-gutter);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    touch-action: pan-x pinch-zoom;
    background: var(--navy2);
    border-top: 1px solid var(--line);
  }
  .filmstrip[hidden] { display: none; }
  .filmstrip.compact {
    position: absolute;
    inset-inline: 0;
    bottom: 100%;
  }
  .frame {
    flex: none;
    width: var(--space-8);
    height: var(--space-6);
    display: block;
    padding: 0;
    border: 3px solid transparent;
    border-radius: var(--space-half);
    background: var(--navy);
    overflow: hidden;
    cursor: pointer;
  }
  .frame[aria-current='true'] { border-color: var(--red-text); }
  .frame:focus-visible { outline: 3px solid var(--white); outline-offset: -6px; }
  .frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }
  .control svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
