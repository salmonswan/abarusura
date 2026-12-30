# Staging-only static release

This procedure replaces only the static site served at `https://abarusura-preview.fikia.app` from `/var/www/abarusura-preview`. It does not change Directus, production files, DNS, TLS, or nginx. For the shared Directus change, production promotion, DNS, TLS and nginx, continue with the [full production cutover runbook](production-cutover.md).

## Prepare and approve

1. Record the full commit SHA from `main`. Build from a clean export of that commit with Node 24, `npm ci`, and `VITE_DIRECTUS_URL=https://abarusura-cms.fikia.app npm run build` in `frontend/`.
2. Check that the generated home and gallery pages publish `og:url` on `https://abarusurarugby.org` and that the client build uses the shared CMS URL. Package only the contents of `frontend/build/` and record the archive's SHA-256. Do not package the checkout or an environment file.
3. Before a live run, the owner approves the target commit and identifies the staging-only account and release command. The command must be limited to the preview release and its rollback; do not use a general-purpose deploy command that also updates Directus. If this command is not provisioned, stop before uploading or changing anything on the host.

## Install and verify

1. Verify the uploaded archive against the recorded checksum. Unpack it into a fresh release directory, not into the served directory. Preserve the currently served release. Switch the preview to the new release using the approved command, with the previous release available to switch back. Do not delete the previous release as part of the switch.
2. Over public HTTPS, confirm `/`, `/fixtures`, `/gallery`, and `/gallery/album?id=1` return `200`, an unknown path returns `404`, and staging still sends `X-Robots-Tag: noindex, nofollow`. Confirm the `/gallery` `og:url` is `https://abarusurarugby.org/gallery`.
3. Confirm the CMS health endpoint returns `pong`, and that CMS requests for fixtures and albums accept the staging browser origin. In a signed-out browser, check that both pages show their data or a valid empty state, not a loading error. Report the commit, checksum, and results. A static staging deployment does not verify production-origin CORS or authorize a production promotion.

## Rollback

If a post-switch smoke check fails, use the staging command to restore the prior release. Repeat the route, indexing, and CMS checks against staging and report the failed check. Leave the shared CMS and production untouched.
