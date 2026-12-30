# Journey: a visitor shares a page or finds it in search
User: anyone with a browser, no account, for example a parent sharing a link on WhatsApp
Steps:
1. Open any page of the site, or find it in a search engine.
2. Copy the address and paste it into a chat.
3. Read the link preview or the search result.
Expect: The preview or result shows the page title and a short summary written for that page. Each page has its own summary of one or two sentences, at most 160 characters. The head of every page has one meta description and the Open Graph tags og:title, og:description, og:type "website" and og:url with the page's own path on `https://abarusurarugby.org`, even when the build is checked on the preview host.
Failure paths:
- Scripts off: the tags are in the prerendered HTML, so previews work without scripts.
- Broken link: the page not found has its own title and summary, so a shared broken link says the page could not be found.
- New page without a summary: the unit test fails and names the route.
Covered by: frontend/e2e/page-meta.spec.ts, frontend/src/lib/page-meta.test.ts
