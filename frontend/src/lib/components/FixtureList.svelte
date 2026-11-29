<script lang="ts">
  import { onMount } from 'svelte'
  import { loadFixtures } from '../fixtures-api'
  import { byMonth, hoimaDay, hoimaTime, homeAwayLabel, matchLine, pill, teamLabel, type Fixture, type Team } from '../fixtures'
  import { nextTab } from '../tabs'

  const tabs: { label: string; team: Team | null }[] = [
    { label: 'All', team: null },
    { label: 'Men', team: 'men' },
    { label: 'Women', team: 'women' },
    { label: 'Academy', team: 'academy' },
  ]
  let selected = $state(0)
  let rows = $state<Fixture[]>([])
  let now = $state(0)
  let requestState = $state<'loading' | 'ready' | 'error'>('loading')
  let mounted = false
  let tablist: HTMLDivElement
  let region: HTMLElement
  const team = $derived(tabs[selected].team)
  const groups = $derived(byMonth(team === null ? rows : rows.filter((row) => row.team === team), now))
  const emptyMessage = $derived(rows.length === 0 || team === null ? 'No fixtures yet' : `No ${team === 'academy' ? 'academy' : `${team}'s`} fixtures yet`)

  async function refresh() {
    requestState = 'loading'
    try {
      const answer = await loadFixtures()
      if (!mounted) return
      rows = answer
      now = Date.now()
      requestState = 'ready'
    } catch {
      if (mounted) requestState = 'error'
    }
  }

  function retry() {
    region.focus()
    void refresh()
  }

  function moveTab(event: KeyboardEvent) {
    const next = nextTab(selected, event.key, tabs.length)
    if (next === null) return
    event.preventDefault()
    selected = next
    tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus()
  }

  onMount(() => {
    mounted = true
    void refresh()
    return () => { mounted = false }
  })
</script>

<section class="fixtures" aria-label="Fixtures" aria-busy={requestState === 'loading'} tabindex="-1" bind:this={region}>
<div class="tabs" role="tablist" aria-label="Filter fixtures" bind:this={tablist}>
  {#each tabs as tab, index}
    <button
      id={`fixtures-tab-${index}`}
      role="tab"
      aria-controls="fixtures-panel"
      aria-selected={selected === index}
      tabindex={selected === index ? 0 : -1}
      onclick={() => { selected = index }}
      onkeydown={moveTab}
    >{tab.label}</button>
  {/each}
</div>
<div
  id="fixtures-panel"
  class="list"
  role="tabpanel"
  aria-labelledby={`fixtures-tab-${selected}`}
  aria-busy={requestState === 'loading'}
  tabindex="0"
>
  <p role="status">{requestState === 'error' ? 'The fixtures could not load.' : ''}</p>
  {#if requestState === 'loading'}
    <p>Loading fixtures</p>
  {:else if requestState === 'error'}
    <button class="btn retry" onclick={retry}>Retry</button>
  {:else if groups.length === 0}
    <p>{emptyMessage}</p>
  {:else}
    {#each groups as group}
      <h2 class="month kicker">{group.label}</h2>
      <ul>
        {#each group.rows as row (row.id)}
          {@const result = pill(row, now)}
          <li class="row">
            <time datetime={row.kickoff}>{hoimaDay(row.kickoff)}<small>{hoimaTime(row.kickoff)}</small></time>
            <div class="match cond">{matchLine(row)}</div>
            <div>{teamLabel(row.team)} · {homeAwayLabel(row.home_away)}</div>
            <span class="pill" class:won={result === 'Won'} class:lost={result === 'Lost'}>{result}</span>
          </li>
        {/each}
      </ul>
    {/each}
  {/if}
  <noscript><p>Turn on JavaScript to see fixtures.</p></noscript>
</div>
</section>

<style>
  .fixtures:focus-visible {
    outline: 3px solid var(--white);
    outline-offset: 3px;
    box-shadow: 0 0 0 3px var(--navy);
  }
  .tabs {
    display: flex;
    gap: 8px;
    padding: 16px clamp(16px, 4vw, 40px) 0;
  }
  .tabs button {
    padding: 12px 18px;
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    color: var(--mist);
    background: transparent;
    border: 0;
    border-radius: 4px 4px 0 0;
    cursor: pointer;
  }
  .tabs button[aria-selected="true"] {
    background: var(--white);
    color: var(--navy);
  }
  .tabs button[aria-selected="true"]:focus-visible {
    outline-color: var(--navy);
    outline-offset: -5px;
  }
  .list {
    background: var(--white);
    color: var(--navy);
    padding: 18px clamp(16px, 4vw, 40px) 40px;
    min-height: 420px;
  }
  .list p[role="status"]:empty { margin: 0; }
  .list:focus-visible {
    outline-color: var(--navy);
    outline-offset: -5px;
  }
  .month {
    font-family: inherit;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.15em;
    color: var(--red-text);
    background: var(--navy);
    display: table;
    padding: 4px 8px;
    margin: 18px 0 8px;
  }
  ul { list-style: none; margin: 0; padding: 0; }
  .row {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr) 130px 110px;
    align-items: center;
    gap: 14px;
    padding: 14px 10px;
    border-bottom: 1px solid #e6e8f0;
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .row:hover { background: #f4f5fa; }
  time { font-weight: 700; }
  time small { display: block; color: #666; font-weight: 400; }
  .match { color: var(--navy); font-size: 22px; }
  .pill {
    font-size: 12px;
    font-weight: 700;
    padding: 5px 10px;
    border-radius: 99px;
    text-align: center;
    color: var(--navy);
    background: #eef0f6;
  }
  .won { background: #e6f4ea; color: #1e6b35; }
  .lost { background: #fde8e8; color: #a3171a; }
  .retry { background: var(--navy); color: var(--white); }
  .retry:focus-visible { outline-color: var(--navy); }
  @media (max-width: 959px) and (min-width: 600px) {
    .row { grid-template-columns: 100px minmax(0, 1fr); }
    .pill { justify-self: start; }
  }
  @media (max-width: 599px) {
    .tabs { gap: 4px; }
    .tabs button { padding: 12px 10px; }
    .row { grid-template-columns: minmax(0, 1fr); gap: 8px; }
    .pill { justify-self: start; }
  }
</style>
