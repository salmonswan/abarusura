# Production cutover

This runbook covers the full cutover from staging to the public domain, including the manual fallback when the factory is unavailable. Agents may run the [staging-only static release](staging-release.md) through an owner-approved procedure. For production, follow the separate approval gate below. Preview and production use the same CMS: publishing an album makes it live on both sites without a rebuild.

| Address | What it serves |
| --- | --- |
| `https://abarusurarugby.org` | The approved static build from `/var/www/abarusura-production` |
| `https://www.abarusurarugby.org` | Permanent redirect to the apex, preserving the path and query string |
| `https://abarusura-preview.fikia.app` | The preview build from `/var/www/abarusura-preview`, with `X-Robots-Tag: noindex, nofollow` |
| `https://abarusura-cms.fikia.app` | The existing Directus admin, APIs and album images |

## 1. Prepare and verify staging

1. Record the release commit from `main`, the static build archive checksum, the current release locations and the current web DNS records. Confirm the intended Fikia host addresses with the host owner.
2. Deploy and verify the build using the [staging release procedure](staging-release.md). Require working routes, the production `og:url`, and the staging `noindex` header. Keep this exact verified archive for promotion; do not rebuild it.

## Production approval gate

Before any production change, the owner must explicitly approve the release commit and planned changes to shared Directus, production files, DNS, nginx and TLS. Record the archive checksum, allowed commands and target paths, exact DNS changes, backup locations, and rollback steps with that approval. Use only the authorized host and DNS access; if either is unavailable, stop before making partial production changes. Approving this runbook or merging the policy is not approval for a particular cutover.

## 2. Update the shared CMS

1. Back up the database and uploads and retain the previous server configuration. Deploy the merged Directus origin allowlist through the factory if available. Otherwise, follow the approved [manual Directus upgrade](../directus/README.md#upgrade). Preserve the server environment file, volumes and existing published content.
2. Confirm `/server/ping` returns `pong`. Send requests to `https://abarusura-cms.fikia.app/items/albums?limit=1` and `/items/fixtures?limit=1` with each allowed `Origin`: `https://abarusura-preview.fikia.app` and `https://abarusurarugby.org`. Both endpoints must echo the requested allowed origin in `Access-Control-Allow-Origin`. Neither `https://www.abarusurarugby.org` nor `https://example.org` should get that header. Stop here if any check fails; DNS need not change for these checks.

## 3. Promote the site and switch DNS

1. Verify the archive checksum again and install that same artifact as a distinct production release under `/var/www/abarusura-production`. Preserve the previous production release, if any. A later staging deployment must not overwrite production files.
2. Prepare dedicated nginx virtual hosts for the two public names without changing preview or CMS. Reuse the preview's static route and 404 handling so extensionless paths work and missing paths return `404`. Keep `noindex` on preview only. Preserve the Content Security Policy allowances for CMS requests and images, and for the on-demand YouTube player. Follow the [server safety rules](../directus/README.md#safety-rules); validate nginx before each authorized reload and do not restart it.
3. In Porkbun, replace the parking web records: point the apex A record to the confirmed Fikia IPv4 address and `www` via CNAME to `abarusurarugby.org`. Publish an AAAA record only if the site is served over IPv6. Leave mail and verification records alone. Obtain and verify a certificate covering both public names through the host's existing certbot renewal setup. If using HTTP validation, serve the challenge before enabling the HTTPS redirect. Redirect HTTP to HTTPS and `www` to the apex, preserving the path and query string.

## 4. Verify before announcing

- Check HTTPS on both names. Confirm that `https://www.abarusurarugby.org/gallery/album?id=1` redirects to the apex with the path and query intact.
- On the apex, check `/`, `/fixtures`, `/gallery`, a published album link and a missing page. Verify the apex has no `noindex` header and that `og:url` uses `https://abarusurarugby.org`.
- In a signed-out browser, check fixtures and album thumbnails on a phone-sized view. Confirm staging still works and retains its `noindex` header. If there is no published album yet, follow the first-album steps before declaring the gallery verified.

## First album

1. Choose one approved match or event from the club's Drive folder. Use its real title and date. Keep originals out of Git; export JPEG, PNG or WebP as needed, within the [CMS upload and image size limits](../directus/README.md#publish-an-album).
2. In Directus, create a draft, upload the photos in the intended order and review them as staff. Once ready for both sites, publish it. Check the gallery card, photo order and full-screen view in a signed-out mobile browser, then repeat in batches for the remaining albums.
3. To withdraw an album, set it back to draft. Previously cached image copies can remain for up to one hour.

## Rollback

If HTTPS, routing or CMS requests fail, stop the cutover and do not announce the domain. Restore the previous static production release without touching CMS data. On a first cutover with no previous release, restore the saved web DNS records and take the new public site out of service; DNS caches may retain the old answer until its TTL expires. If the CMS change caused the failure, use the factory rollback or the [approved manual restore procedure](../directus/README.md#restore-or-roll-back), as appropriate. Verify that staging still serves fixtures and the gallery and that the CMS returns `pong`.
