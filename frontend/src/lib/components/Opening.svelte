<script lang="ts">
  import { onMount } from 'svelte'
  import { photos } from '../photos'
  import { readPaused, writePaused } from '../paused'
  import { createSlideshow, type Slideshow } from '../slideshow'

  let motion = $state(false)
  let paused = $state(false)
  let active = $state(0)
  let previous = $state<number | undefined>(undefined)
  let slideshow: Slideshow | undefined
  const storage = {
    getItem: (key: string) => sessionStorage.getItem(key),
    setItem: (key: string, value: string) => sessionStorage.setItem(key, value),
  }

  function startMotion() {
    paused = readPaused(storage)
    active = 0
    previous = undefined
    motion = true
    slideshow = createSlideshow({
      count: photos.length,
      ms: 6000,
      onShow: (index) => { previous = active; active = index },
      now: () => Date.now(),
      setTimer: (callback, delay) => window.setTimeout(callback, delay),
      clearTimer: (timer) => window.clearTimeout(timer),
    })
    if (!paused) slideshow.play()
  }

  function stopMotion() {
    slideshow?.pause()
    slideshow = undefined
    motion = false
    active = 0
    previous = undefined
  }

  onMount(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => {
      stopMotion()
      if (!query.matches) startMotion()
    }
    if (!query.matches) startMotion()
    query.addEventListener('change', onChange)
    return () => {
      query.removeEventListener('change', onChange)
      slideshow?.pause()
    }
  })

  function togglePaused() {
    paused = !paused
    if (paused) slideshow?.pause()
    else slideshow?.play()
    writePaused(storage, paused)
  }
</script>

<section class="opening" class:motion class:paused aria-labelledby="opening-heading">
  {#each photos as photo, index (photo.file)}
    <div
      class="photo"
      class:active={index === active}
      class:entering={index === active && previous !== undefined}
      class:outgoing={index === previous}
      role="img"
      aria-label={photo.alt}
      aria-hidden={index !== active ? 'true' : undefined}
      style:background-image={`url(/images/${photo.file})`}
    ></div>
  {/each}
  <div class="text">
    <p class="kicker">HOIMA · BUNYORO-KITARA · SINCE 2025</p>
    <h1 id="opening-heading">Kabalega's warriors play rugby</h1>
    <p class="introduction">Named after the elite soldiers of Omukama Kabalega, we grow rugby across Bunyoro and give young players a place to belong.</p>
    <div class="actions">
      <a class="btn red" href="/story">Train with us</a>
      <a class="btn ghost" href="/story">Our story</a>
    </div>
  </div>
  {#if motion}
    <div class="motion-controls">
      <div class="progress" aria-hidden="true">
        {#each photos as photo, index (photo.file)}
          <div class="track">
            <div class="bar" class:active={index === active} class:complete={index < active}></div>
          </div>
        {/each}
      </div>
    </div>
    <button type="button" class="toggle" aria-label={paused ? 'Play' : 'Pause'} onclick={togglePaused}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        {#if paused}
          <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
        {:else}
          <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor" />
        {/if}
      </svg>
    </button>
  {/if}
</section>

<style>
  .opening {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    min-height: 520px;
    padding: var(--space-8) var(--page-gutter);
    background-color: var(--navy);
  }

  .photo {
    position: absolute;
    inset: 0;
    z-index: -2;
    opacity: 0;
    background-size: cover;
    background-position: center;
  }

  .photo.active {
    opacity: 1;
  }

  .motion .photo {
    transform: scale(1.08);
  }

  .motion .photo.active {
    animation: photo-zoom 6s linear forwards;
  }

  .motion .photo.active.entering {
    animation: photo-fade-in 0.8s ease both, photo-zoom 6s linear forwards;
  }

  .motion .photo.outgoing {
    animation: photo-fade-out 0.8s ease forwards;
  }

  .motion-controls {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-4);
  }

  .progress {
    display: flex;
    gap: var(--space-1);
    width: min(240px, 60%);
  }

  .track {
    flex: 1;
    height: 4px;
    overflow: hidden;
    background: var(--mist);
  }

  .bar {
    height: 100%;
    background: var(--red);
    transform: scaleX(0);
    transform-origin: left;
  }

  .bar.complete {
    transform: scaleX(1);
  }

  .bar.active {
    animation: bar-fill 6s linear forwards;
  }

  .motion.paused .photo.active,
  .motion.paused .photo.outgoing,
  .paused .bar.active {
    animation-play-state: paused;
  }

  .toggle {
    position: absolute;
    right: var(--space-2);
    bottom: var(--space-2);
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 1px solid rgb(255 255 255 / 50%);
    border-radius: 50%;
    background: rgb(12 20 50 / 80%);
    color: var(--white);
    cursor: pointer;
  }

  .toggle:hover,
  .toggle:focus-visible {
    border-color: var(--white);
  }

  @keyframes photo-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes photo-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }

  @keyframes photo-zoom {
    from { transform: scale(1); }
    to { transform: scale(1.08); }
  }

  @keyframes bar-fill {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
  }

  .opening::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background: linear-gradient(90deg, var(--navy) 0%, rgb(12 20 50 / 95%) 60%, rgb(12 20 50 / 65%) 100%);
  }

  .text {
    max-width: 520px;
  }

  .kicker {
    width: fit-content;
    margin: 0;
    background: var(--navy);
  }

  h1 {
    max-width: 10ch;
    margin: var(--space-2) 0;
    font-size: clamp(2.5rem, 7.5vw, 4.5rem);
    line-height: 1.05;
  }

  .introduction {
    margin: 0;
    line-height: 1.55;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    margin-top: var(--space-3);
  }

  @media (max-width: 959px) {
    .opening::after {
      background: linear-gradient(90deg, var(--navy), rgb(12 20 50 / 95%));
    }
  }
</style>
