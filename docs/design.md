# Design

The site for Abarusura RFC, a community rugby club in Hoima. Open `docs/design/prototype.html` in a browser to see and click the agreed design. The prototype is the reference. This file names the rules it follows.

Fixtures, scores and dates in the prototype are made up. The real ones come from Directus.

## Feel
- Heritage first. The club is named after the soldiers of Omukama Kabalega, and the site says so with pride.
- Alive. Pages move when you navigate, and the home page opens on moving photos. Motion never hides content.
- Matchday is one glance away. The next fixture and the last results sit right under the opening photo.

## Colours
| Name | Value | Use |
|---|---|---|
| navy | `#0C1432` | page background, text on light panels |
| navy2 | `#141f4a` | gradient end on page headers |
| line | `#1f2a55` | borders and dividers on navy |
| red | `#E62529` | buttons and other fills, the next-fixture panel, the active tab line, the current page underline, red text on white, red text 24px and larger |
| text red | `#F72529` | red text smaller than 24px on navy: kickers, tags, month labels |
| mist | `#cfd3e6` | body text and nav links on navy |
| white | `#ffffff` | headings on navy, light panels |

Measured with the WCAG formula. On navy `#0C1432`: red 4.01:1, so it is not used for small text; text red 4.52:1. On white, text red is 4.00:1, so red text on white uses red, which is 4.51:1. White on red is 4.51:1. The unlit value grey `#6f7799` is 4.11:1 on navy, so it is only used at 24px or larger.

Result pills: won `#e6f4ea` on `#1e6b35`, lost `#fde8e8` on `#a3171a`, upcoming `#eef0f6` on navy. Drawn and Played use the Upcoming style, `#eef0f6` on navy. Text and background pairs must meet WCAG 2.2 AA contrast.

## Type
- Headings, the club name, scores and values: Oswald 500 and 700, upper case, letter spacing 0.02em. Fallbacks: Impact, "Arial Narrow", sans-serif.
- Body: the system font stack.
- Kickers (the small line above a heading): text red, 13px, bold, letter spacing 0.25em, upper case.

Oswald 500 and 700 are served from the site, from `frontend/static/fonts/`, with the licence `OFL.txt` next to the files. Pages make no request to Google Fonts. The prototype links Google Fonts; the site does not.

## Spacing
- Use an 8px base for layout spacing across the site. Share a scale of 8, 16, 24, 32, 40, 48, 64, 80 and 96px in the global stylesheet rather than choosing gaps and insets per page. Use 4px only for tightly related details such as a label and its value.
- Start with 16px page gutters on phones, 24px at tablet widths and 40px on desktop. Let section spacing grow with the viewport, not at the expense of readable content width or reflow at 320px.
- The grid governs spacing, not font metrics, borders, focus outlines, image ratios, the 12px stripe or measured header offsets. Keep touch targets large and keyboard focus clear below the sticky header. These spacing rules take precedence over older values in the prototype.

## The stripe
A 12px band of diagonal red and navy stripes, `repeating-linear-gradient(135deg, red 0 10px, navy 10px 20px)`. It sits under the header and stays still during page transitions.

