# Production cutover

The host owner handles DNS, nginx, TLS and deployment. Club staff publish albums in Directus. Preview and production have separate static releases but use the same CMS. **Publishing in Directus is not a preview-only action:** both sites show the same published content, without a site rebuild.

| Address | What it serves |
| --- | --- |
| `https://abarusurarugby.org` | The approved static build from `/var/www/abarusura-production` |
| `https://www.abarusurarugby.org` | Permanent redirect to the apex, preserving the path and query string |
| `https://abarusura-preview.fikia.app` | The preview build from `/var/www/abarusura-preview`, with `X-Robots-Tag: noindex, nofollow` |
| `https://abarusura-cms.fikia.app` | The existing Directus admin, APIs and album images |

## Host owner checklist

1. Confirm the Fikia host's public addresses and save the current web DNS records for both names. Change only the web records: point the apex to the host and `www` to the apex. Publish an AAAA record only if the host serves this site over IPv6. Leave mail and other records alone.
2. Add a dedicated nginx site for the two public names and obtain a certificate covering both through the host's existing certbot renewal setup. Redirect HTTP to HTTPS. Keep preview and CMS virtual hosts unchanged. Reuse the preview's static-route and 404 handling so extensionless paths like `/gallery/album` resolve and missing paths still return HTTP 404. Keep `noindex` on preview only. Follow the [server safety rules](../directus/README.md#safety-rules); do not restart shared nginx or alter the CMS secrets or volumes.
3. Roll out the updated Directus origin allowlist through the normal factory deployment and confirm CMS health. Build with `VITE_DIRECTUS_URL=https://abarusura-cms.fikia.app`. Have the factory owner provision a separate, explicit production promotion step: verify the build on preview, then promote that same artifact to the production directory. A routine preview deploy must not replace it. Keep the previous known-good production build available for rollback.
4. Before announcing the domain, check HTTPS on both names and confirm `/gallery/album?id=…` redirects from `www` without losing its query. On the apex, check `/`, `/fixtures`, `/gallery`, a published album link and a missing page. Confirm fixtures and thumbnails load in a signed-out browser, the page's `og:url` uses the apex, and the apex does not return `noindex`. Check that preview still works and still returns its noindex header.
5. Check CORS on `https://abarusura-cms.fikia.app/items/albums?limit=1` and `/items/fixtures?limit=1`: each approved site origin should get its own `Access-Control-Allow-Origin` header. A request with `Origin: https://example.org` should not get that header. Keep the existing Content-Security-Policy allowances for CMS requests, images and the on-demand YouTube player.

## First album

1. Choose one approved match or event from the club's Drive folder. Use its real title and date. Keep originals out of Git; export JPEG, PNG or WebP as needed, within the [CMS upload and image size limits](../directus/README.md#publish-an-album).
2. In Directus, create a draft, upload the photos in the intended order and review them as staff. Once ready for both sites, publish it. Check the gallery card, photo order and full-screen view in a signed-out mobile browser, then repeat in batches for the remaining albums.
3. To withdraw an album, set it back to draft. Previously cached image copies can remain for up to one hour.

## Rollback

If HTTPS, routing or CMS requests fail, stop promotion. Restore the previous static production release without touching the CMS data. For a first cutover with no prior release, restore the saved web DNS records and remove the new site from service. Confirm that preview still serves fixtures and the gallery, and that the CMS health endpoint returns `pong`. If the CMS deployment itself fails its health check, use the existing factory rollback.
