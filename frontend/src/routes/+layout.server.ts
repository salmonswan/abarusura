import { footerText } from '../lib/footer'

// Runs at build (prerender) time only. The data is written into each page, so the
// footer keeps the build year after hydration, whatever the visitor's clock says.
export const load = () => ({ footer: footerText(new Date()) })
