<script lang="ts">
  import { onMount } from 'svelte'
  import { photos } from '../photos'
  import { ballTop, currentStep, progressOf, steps } from '../story'

  let live = $state(false)
  let active = $state(0)
  let top = $state(4)
  let count = $state(8)
  let chapters: HTMLDivElement

  onMount(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const sections = Array.from(chapters.querySelectorAll('section'))
    let counted = false
    let timer: ReturnType<typeof setInterval> | undefined

    const update = () => {
      const bounds = chapters.getBoundingClientRect()
      top = ballTop(progressOf(bounds.top, bounds.height, window.innerHeight))
      active = currentStep(sections.map((section) => section.getBoundingClientRect().top), window.innerHeight)
      if (active === 2 && !counted) {
        counted = true
        if (!motion.matches) {
          count = 0
          timer = setInterval(() => {
            count += 1
            if (count === 8) {
              clearInterval(timer)
              timer = undefined
            }
          }, 90)
        }
      }
    }
    const onMotionChange = () => {
      if (motion.matches) {
        clearInterval(timer)
        timer = undefined
        count = 8
      }
    }

    live = true
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    motion.addEventListener('change', onMotionChange)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      motion.removeEventListener('change', onMotionChange)
      clearInterval(timer)
    }
  })
</script>

{#snippet picture(index: number)}
  {#if index === 0}
    <div class="picture logo">
      <img src="/images/logo.png" alt="Abarusura RFC" />
    </div>
  {:else}
    <div class="picture photo" role="img" aria-label={photos[index - 1].alt}
      style:background-image={`url('/images/${photos[index - 1].file}')`}></div>
  {/if}
{/snippet}

<div class="story" class:live>
  <div class="stage">
    <div class="pitch" aria-hidden="true">
      <span class="line" style:top="4%">TRY</span>
      <span class="line dashed" style:top="25%">22</span>
      <span class="line" style:top="50%">HALF</span>
      <span class="line dashed" style:top="75%">22</span>
      <span class="line" style:top="96%">TRY</span>
      <span class="ball" style:top={`${top}%`}></span>
    </div>
    <div class="scene">
      {#each steps as step, index (step.year)}
        <div class="frame" class:current={active === index} aria-hidden={active !== index}>
          {@render picture(index)}
        </div>
      {/each}
    </div>
  </div>
  <div class="steps" bind:this={chapters}>
    {#each steps as step, index (step.year)}
      <section class="step" class:current={active === index} aria-current={live && active === index ? 'step' : undefined}
        aria-labelledby={`story-heading-${index}`}>
        <div class="mobile-picture">{@render picture(index)}</div>
        <div class="year cond">{step.year}</div>
        <h2 id={`story-heading-${index}`}>{step.heading}</h2>
        <p>
          {#if index === 2}<span class="big" aria-live="off">{count}</span><br />{/if}
          {step.text}
        </p>
      </section>
    {/each}
  </div>
</div>
<section class="tryline" aria-labelledby="tryline-heading">
  <p class="band-kicker">TRY LINE</p>
  <h2 id="tryline-heading">Run with the warriors</h2>
  <a class="btn" href="/fixtures">Come to training</a>
</section>

<style>
  .story {
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr);
    background: var(--navy);
  }

  .stage {
    position: sticky;
    top: var(--header-h);
    height: calc(100vh - var(--header-h));
    align-self: start;
    display: grid;
    grid-template-columns: 1fr;
  }

  .pitch {
    position: relative;
    background: #1d6b3a;
    border-right: 3px solid var(--white);
  }

  .line {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 2px solid var(--white);
    padding: 3px 2px;
    font-size: 10px;
    font-weight: 700;
    color: var(--white);
  }

  .dashed { border-top-style: dashed; }

  .ball {
    position: absolute;
    left: 50%;
    width: 24px;
    height: 16px;
    margin-left: -12px;
    background: var(--white);
    border-radius: 50%;
    box-shadow: 0 0 0 3px var(--red);
  }

  .scene { display: none; }

  .picture {
    width: 100%;
    height: 100%;
    background-color: var(--navy);
  }

  .photo {
    background-size: cover;
    background-position: center;
  }

  .logo {
    display: grid;
    place-items: center;
  }

  .logo img {
    width: 60%;
    height: auto;
    background: var(--white);
    border-radius: 50%;
    padding: var(--space-1);
  }

  .steps { padding: 0 var(--page-gutter); }

  .step {
    min-height: 90vh;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: var(--space-5) 0;
    color: var(--mist);
  }

  .mobile-picture {
    width: 100%;
    height: clamp(180px, 55vw, 360px);
    margin-bottom: var(--space-3);
  }

  .year {
    color: var(--red-text);
    font-size: 64px;
    line-height: 1.1;
  }

  h2 { margin: var(--space-1) 0; font-size: clamp(28px, 3.2vw, 40px); }

  .step p {
    color: inherit;
    font-size: 17px;
    line-height: 1.6;
    max-width: 460px;
    margin: var(--space-2) 0;
  }

  .big {
    color: var(--white);
    font-family: 'Oswald', Impact, sans-serif;
    font-size: 80px;
    font-variant-numeric: tabular-nums;
  }

  .live .step:not(.current),
  .live .step:not(.current) h2,
  .live .step:not(.current) .year,
  .live .step:not(.current) .big { color: #9da6c7; }

  .tryline {
    padding: var(--space-8) var(--page-gutter);
    text-align: center;
    background: var(--red);
  }

  .band-kicker {
    color: var(--white);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.25em;
    text-transform: uppercase;
    line-height: 1.6;
    margin: 0 0 var(--space-1);
  }
  .tryline h2 { font-size: clamp(32px, 5vw, 46px); margin: 0 0 var(--space-3); }
  .tryline .btn { background: var(--white); color: var(--navy); }

  @media (min-width: 960px) {
    .story { grid-template-columns: 1fr 1fr; }
    .stage { grid-template-columns: 90px minmax(0, 1fr); }
    .line { padding: 3px 6px; font-size: 11px; }
    .ball { width: 30px; height: 20px; margin-left: -15px; }
    .scene { display: block; position: relative; overflow: hidden; }
    .frame { position: absolute; inset: 0; visibility: hidden; opacity: 0; }
    .frame.current { visibility: visible; opacity: 1; }
    .mobile-picture { display: none; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .live .step, .live .step h2, .live .year, .live .big { transition: color 0.35s; }
    .live .frame { transition: opacity 0.35s; }
    .live .ball { transition: top 0.15s linear; }
  }
</style>
