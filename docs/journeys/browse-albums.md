# Journey: a fan browses match and event albums
User: fan or sponsor on a phone, often on slow or costly data
Steps:
1. Open Gallery from the main menu, or select the latest album on the home page.
2. See the published albums, newest first, each with its title, Match or Event, its date in Kampala time and a cover thumbnail.
3. Select an album.
4. Scroll through its photos and tap one. It opens full screen with the caption "Photo N of M" and the album title.
5. Swipe left for the next photo and right for the previous one, or use the Previous photo and Next photo buttons or the arrow keys.
6. Close the viewer with Close or Escape.
7. Play a match highlight without leaving the album.
8. Follow "Back to the gallery".
Expect: The album page shows the album title, its type, date and description, and its photos in the order staff set, each with alt text "Photo N of M, title". Photos load as small thumbnails (at most 480px wide, WebP, no location metadata), and only as they come near the screen, so a 50-photo album does not download every photo up front. The viewer shows the web copy (1600px WebP) of the photo tapped, and loads only that photo and the photos next to it, so each swipe downloads at most one more. A swipe needs at least 50px across, more across than up or down. Swiping stops at the first and last photo; the count never wraps. Closing leaves the address unchanged, keeps the album where it was and puts keyboard focus on the thumbnail of the photo last shown. The viewer shows the whole album title, even a 255-character one on a 390 by 844 phone. On a very short screen, such as 320 by 256 CSS px (400% zoom), a long title keeps about two lines and scrolls in place (it takes keyboard focus so it can be scrolled), so the photo and its controls stay on screen and no part of the title is lost. With reduced motion, photos change with no slide or fade. An album with highlights shows an h2 "Highlights" after the description and before the photos, with a 16:9 play button per highlight ("Play highlight: TITLE", or "Play highlight N of M" without a title) and a "Watch on YouTube" link to the canonical watch address. Nothing is requested from YouTube or Google until a play button is used. Playing swaps that button in place for the privacy-enhanced player from www.youtube-nocookie.com, moves focus to it and leaves the address unchanged; other highlights load nothing. Draft albums never appear.
Failure paths:
- Offline or the CMS fails: the gallery says "The albums could not load." and the album page says "The album could not load.", each with a Retry button.
- No albums published: the gallery says "No albums yet."
- A wrong, draft or removed album address: the page says "Album not found" with a link back to the gallery. A malformed id makes no request to the CMS.
- An album without highlights, or with only invalid links: no Highlights heading and no empty video player.
- YouTube refuses to embed a video: the "Watch on YouTube" link still opens it on YouTube.
- Scripts off: the page asks the visitor to turn on JavaScript to see the albums or photos, and shows no viewer and no highlight player.
Covered by: frontend/e2e/gallery.spec.ts, frontend/e2e/albums.spec.ts, frontend/src/lib/gallery.test.ts, frontend/src/lib/albums-api.test.ts, frontend/src/lib/youtube.test.ts