## Layout
- **Header** on every page: the logo on a white disc (64px, 72px from 960px up), the club name, then Our story, Fixtures, Gallery, Academy, Kabalega 7s, Partners, and a red "Join the club" button. The current page has a red underline.
- **Home:**
  1. The opening photo, full width, with a dark gradient from the left. Over it: the kicker "HOIMA · BUNYORO-KITARA · SINCE 2025", the heading "Kabalega's warriors play rugby", one line about the club, and two buttons: "Train with us" and "Our story".
  2. The matchday strip in three panels: the next fixture in red with a live countdown, then the last women's result and the last men's result on white. The next fixture panel gives the team in its tag, the match, the kick-off day and time as text, the countdown and the venue if set. Any team can be the next fixture. A panel with a result links to `/fixtures`. It shows the score with Abarusura first, then "v OPPONENT, won", "lost" or "drawn". An empty result panel says "No result yet" and has no link or score. The academy has no last result panel.
  3. The stripe.
  4. The values band: Discipline, Integrity, Determination, Dedication, Diligence. Unlit values are `#6f7799`, lit values white, at 24px or larger.
  5. The latest album: an h2 "Latest album" and one white card with navy text linking to `/gallery/album?id=ID`. It shows the cover thumbnail (first photo in staff order, lazy, none if the album has no photos), the title, Match or Event and the Kampala date. The latest is the published album with the newest date, the lower id on a shared date. With no published album, a failed request or scripts off, the section is not shown.
  6. Three story links: The name, The academy, Kabalega 7s.
  7. The footer: "© YEAR Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima". YEAR is the year the site is built, in Kampala time.
- **Fixtures:** a page header with the season kicker, the stripe, the tabs All, Men, Women and Academy, then fixtures grouped by month. Each row has the date and time, the match or score, the team and home or away, and a pill (Upcoming, Won, Lost, Drawn, Played).
  - The pill comes from the data: both scores set gives Won, Lost or Drawn. Without both scores, kick-off passed gives Played and kick-off still ahead gives Upcoming. One score alone counts as unscored.
  - The match line puts the home side first: "Abarusura v Fort Portal" at home, "Kasese 19 - 17 Abarusura" away. An event with a title shows the title.
  - Fixtures still to come show first, soonest first, then results, most recent first. Rows are grouped by consecutive month, so a month can appear again in the results. Month labels carry the year: "DECEMBER 2026".
  - Dates and times are in Hoima time (`Africa/Kampala`) for every visitor: "Sun 6 Dec", "14:00". This also applies to the matchday strip.
  - The tabs follow the ARIA tabs pattern: one tab stop, arrow keys move focus and selection, and the tab panel is labelled by the selected tab.
- **Our story:** a scroll down a pitch with TRY, 22, HALF, 22, TRY lines. A ball moves from try line to try line as you scroll. Each step changes the picture beside it: 1890s the Abarusura, 2025 seven social workers, Today the academy (the 8 schools count up), Next the Kabalega 7s. The first picture is the logo, then steps use the photos in list order from `frontend/src/lib/photos.ts`.
  - Dimmed steps change colour, not opacity, and still meet 4.5:1. With reduced motion nothing fades or counts: the count shows 8, the ball and the picture still follow the step.
  - With scripts off every step is fully readable, the count shows 8 and the first stage picture shows. Only the current stage picture is exposed to screen readers. On small screens each step has its own picture above its text.
  - The red end band has the kicker "TRY LINE", the heading "Run with the warriors" and a white "Come to training" button linking to `/fixtures`.
- **Album photo theatre:** keep the thumbnail grid for scanning. A **View in theatre** button opens the first photo, and a thumbnail opens its own photo. The viewer uses a dark navy stage, shows the whole image without cropping, and keeps Close, Previous, Next and the photo count visible. A compact, horizontally scrollable filmstrip highlights the current photo and lets visitors jump without stepping through the whole album. Load small filmstrip thumbnails near the viewport and only the current photo and its immediate neighbours at web size. Keep swipe, keyboard navigation, Escape and focus restoration; do not autoplay. On very short screens, make the filmstrip collapsible so it cannot squeeze out the photo or controls.
- **Album highlights:** YouTube highlights sit under an h2 "Highlights" after the album description. Each is a 16:9 navy box with a red play disc and its name in white, and a navy focus outline on white like the photo thumbnails, with a "Watch on YouTube" link under it. Nothing loads from YouTube until a visitor presses play; then the box becomes the www.youtube-nocookie.com player in place. Nothing animates.
- Every inner page uses the same header, stripe and footer.

