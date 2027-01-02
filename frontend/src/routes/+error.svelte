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
    padding: var(--space-5) var(--page-gutter) var(--space-8);
  }

  p {
    margin: 0 0 var(--space-3);
    max-width: 60ch;
  }
</style>
