# Journey: club staff publish a match or event album
User: club media person with a Directus staff account
Steps:
1. Sign in to the Directus admin and create an album with a title, match or event, and the date. It is saved as a draft.
2. Upload the photos, drag them into order and add YouTube links for the highlights.
3. Set the album to published.
Expect: The website's album loader returns the published album with its photos in the staff's order and its YouTube links, without a site rebuild. Each photo is served as a web-sized copy at most 1600px wide, and as a gallery thumbnail at most 480px wide, both without location metadata. Setting the album back to draft removes it and its photos from the public again.
Failure paths:
- Not signed in: albums, photo links and files cannot be created, changed or deleted.
- A visitor or an account without admin app access: draft albums, their photo links and their photos stay hidden, including GraphQL, aggregate counts, metadata and nested reads. File records and original files are refused; only the resized photo of a published album is served.
- A highlight link that is not an https YouTube link with a valid video id: Directus refuses the album and names the highlights field.
- An upload that is not a JPEG, PNG or WebP image, or is over 10 MB: Directus refuses it. Videos go to YouTube, not the CMS.
- Staff account: it can manage albums and files but cannot see other users, change settings or reach roles, policies or permissions.
Covered by: frontend/e2e/albums.spec.ts, frontend/e2e/directus-access.spec.ts, frontend/src/lib/albums-api.test.ts, frontend/src/lib/youtube.test.ts
