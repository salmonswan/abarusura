<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { photoAlt, photoCaption, stepPhoto, swipeStep, viewerIndexes, webUrl } from '../gallery'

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
  // A title too long for its space scrolls in place, and then takes keyboard focus so it can be scrolled.
  let titleScrolls = $state(false)
  let start: { id: number, x: number, y: number } | null = null
  let finished = false

  const count = $derived(photos.length)
  // Only the photo shown and its neighbours get an <img>, so only their web copies download.
  const loaded = $derived(viewerIndexes(current, count))
  const hasPrevious = $derived(stepPhoto(current, -1, count) !== null)
  const hasNext = $derived(stepPhoto(current, 1, count) !== null)

  async function step(delta: number) {
    const next = stepPhoto(current, delta, count)
    if (next === null) return
    const focused = document.activeElement
    current = next
    await tick()
    // A button that has just turned off loses focus; keep focus on the other one.
    if (focused === nextButton && nextButton.disabled) previousButton.focus()
    else if (focused === previousButton && previousButton.disabled) nextButton.focus()
  }

  /** Tab and Shift+Tab wrap round the enabled controls, so focus never leaves the viewer. */
  function wrapFocus(event: KeyboardEvent) {
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')]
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
    if (event.key === 'Tab') {
      wrapFocus(event)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      void step(1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      void step(-1)
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (!event.isPrimary) return
    start = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function onpointerup(event: PointerEvent) {
    if (start === null || event.pointerId !== start.id) return
    const delta = swipeStep(event.clientX - start.x, event.clientY - start.y)
    start = null
    if (delta !== 0) void step(delta)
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
    dialog.showModal()
    closeButton.focus()
    measureTitle()
    const observer = new ResizeObserver(measureTitle)
    observer.observe(titleBox)
    return () => observer.disconnect()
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
  <div class="stage">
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
  <div class="bar nav">
    <button type="button" class="control" aria-label="Previous photo" disabled={!hasPrevious} bind:this={previousButton} onclick={() => step(-1)}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    <p class="caption" aria-live="polite">{photoCaption(current + 1, count)}</p>
    <button type="button" class="control" aria-label="Next photo" disabled={!hasNext} bind:this={nextButton} onclick={() => step(1)}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" /></svg>
    </button>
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
    /* Horizontal moves are swipes; the browser keeps vertical panning and pinch zoom. */
    touch-action: pan-y pinch-zoom;
  }
  .viewer:not([open]) { display: none; }
  .viewer::backdrop { background: var(--navy); }
  .bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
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
    flex: 1;
    min-height: 96px;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 8px;
  }
  .stage img {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    user-select: none;
    -webkit-user-drag: none;
  }
  .stage img[hidden] { display: none; }
  .nav { justify-content: space-between; }
  .caption {
    margin: 0;
    font-weight: 700;
    text-align: center;
  }
  .control {
    flex: none;
    min-width: 44px;
    min-height: 44px;
    padding: 0 12px;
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
  .control svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
