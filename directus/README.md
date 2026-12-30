# Directus

Directus 12.7.0 and Postgres run from the files in this directory. Fixture and album rows are not seeded. Run Compose commands from this directory unless shown otherwise.

## Laptop and CI

```sh
./make-env.sh
docker compose up -d
```

`make-env.sh` supplies development credentials. Keep it for laptops and CI, never for the server. `DIRECTUS_PORT` changes the loopback host port (default 8065). After a pull, run `docker compose up -d --force-recreate directus`.

## Server

The target is a shared Ubuntu host with host nginx and certbot. Directus lives at `https://abarusura-cms.fikia.app`; the static preview lives at `https://abarusura-preview.fikia.app`. The production frontend at `https://abarusurarugby.org` is a separate site on the same host; see the [owner cutover checklist](../docs/production-cutover.md). Follow the safety rules below.

### Where things live

- CMS: `/opt/abarusura/directus`. It holds the two Compose files, `schema/`, `migrations/`, `extensions/` and the server `.env`.
- Served site: `/var/www/abarusura-preview`. It holds the static build, which host nginx serves.

### Deployments

Routine Directus deployments go through the factory. The factory connects to the host as a dedicated deploy user and runs one fixed script there. The script:

1. backs up the database and the uploads,
2. swaps in the new release,
3. checks health (`/server/ping` must return `pong`),
4. rolls back to the previous release and backup if the health check fails.

