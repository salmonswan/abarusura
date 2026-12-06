# Journey: a fan browses match and event albums
User: fan or sponsor on a phone, often on slow or costly data
Steps:
1. Open Gallery from the main menu, or select the latest album on the home page.
2. See the published albums, newest first, each with its title, Match or Event, its date in Kampala time and a cover thumbnail.
3. Select an album.
4. Scroll through its photos, then follow "Back to the gallery".
Expect: The album page shows the album title, its type, date and description, and its photos in the order staff set, each with alt text "Photo N of M, title". Photos load as small thumbnails (at most 480px wide, WebP, no location metadata), and only as they come near the screen, so a 50-photo album does not download every photo up front. Draft albums never appear.
Failure paths:
- Offline or the CMS fails: the gallery says "The albums could not load." and the album page says "The album could not load.", each with a Retry button.
- No albums published: the gallery says "No albums yet."
- A wrong, draft or removed album address: the page says "Album not found" with a link back to the gallery. A malformed id makes no request to the CMS.
- Scripts off: the page asks the visitor to turn on JavaScript to see the albums or photos.
Covered by: frontend/e2e/gallery.spec.ts, frontend/e2e/albums.spec.ts, frontend/src/lib/gallery.test.ts, frontend/src/lib/albums-api.test.ts
