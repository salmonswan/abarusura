<script lang="ts">
  import { page } from '$app/state'
  import PageHead from '../lib/components/PageHead.svelte'
  import PageHeader from '../lib/components/PageHeader.svelte'
  import { errorCopy } from '../lib/error-copy'

  const copy = $derived(errorCopy(page.status))
</script>

<PageHead path={page.url.pathname} title="{copy.title} · Abarusura RFC" description={copy.description} />

<PageHeader kicker={copy.kicker} title={copy.title} />

<section class="error-body">
  <p>{copy.sentence}</p>
  <a class="btn red" href="/">Back to the home page</a>
</section>

<style>
  .error-body {
    padding: 42px clamp(16px, 4vw, 40px) 64px;
  }

  p {
    margin: 0 0 24px;
    max-width: 60ch;
  }
</style>