The manual steps in this README are a fallback, not the normal way to deploy. The host owner may run them or explicitly approve an operator to run them as part of the [production cutover](../docs/production-cutover.md#production-approval-gate).

### Safety rules

- Routine deploys do not touch nginx. An explicitly approved production cutover may change only the dedicated production virtual hosts under the [cutover runbook](../docs/production-cutover.md). Validate before reloading and never restart shared nginx.
- Never touch the server `.env`: do not overwrite, copy over, print or regenerate it, and never run `make-env.sh` there.
- Never run `docker compose down -v`: it deletes the database and uploads volumes.

### First-time setup (done)

The host owner did these steps once when the server was set up. They are kept for reference. Do not repeat them on the running server.

Do not copy a laptop `.env`. On the server, the host owner wrote `/opt/abarusura/directus/.env` by hand, with mode 600. Never run `make-env.sh` there. Generate separate strong random values with `openssl rand -hex 32`; store the real values safely. Required entries are:

```dotenv
DB_PASSWORD=<separate random database password>
DIRECTUS_SECRET=<separate random signing secret>
ADMIN_EMAIL=<administrator email>
ADMIN_PASSWORD=<separate random administrator password>
```

Keep this file out of git. Do not replace an existing server's database password or signing secret during an upgrade. The bootstrap admin entries create the first administrator; changing them is not a password reset.

```sh
cd /opt/abarusura/directus
chmod 600 .env
docker compose -f docker-compose.yml -f docker-compose.server.yml config
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d
curl -fsS http://127.0.0.1:8065/server/ping
```

Expect `pong`. Port 8065 is free on the target host. Leave `DIRECTUS_PORT` unset there: the base file publishes only `127.0.0.1:8065`, not a public interface. The override adds no second port, enables the in-memory rate limiter and restarts both services unless stopped. See the safety rules above about `down -v`.

### Host nginx and TLS

The host owner did this setup once for the CMS. Do not repeat it during deploys; the steps stay here for reference.

Point the CMS DNS record at the host. Add a dedicated site file, not a replacement for the shared nginx configuration. Before the certificate exists, use an HTTP-only server for this name with the ACME location below. Create `/home/phi/abarusura/acme` and allow nginx to traverse and read it. Validate and reload nginx, then obtain the certificate without restarting it:

```sh
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /home/phi/abarusura/acme -d abarusura-cms.fikia.app
```

After issuance, the site's complete configuration can be:

```nginx
server {
    listen 80;
    server_name abarusura-cms.fikia.app;

    location ^~ /.well-known/acme-challenge/ {
        root /home/phi/abarusura/acme;
    }
    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    server_name abarusura-cms.fikia.app;
    ssl_certificate /etc/letsencrypt/live/abarusura-cms.fikia.app/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/abarusura-cms.fikia.app/privkey.pem;

    # Raise this and the Directus upload limit together if larger uploads are needed.
    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:8065;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Run `sudo nginx -t && sudo systemctl reload nginx` after installing it. Never restart nginx on this shared host. Keep certbot renewal enabled, with a deploy hook that validates and reloads nginx after renewal, for example `sudo certbot renew --deploy-hook 'nginx -t && systemctl reload nginx'`. Preserve the host's existing renewal setup and other tenants.

## Upgrade

The factory deploy script does these steps on every deploy. Run them by hand only as an owner-approved fallback. Do the steps below in order. Compose commands need the server `.env` in place, because the Compose files interpolate `DB_PASSWORD`. Never print its values.

### 1. Back up

Back up the database before the swap. The dump holds password hashes, tokens and draft fixtures. Keep it outside `/opt/abarusura/directus` and outside any git checkout, so deploys and git never touch it, and make it readable by the owner only. Never commit it.

```sh
mkdir -p /home/phi/abarusura-backups
chmod 700 /home/phi/abarusura-backups
cd /opt/abarusura/directus
umask 077
BACKUP=/home/phi/abarusura-backups/directus-$(date +%Y%m%d-%H%M%S).sql
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T db pg_dump -U directus -d directus --clean --if-exists > "$BACKUP"
chmod 600 "$BACKUP"
ls -l "$BACKUP"
```

Album photos live in the `uploads` volume, not in the database, so back them up too. The archive holds every uploaded photo, drafts included, and may show children: treat it like the dump.

```sh
UPLOADS=/home/phi/abarusura-backups/uploads-$(date +%Y%m%d-%H%M%S).tar
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T directus tar -C /directus/uploads -cf - . > "$UPLOADS"
chmod 600 "$UPLOADS"
ls -l "$UPLOADS"
```

Check that the file is not empty before you go on. Note the commit or copy of the Compose files that is running now; a rollback needs them. To test the restore steps, load a dump into a throwaway database first, not into production.

### 2. Put the new release in place

Put the new release files (the two Compose files and the complete `schema/`, `migrations/`, `extensions/fixture-rules/` and `extensions/album-rules/` directories) into `/opt/abarusura/directus`. Keep the server `.env` as it is. Do not copy files from a laptop.

### 3. Check proxy variables

Directus 12.7.0 honours `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` for outgoing requests. Check that the server injects none of them into containers before you start the new image:

```sh
cd /opt/abarusura/directus
docker compose -f docker-compose.yml -f docker-compose.server.yml config | grep -i proxy
grep -i proxies ~/.docker/config.json
```

Expect no output from either command. The `config` output contains secrets, so pipe it to `grep` and do not print it whole. If either command finds a proxy setting, remove it, or ask the host owner, before you start Directus.

### 4. Start

```sh
cd /opt/abarusura/directus
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --force-recreate directus
curl -fsS http://127.0.0.1:8065/server/ping
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$(docker compose -f docker-compose.yml -f docker-compose.server.yml ps -q directus)" | grep -i proxy
```

Expect `pong` from `curl` and no output from the last command. It filters the container environment for proxy variables and does not show the rest, which holds secrets. If it finds one, stop `directus` and remove the variable as in step 3.

### What runs at start

The start command runs bootstrap and custom migrations in `migrations/`, applies `schema/snapshot.yaml`, then starts Directus, which loads the `fixture-rules` and `album-rules` hooks. A plain `up -d` keeps a running container when only those bind-mounted files change. `--force-recreate directus` makes the start command run against the existing database. There is no upgrade step in the admin app.

Starting a new image also runs the Directus core migrations during bootstrap, before the custom `migrations/`. Directus 12.7.0, for example, runs "Add Openrouter Settings". These migrations change the database. That is why the backup comes first, and why a rollback needs both the restored database and the old image.

### Restore or roll back

The factory deploy script rolls back on its own when the health check fails. Use these steps by hand only as an owner-approved fallback. Restore the backup and run the previous image against it.

First set `BACKUP` to the dump file from step 1 (in a new shell, name the file in full) and check it. Do not go on if `ls` fails or shows a size of 0: stopping `directus` without a dump to load leaves the site down.

```sh
BACKUP=/home/phi/abarusura-backups/directus-YYYYMMDD-HHMMSS.sql
ls -l "$BACKUP"
```

Then stop `directus` and load the dump:

```sh
cd /opt/abarusura/directus
docker compose -f docker-compose.yml -f docker-compose.server.yml stop directus
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T db psql -U directus -d directus -v ON_ERROR_STOP=1 -1 < "$BACKUP"
```

Then put back the previous release files in `/opt/abarusura/directus`, keeping the server `.env`. The old image must run against the old database. Then recreate `directus` and check it:

```sh
cd /opt/abarusura/directus
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --force-recreate directus
curl -fsS http://127.0.0.1:8065/server/ping
```

Expect `pong`. To restore album photos as well, set `UPLOADS` to the archive from step 1 and unpack it into the volume while `directus` runs:

```sh
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T directus tar -C /directus/uploads -xf - < "$UPLOADS"
```

If the restore fails on objects the newer image created, drop and recreate the database with `directus` stopped, then load the dump again:

```sh
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T db dropdb -U directus --maintenance-db=postgres directus
docker compose -f docker-compose.yml -f docker-compose.server.yml exec -T db createdb -U directus --maintenance-db=postgres -O directus directus
```

## Schema changes

All schema lives in the repo. Applying the snapshot removes collections and fields made by hand in the admin at the next start, including their data. Make schema edits only on a disposable development database, then export the snapshot before recreating the container:

```sh
docker compose exec directus node cli.js schema snapshot --yes /tmp/s.yaml
docker compose cp directus:/tmp/s.yaml schema/snapshot.yaml
```

A new Directus image needs a snapshot exported from that image in the same PR. Policy changes need a new migration file such as `migrations/abar002-NAME.mjs`; never edit an already applied migration.

## Add a staff user

Sign in to the CMS admin as an administrator. In User directory, create a user and select the **Club staff** role, not just a policy. Send the password by a separate channel. Staff can then enter and publish fixtures, add scores and publish albums without sharing the administrator account.

## Publish an album

1. In the CMS admin, open **Albums** and create an album. Fill in the title, choose `match` or `event`, and set the date. A new album is a draft.
2. Under **Photos**, upload or choose the photos and drag them into order. Albums of 50 photos are tested.
3. Under **Highlights**, add one row per video with a title and a YouTube link: `https://www.youtube.com/watch?v=…`, `https://m.youtube.com/watch?v=…`, `https://youtu.be/…` or `https://www.youtube.com/shorts/…`. Upload the video to the club's YouTube channel first; videos are never uploaded to the CMS. Any other link is refused.
4. Set the status to `published` and save. The album, its photos and its links are public from then on. Set it back to `draft` to take it down.

Check that the club has consent for every photo before you publish it. Photos may show children.

Uploads accept JPEG, PNG and WebP images of at most 10 MB (`FILES_MIME_TYPE_ALLOW_LIST` and `FILES_MAX_UPLOAD_SIZE`, matching nginx `client_max_body_size 10m`). Other files, including videos, SVG, HTML and iPhone HEIC photos, are refused; set the phone to save photos as JPEG ("Most Compatible") or export them as JPEG. Directus checks the type the browser declares, not the file contents. A file that is not really an image is never served to the public, because the photo route below only serves a resized copy that the image library could read. Uploads are stored in the `uploads` named volume, so they survive `up -d --force-recreate directus`. Do not use `down -v`: it deletes the volume.

The website reads published albums at runtime with `loadAlbums()` (`frontend/src/lib/albums-api.ts`), so a newly published or withdrawn album needs no site rebuild. Photos reach visitors only through `/album-photos/:fileId` on the CMS, served by the `album-rules` hook. It serves a file only while it belongs to a published album, and answers 404 with the same body for draft-album, unlinked and unknown files. It sends a WebP copy at most 1600 px wide, without EXIF or GPS metadata, with `Cache-Control: public, max-age=3600`, so a takedown reaches visitors within an hour. Images wider or taller than 6000 px (`ASSETS_TRANSFORM_IMAGE_MAX_DIMENSION`) cannot be resized and are not served. The gallery asks for `/album-photos/:fileId?size=thumb`, a WebP copy at most 480 px wide, with the same gating, metadata stripping, headers and cache. Smaller photos are not enlarged. Any other `size` value, or a repeated `size`, gets the same 404; other query parameters such as `width` or `format` are ignored, so visitors cannot ask for other sizes.

## Access rules

ASVS V8.1.1 and V8.1.2:

| Account | Allowed access |
| --- | --- |
| Public | Read published fixtures and published albums with their photo links (`albums_files`) only. Album photos only through `/album-photos/:fileId`. No writes, no access to files (`/files`, `/assets`), users or other collections. |
| Club staff | Create, read, change and delete fixtures, albums, album photo links and files, including drafts and every field. Read folders. The admin app's minimum reads, including their own user and project settings. No other users and no settings changes. |
| Admin | Full administration, including draft fixtures. |
| Everyone, including admin | A men's or women's fixture needs a nonblank opponent. The `fixture-rules` hook enforces this on create and update. Academy events may omit it. |
| Everyone, including admin | An album's kind is `match` or `event`, and each highlight is an https YouTube link with a valid video id. The `album-rules` hook enforces this on create and update (400 `INVALID_PAYLOAD`). |

Directus Core without a licence (checked on 12.7.0) drops permissions with filters, validation, presets or a field list other than `'*'`. Public therefore has a plain read permission on `fixtures` with fields `'*'`. Public reads `albums` and `albums_files` the same way (`migrations/abar002-album-policies.mjs`). The `fixture-rules` and `album-rules` hooks, not filtered permissions, restrict reads to published rows (for `albums_files`, rows whose album is published) and removes draft meta counts for anyone who is neither an admin nor has admin app access (`accountability.app`). **Any future role given app access sees drafts.** Do not give app access to a role that should see only published fixtures.

`frontend/e2e/directus-access.spec.ts` checks that the Public policy holds only the `fixtures`, `albums` and `albums_files` read rows, has neither admin nor app access, and that Public is refused system collections over REST and GraphQL. It also checks that REST and GraphQL aggregates, `groupBy` and `meta` never count draft fixtures or albums, and that nested reads never return draft albums or file records. `frontend/e2e/albums.spec.ts` covers staff album work, highlight links, upload limits and the photo route. A new default Public permission in a future Directus image fails that test.

The snapshot currently exposes only `id, status, kickoff, team, opponent, title, home_away, venue, score_for, score_against`. Fixtures contain no personal data. Because Public uses `'*'`, any future field is also public on published fixtures; review new fields for public exposure before adding them.

On published albums Public also reads `id, status, title, kind, date, description, highlights, photos` from `albums` and `id, albums_id, directus_files_id, sort` from `albums_files`. A file id alone gives Public nothing but the resized photo on the gated route; the file record (name, size, EXIF metadata, uploader) stays staff-only. Albums have no relation to fixtures or users, because nested reads of related collections skip the hooks' publish filter. Keep it that way, or add a test that a nested read cannot reach drafts.

## Frontend builds

Build the static site for preview and production with the same CMS URL, for example from `frontend/`:

```sh
VITE_DIRECTUS_URL=https://abarusura-cms.fikia.app npm run build
```

Without it, the build defaults to localhost and visitors see the fixture error state. Production and preview must allow `https://abarusura-cms.fikia.app` in `connect-src` and `img-src` alongside their existing Content-Security-Policy sources. They must also allow `frame-src https://www.youtube-nocookie.com`, or album highlights will not play.

The server override uses an explicit `array:` allowlist for `https://abarusura-preview.fikia.app` and `https://abarusurarugby.org`. The `www` host redirects to the apex and does not need CORS access. The site uses plain anonymous GET requests, so no SEARCH method or preflight is needed. `CORS_METHODS: GET` advertises GET for any OPTIONS preflight; OPTIONS is handled by the CORS middleware and need not be listed as an allowed request method. Same-origin CMS admin writes are unaffected. CORS is a browser rule, not authorization: other clients can still read published fixtures without an Origin header.

## Security advisories

Issue #70, checked 2026-12-15. The Docker Hub tag API (`/v2/repositories/<repo>/tags`, paginated with `name=12` for Directus and `name=17` for Postgres) still lists Directus 12.7.0 as the newest 12.x release. Its digest is unchanged and still matches `12.7`, `12` and `latest`. There is no `17.13-alpine`, but `postgres:17.12-alpine3.25` is available. It stays on Postgres 17.12 and ships BusyBox 1.38.0-r9 and OpenSSL 3.5.10-r0, replacing the affected packages for CVE-2026-140044 and CVE-2026-107494. The newer `17.12-alpine3.24` digest fixes OpenSSL but still ships affected BusyBox 1.37.0-r31, so Compose pins the 3.25 build. The local journey suite passed after starting the new image on the volume initialized by the previous pin.

`trivy image --skip-db-update --scanners vuln --ignore-unfixed` (Trivy 0.76.2, database updated 2026-12-15 UTC) found all issue #70 entries on the old pins and none of the ticket entries on the new Postgres pin. Trivy did not recognize Alpine 3.25 in its OS lifecycle list, so the Postgres fixes were also checked against the installed package versions with `apk list --installed`. Repeated lines refer to separate packages: busybox, busybox-binsh and ssl_client, or libssl3 and libcrypto3. The remaining decisions below cover the unchanged Directus digest. Check again when a new image is published and upgrade if it carries a fix.

On the pinned Directus digest, `docker run` confirmed no `httpd` among the 304 BusyBox applets and no `busybox-extras`. `ldd` showed no system libssl or libcrypto link for Node. There is one tar (7.5.23); the import search under `/directus` and `/usr/local/lib` found only the marketplace manager and two native build scripts. The cross-spawn imports are in execa, cross-env and the MCP SDK stdio client. Directus loads the CLI module that imports execa, but the only execa call is in the interactive `init` action, which Compose does not run. The other imports are not used by the Compose service. `WEBSOCKETS_ENABLED` is unset in the image and both Compose configurations and defaults to false. On the new Postgres pin, `httpd` and `busybox-extras` are also absent. Only Directus publishes a port, on loopback. Local access tests confirmed HTTP 404 for `/websocket` and 403 on both marketplace operations for visitors and Club staff, with the installed extension list unchanged. A separate HTTP request with WebSocket upgrade headers also returned 404.

"Accepted, admin-only" means visitors and Club staff cannot trigger the flaw, but an administrator who installs a crafted or compromised marketplace extension can. Until a Directus release ships a fixed tar, administrators should not install marketplace extensions.

| ID | Image | Package | Decision | Reason | Date checked |
| --- | --- | --- | --- | --- | --- |
| CVE-2026-107494 | `directus/directus:12.7.0` | libssl3, libcrypto3 3.5.9-r0 | Does not apply | Node 26.13.1 in the image bundles its own OpenSSL and does not link the system libssl or libcrypto (`ldd /usr/local/bin/node`). The running Directus processes are Node only (`docker compose top`). Node has no QUIC module enabled and Directus serves plain HTTP behind host nginx. | 2026-12-15 |
| CVE-2026-140252 | `directus/directus:12.7.0` | tar 7.5.23 | Does not apply | The flaw is in `UnpackSync`. Directus imports tar only in `extensions/lib/installation/manager.js`, which uses the async `extract`. That path runs only for marketplace installs (`POST /extensions/registry/install` and `reinstall`), which refuse anyone who is not an admin. Public and Club staff cannot trigger it. `sqlite3` and `node-gyp` list tar for native builds at install time only. Fixed in tar 8.0.0. | 2026-12-15 |
| CVE-2026-140044 | `directus/directus:12.7.0` | busybox, busybox-binsh, ssl_client 1.37.0-r31 | Does not apply | The flaw is in `httpd`, which this BusyBox does not include. `busybox-extras` is absent and neither Compose configuration runs `httpd`. Fixed in BusyBox 1.37.0-r32. | 2026-12-15 |
| CVE-2026-140234, CVE-2026-140235, CVE-2026-140236, CVE-2026-140238, CVE-2026-140239, CVE-2026-140244, CVE-2026-140245, CVE-2026-140246, CVE-2026-140247, CVE-2026-140248, CVE-2026-140249, CVE-2026-140250, CVE-2026-140251 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | These require an archive to reach tar's parser or extractor. The only runtime import is the async `extract` in `extensions/lib/installation/manager.js` for marketplace packages. The other imports are native build scripts (`node-gyp/lib/install.js` and `sqlite3/deps/extract.js`). `controllers/extensions.js` gates `POST /extensions/registry/install` and `reinstall` on admin access; both return 403 for visitors and Club staff. Fixed in tar 8.0.0. | 2026-12-15 |
| CVE-2026-140242 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | A non-finite PAX size drops entries on extraction and crashes when re-packing. Directus imports only `extract` from tar (`manager.js`) and never re-packs. Extraction runs only on the admin-only marketplace install path described above, where the effect is a broken install. Fixed in tar 7.5.24. | 2026-12-15 |
| CVE-2026-140240 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | Availability, not path escape: a small crafted archive uses up memory or CPU during extraction and can stall or crash the Directus process, which takes the fixture data off the site until it restarts. Only the admin-only marketplace install path above extracts archives, so only an administrator installing a crafted package can trigger it. Fixed in tar 8.0.2. | 2026-12-15 |
| CVE-2026-140230, CVE-2026-140231 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | Both can exhaust memory in code used by async `extract`. Only the admin-only marketplace path above calls it at runtime. Fixed in tar 8.0.0. | 2026-12-15 |
| CVE-2026-140229 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | The async parser can exhaust memory while decompressing an archive. Only the admin-only marketplace path above calls it at runtime. Fixed in tar 8.0.0. | 2026-12-15 |
| CVE-2026-137197 | `directus/directus:12.7.0` | cross-spawn 7.0.6 (fixed in 7.1.1) | Does not apply | The affected command escaping is Windows-only (`lib/parse.js`). Node reports `linux`, so that branch does not run. The Compose service does not call the cross-spawn import paths described above. | 2026-12-15 |
| CVE-2026-137198 | `directus/directus:12.7.0` | cross-spawn 7.0.6 (fixed in 7.1.0) | Does not apply | The affected argument escaping is also Windows-only. The image runs Linux and the Compose service does not call the cross-spawn import paths described above. | 2026-12-15 |
| CVE-2026-140241 | `directus/directus:12.7.0` | tar 7.5.23 | Does not apply | Availability, not path escape: tar crashes on a zstd header only when Node lacks native zstd. Node 26.13.1 in the image has it (`node -e 'console.log(typeof require("zlib").createZstdDecompress)'` prints `function`). Even then, only an administrator could feed tar an archive, through the marketplace install path above. Fixed in tar 8.0.0. | 2026-12-15 |
| CVE-2026-140009 | `directus/directus:12.7.0` | ws 8.21.0 (8.23.0 also present, fixed) | Does not apply | Directus resolves ws 8.21.0 and uses it only for its WebSocket and GraphQL subscription servers, which start only when `WEBSOCKETS_ENABLED` is true. The 12.7.0 default in `@directus/env` is `false`, and neither Compose file sets it; an upgrade request to `/websocket` gets 404. The only ws client is pm2's `@pm2/js-api`, used only when linking to PM2 Plus (pm2.io), which is not configured. Revisit this row before enabling WebSockets. | 2026-12-15 |
