# Journey: a visitor browses fixtures and results
User: anyone with a browser, no account
Steps:
1. Choose "Fixtures" in the header.
2. Choose the Women tab.
3. Press the Right arrow to move to the Academy tab.
Expect: Fixtures still to come show first, soonest first, then results, most recent first, grouped by month. Each row shows the day, date and time, the match or the score with the home side first, the team and home or away, and a pill: Upcoming, Won, Lost, Drawn or Played. Each tab shows only that team's rows.
Failure paths:
- Loading: the list says "Loading fixtures".
- No fixtures: "No fixtures yet". A tab with none: "No women's fixtures yet".
- Directus is down or does not answer in 10 seconds: the page says the fixtures could not load and offers Retry.
- Scripts off: the page says to turn on JavaScript to see fixtures.
- Keyboard only: one Tab stop reaches the tabs, the arrow keys change the tab.
Covered by: frontend/e2e/fixtures.spec.ts
