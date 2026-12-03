# Journey: a visitor opens the site
User: anyone with a browser, no account
Steps:
1. Open the site.
2. Scroll to the foot of the home page.
Expect: The page loads with the title "Abarusura RFC". The header shows the club logo on a white disc, large enough to see on a phone, the club name, the links Our story, Fixtures, Academy, Kabalega 7s and Partners, and "Join the club". The opening shows the kicker, the heading "Kabalega's warriors play rugby", the line about the club and the buttons "Train with us" and "Our story". Below it come the matchday strip, the stripe, the five values, the three story links and the footer, which starts with "©" and the year the site was built and ends with "Hoima, Uganda".
Failure paths:
- Scripts off: every word, the first photo, the values and the links are visible. The strip says to turn on JavaScript to see fixtures.
- No photo files: the navy background and gradient stand in, and the first photo's alt text is still read out.
- Directus is down: the strip says the fixtures could not load and offers Retry. The rest of the page works. The smoke test fails, so a broken setup cannot pass the gates.
Covered by: frontend/e2e/smoke.spec.ts, frontend/e2e/home.spec.ts, frontend/e2e/matchday.spec.ts, frontend/e2e/shell.spec.ts
