<script lang="ts">
  import { pageMeta, pageUrl } from '../page-meta'

  type Props = { path: string; title?: string; description?: string }
  let { path, title, description }: Props = $props()

  const headTitle = $derived(title ?? pageMeta[path]?.title ?? '')
  const headDescription = $derived(description ?? pageMeta[path]?.description ?? '')
</script>

<svelte:head>
  <title>{headTitle}</title>
  <meta name="description" content={headDescription} />
  <meta property="og:title" content={headTitle} />
  <meta property="og:description" content={headDescription} />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={pageUrl(path)} />
</svelte:head>
