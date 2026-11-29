# Journey: a visitor reads the club's story
User: anyone with a browser, no account
Steps:
1. Choose "Our story" in the header.
2. Scroll down through the story.
3. Choose "Come to training".
Expect: A ball moves down the pitch from one try line to the other as the page scrolls. The steps 1890s, 2025, Today and Next each become current in turn and the picture beside them changes. At Today the 8 schools count up to 8. The story ends on "Run with the warriors" and the "Come to training" button.
Failure paths:
- Reduced motion on: nothing fades or counts. The count shows 8, the ball and picture still follow the step.
- Scripts off: every step is readable, the count shows 8 and the first picture shows.
- No photo files: the navy stand-in shows and the text is readable.
- Phone 320px wide: no sideways scroll, each step shows its picture above its text.
Covered by: frontend/e2e/story.spec.ts
