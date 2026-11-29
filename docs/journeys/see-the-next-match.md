# Journey: a visitor checks the next match and the last results
User: anyone with a browser, no account
Steps:
1. Open the home page.
2. Read the matchday strip under the opening photo.
3. Choose the last women's result.
Expect: The next fixture shows in red with its team, the match, the kick-off day and time in Hoima time, the venue, and a countdown that goes down every second. The last women's result and the last men's result show the score with Abarusura first and whether it was won, lost or drawn. Choosing a result opens Fixtures.
Failure paths:
- Loading: the strip says "Loading fixtures".
- No fixtures entered: "No fixture set yet" and "No result yet".
- Directus is down or does not answer in 10 seconds: the strip says the fixtures could not load and offers Retry. Retry loads them once Directus answers.
- Reduced motion on: the countdown still counts.
- Pause countdown: the numbers freeze and the kick-off text stays visible. Play countdown resumes them. The choice lasts for the visit, including a reload. A passed kick-off waits until Play before loading again.
- The countdown reaches zero: the strip loads again and shows the next fixture.
Covered by: frontend/e2e/matchday.spec.ts
