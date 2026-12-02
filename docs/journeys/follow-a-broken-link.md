# Journey: a visitor follows a broken link
User: anyone with a browser, no account
Steps:
1. Open an address that does not exist, for example a mistyped one.
2. Read the page.
3. Choose "Back to the home page".
Expect: The response status is 404. The page shows the usual header and footer, the heading "Page not found", one short sentence and the link "Back to the home page". The title is "Page not found · Abarusura RFC". The link leads to the home page. The page has no sideways scroll at 320, 768 and 1280 pixels.
Failure paths:
- Scripts off: the server-rendered page is still readable and the link home still works.
- Keyboard only: the first Tab stop is "Skip to content", and focus stays visible below the sticky header.
- Any other error: the page shows "Something went wrong", one general sentence and the link home, with no technical details.
Covered by: frontend/e2e/not-found.spec.ts, frontend/e2e/a11y.spec.ts
