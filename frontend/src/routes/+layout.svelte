<script lang="ts">
  import '../app.css'
  import { onNavigate } from '$app/navigation'
  import Header from '../lib/components/Header.svelte'
  import { version } from '$app/env'
  import Footer from '../lib/components/Footer.svelte'
  import { buildInstant, footerText } from '../lib/footer'
  let { children } = $props()

  // The build year: `version` is fixed at build time, so the visitor's clock plays no part.
  const footer = footerText(buildInstant(version))

  onNavigate((navigation) => {
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    return new Promise<void>((resolve) => {
      document.startViewTransition(async () => {
        resolve()
        await navigation.complete
      })
    })
  })
</script>

<a class="skip" href="#main">Skip to content</a>
<Header />
<main id="main" tabindex="-1">
  {@render children()}
</main>
<Footer text={footer} />
