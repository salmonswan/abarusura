<script lang="ts">
  import { onMount } from 'svelte'
  import { loadFixtures } from '../fixtures-api'
  import { countdown, hoimaDay, hoimaTime, lastResult, matchLine, nextFixture, resultWords, stripScore, teamLabel, type Fixture } from '../fixtures'

  let requestState = $state<'loading' | 'ready' | 'error'>('loading')
  let next = $state<Fixture | null>(null)
  let women = $state<Fixture | null>(null)
  let men = $state<Fixture | null>(null)
  let remaining = $state({ days: 0, hours: 0, minutes: 0, seconds: '00' })
  let paused = $state(false)
  let interval: ReturnType<typeof setInterval> | undefined
  let mounted = false
  let region: HTMLElement

  function stopClock() {
    clearInterval(interval)
    interval = undefined
  }

  function tick() {
    if (!next || paused) return
    const now = Date.now()
    remaining = countdown(next.kickoff, now)
    if (now >= Date.parse(next.kickoff)) {
      stopClock()
      void refresh()
    }
  }

  function startClock() {
    if (!next || paused) return
    tick()
    if (requestState === 'ready') interval = setInterval(tick, 1000)
  }

  async function refresh() {
    stopClock()
    requestState = 'loading'
    try {
      const rows = await loadFixtures()
      if (!mounted) return
      const now = Date.now()
      next = nextFixture(rows, now)
      women = lastResult(rows, 'women', now)
      men = lastResult(rows, 'men', now)
      if (next) remaining = countdown(next.kickoff, now)
      requestState = 'ready'
      startClock()
    } catch {
      if (mounted) requestState = 'error'
    }
  }

  function retry() {
    region.focus()
    void refresh()
  }

  function toggleCountdown() {
    paused = !paused
    try {
      sessionStorage.setItem('abar-countdown-paused', String(paused))
    } catch {
      // The control still works when storage is unavailable.
    }
    stopClock()
    if (!paused) startClock()
  }

  onMount(() => {
    mounted = true
    try {
      paused = sessionStorage.getItem('abar-countdown-paused') === 'true'
    } catch {
      // Storage is optional for the per-visit preference.
    }
    void refresh()
    return () => {
      mounted = false
      stopClock()
    }
  })
</script>

<section class="matchday" aria-labelledby="matchday-heading" aria-busy={requestState === 'loading'} tabindex="-1" bind:this={region}>
  <h2 id="matchday-heading" class="visually-hidden">Matchday</h2>
  <div class="panels" aria-busy={requestState === 'loading' ? 'true' : undefined}>
    <div class="status" class:inactive={requestState !== 'error'}>
      <p role="status">{requestState === 'error' ? 'The fixtures could not load.' : ''}</p>
      {#if requestState === 'error'}
        <button class="btn red" type="button" onclick={retry}>Retry</button>
      {/if}
    </div>
    {#if requestState === 'loading'}
      <p class="status">Loading fixtures</p>
    {:else if requestState === 'ready'}
      <div class="next">
        {#if next}
          <div class="tag next-tag">NEXT FIXTURE · {teamLabel(next.team).toUpperCase()}</div>
          <div class="vs cond">{matchLine(next)}</div>
          <time datetime={next.kickoff}>{hoimaDay(next.kickoff)}, {hoimaTime(next.kickoff)}</time>
          <div class="count" aria-live="off">
            <div><b>{remaining.days}</b><small>DAYS</small></div>
            <div><b>{remaining.hours}</b><small>HRS</small></div>
            <div><b>{remaining.minutes}</b><small>MIN</small></div>
            <div><b>{remaining.seconds}</b><small>SEC</small></div>
          </div>
          {#if next.venue}<p class="venue">{next.venue}</p>{/if}
          <button class="countdown-control" type="button" aria-label={paused ? 'Play countdown' : 'Pause countdown'} onclick={toggleCountdown}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              {#if paused}<path d="M6 3 L17 10 L6 17 Z" fill="currentColor" />
              {:else}<path d="M5 3 H8 V17 H5 Z M12 3 H15 V17 H12 Z" fill="currentColor" />{/if}
            </svg>
          </button>
        {:else}
          <div class="tag">NEXT FIXTURE</div>
          <p>No fixture set yet</p>
        {/if}
      </div>
      {#each [{ team: 'WOMEN', result: women }, { team: 'MEN', result: men }] as panel}
        {#if panel.result}
          <a class="res" href="/fixtures">
            <div class="tag">LAST RESULT · {panel.team}</div>
            <div class="score cond">{stripScore(panel.result)}</div>
            <small>{resultWords(panel.result)}</small>
          </a>
        {:else}
          <div class="res">
            <div class="tag">LAST RESULT · {panel.team}</div>
            <p>No result yet</p>
          </div>
        {/if}
      {/each}
    {/if}
  </div>
  <noscript><p class="status">Turn on JavaScript to see fixtures.</p></noscript>
</section>

<style>
  .matchday:focus-visible {
    outline: 3px solid var(--white);
    outline-offset: 3px;
    box-shadow: 0 0 0 3px var(--navy);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
  .panels { display: grid; }
  .panels > * { padding: var(--space-3); min-width: 0; }
  .status { grid-column: 1 / -1; margin: 0; }
  .status.inactive { padding: 0; }
  .status p:empty { margin: 0; }
  .status p { margin-top: 0; }
  .tag { font-size: 12px; font-weight: 700; letter-spacing: .16em; }
  .next { position: relative; background: var(--red); color: white; }
  .next-tag { padding-right: var(--space-5); min-height: 24px; }
  .vs { font-size: 30px; margin: var(--space-1) 0; overflow-wrap: anywhere; }
  .count { display: flex; gap: var(--space-2); margin-top: var(--space-1); }
  .count div { text-align: center; }
  .count b { display: block; font-size: 30px; font-family: 'Oswald', Impact, sans-serif; font-variant-numeric: tabular-nums; }
  .count small { font-size: 11px; letter-spacing: .1em; }
  .venue { margin: var(--space-2) 0 0; overflow-wrap: anywhere; }
  .countdown-control {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: rgb(12 20 50 / 80%);
    color: white;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .res { display: block; background: white; color: var(--navy); }
  .res:focus-visible { outline: 3px solid var(--navy); outline-offset: -3px; }
  .res .tag { color: var(--red); }
  .res .score { font-size: 40px; color: var(--navy); }
  .res small { font-size: 14px; }
  @media (min-width: 960px) {
    .panels { grid-template-columns: 1.3fr 1fr 1fr; }
  }
</style>