## Small screens
- Every page reflows at 320px wide with no sideways scroll.
- Below 960px wide the nav wraps onto its own row under the logo and club name, with no menu button and no script.
- Below 960px the header is not sticky. From 960px up it is sticky, 93px tall (`--header-h`), and the page sets `scroll-padding-top` to its height so it never covers the focused element.
- The opening heading scales down with the screen width.
- Our story: below 960px the pitch is a narrow sticky strip on the left and each step shows its picture above its text. From 960px up the stage sticks under the header, at `top: var(--header-h)`.

## Motion
- **Page transitions** use view transitions. The old page fades left in 0.28s, the new one slides in from the right in 0.45s. The header and stripe stay put.
- **Opening photo:** the photos cross-fade every 6s with a slow zoom. Progress bars show the time on each photo.
- **Values band:** each value lights up in turn when the band scrolls into view.
- **Rules:**
  - Nothing is hidden until an animation runs. With scripts off or motion off, every word stays readable and the opening's first photo remains visible. Story pictures follow the layout rules above.
  - Anything that moves for more than 5 seconds has a Pause button. The opening's choice is kept for the visit in sessionStorage under `abar-paused`.
  - The opening's Pause button is a small round icon (pause bars or play triangle), 40px, in the bottom-right corner of the photo. Only its white border is quieter at rest (50% opacity), becoming fully opaque when hovered or keyboard-focused. The white icon stays fully opaque on an 80% navy backing for contrast over bright photos. Its accessible name changes between Pause and Play. It has no `aria-pressed`.
  - The zoom, cross-fade and Pause button start only when the script runs. With scripts off nothing moves.
  - With `prefers-reduced-motion: reduce`, there are no animations, transitions or view transitions. The opening shows the first photo only, with no Pause button.
  - The countdown updates every second with reduced motion on too, because it is information and not decoration. Its numbers have `aria-live="off"`; the kick-off day and time remain available as text.
  - The countdown has its own 40px round icon control in the next fixture panel's top-right corner, with white pause bars or a play triangle on an 80% navy backing. Its accessible name changes between "Pause countdown" and "Play countdown". This provides a pause for auto-updating content under WCAG 2.2.2. The choice is kept for the visit in sessionStorage under `abar-countdown-paused`, separate from the opening's choice. Pausing freezes the numbers; playing resumes from the current time. When the running countdown reaches kick-off, the strip fetches again to show the next fixture.

## Pictures
- The logo is in `frontend/static/images/logo.png`.
- The club has confirmed consent for all photos. Committing the files is a later task, so `*.jpg` in `frontend/static/images/` stays git-ignored until then.
- Build the opening and the story steps so they work with no photo: the navy background and gradient stand in. The photo list should be easy to change in one place.
- Every picture needs alt text that says what it shows. The logo's alt text is the club name. Never name a child under a photo.

## States
Every part that reads from Directus (fixtures, results, partners) shows loading, empty and error states besides the data. Never fall back to made-up data.

For the matchday strip and Fixtures:
- Loading says "Loading fixtures" and sets `aria-busy` on the region, with no moving skeleton.
- A request with no answer after 10 seconds counts as an error. The error says "The fixtures could not load." and offers a Retry button that fetches again.
- Retry moves focus to its named region: Matchday for the matchday strip, or Fixtures for the fixture list. Both regions have `tabindex="-1"`, so neither is a Tab stop. Focus stays there while loading and after data, an empty response or another error (WCAG 2.4.3).
- The first load and the countdown refetch never move focus.
- Each region has one persistent polite status line. It announces each failure once. A successful load stays quiet.
- On Fixtures an empty list says "No fixtures yet". When fixtures exist but a team tab has none, it says "No men's fixtures yet", "No women's fixtures yet" or "No academy fixtures yet" for that tab.
- In the matchday strip the next fixture panel says "No fixture set yet" and each empty result panel says "No result yet".
- The prerendered HTML holds the loading state and a `<noscript>` line: "Turn on JavaScript to see fixtures."
