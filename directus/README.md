# Directus

Directus 12.7.0 and Postgres run from the files in this directory. Fixture and album rows are not seeded. Run Compose commands from this directory unless shown otherwise.

## Laptop and CI

```sh
./make-env.sh
docker compose up -d
```

`make-env.sh` supplies development credentials. Keep it for laptops and CI, never for the server. `DIRECTUS_PORT` changes the loopback host port (default 8065). After a pull, run `docker compose up -d --force-recreate directus`.

## Server

The target is a shared Ubuntu host with host nginx and certbot. Directus lives at `https://abarusura-cms.fikia.app`; the static preview lives at `https://abarusura-preview.fikia.app`. Follow the safety rules below.

### Where things live

- CMS: `/opt/abarusura/directus`. It holds the two Compose files, `schema/`, `migrations/`, `extensions/` and the server `.env`.
- Served site: `/var/www/abarusura-preview`. It holds the static build, which host nginx serves.

### Deployments

Deployments go through the factory. Nobody copies files from a laptop. The factory connects to the host as a dedicated deploy user and runs one fixed script there. The script:

1. backs up the database and the uploads,
2. swaps in the new release,
3. checks health (`/server/ping` must return `pong`),
4. rolls back to the previous release and backup if the health check fails.

The manual steps in this README are a fallback for the host owner, not the normal way to deploy.

### Safety rules

- Never touch nginx: no edits, no replacements, no restarts.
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

The host owner did this setup once and it is done. Deploys and maintainers never touch nginx (see the safety rules above). The steps stay here for reference.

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

The factory deploy script does these steps on every deploy. Run them by hand only as the host owner's fallback. Do the steps below in order. Compose commands need the server `.env` in place, because the Compose files interpolate `DB_PASSWORD`. Never print its values.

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

The factory deploy script rolls back on its own when the health check fails. Use these steps by hand only as the host owner's fallback. Restore the backup and run the previous image against it.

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

## The preview site

Build the static preview with `VITE_DIRECTUS_URL=https://abarusura-cms.fikia.app`, for example from `frontend/`:

```sh
VITE_DIRECTUS_URL=https://abarusura-cms.fikia.app npm run build
```

Without it, the build defaults to localhost and visitors see the fixture error state. A Content-Security-Policy on the preview host must include `https://abarusura-cms.fikia.app` in `connect-src` alongside its existing sources. It must also allow `frame-src https://www.youtube-nocookie.com`, or album highlights will not play.

The override uses `CORS_ORIGIN: array:https://abarusura-preview.fikia.app` to force a one-element allowlist. In Directus 12.7.0 (checked), a plain single-origin string emits that origin's header for every request; the array form omits the header for other origins.

CORS permits only `https://abarusura-preview.fikia.app`. The site uses plain anonymous GET requests, so no SEARCH method or preflight is needed. `CORS_METHODS: GET` advertises GET for any OPTIONS preflight; OPTIONS is handled by the CORS middleware and need not be listed as an allowed request method. Same-origin CMS admin writes are unaffected. CORS is a browser rule, not authorization: other clients can still read published fixtures without an Origin header.

## Security advisories

Advisories that the judge reports against the pinned images, with the decision for each. Neither image had a fixed build on 2026-12-03 (Docker Hub tag list, first checked 2026-12-02): `postgres:17.12-alpine` and `17-alpine` still point at the pinned digest and there is no `17.13-alpine`. The only other postgres 17.12 alpine build, `17.12-alpine3.23` (`sha256:57a828ad76b719bbed499fc30f71754bbe37d78c8c4c990a1a2096380b8d7ca5`), is older: trivy reports busybox 1.37.0-r30 and openssl 3.5.9-r0 there. `directus/directus:12.7.0` is still the newest 12.x release (`12.7`, `12` and `latest` point at the pinned digest). Installed and fixed versions come from `trivy image --scanners vuln --ignore-unfixed` (trivy 0.76.2, the judge's version) on the pinned digests, last run 2026-12-03. Runtime checks used a local stack (`docker compose up -d`, then `docker compose top`); on 2026-12-03 the image facts (no BusyBox `httpd`, package versions, Node zstd and OpenSSL linking, one tar 7.5.23) were confirmed again with `docker run` on the pinned digests. All of this was checked again on 2026-12-03 for the repeat report in issue #48: the tag list, the pinned digests, the trivy results for every row below and the image facts are unchanged. It was checked once more on 2026-12-03 for issue #54, which lists the same 22 findings (ID and image) as the rows below. The Docker Hub tag list is unchanged: `postgres:17.12-alpine`, `17-alpine` and `17.12-alpine3.24` point at the pinned digest, `17.12-alpine3.23` is the older build above, and there is no `17.13-alpine`; `directus/directus:12.7`, `12` and `latest` point at the pinned digest and there is no 12.x release after 12.7.0. So no image was upgraded. `trivy image --skip-db-update --scanners vuln` (trivy 0.76.2, database updated 2026-12-02) on both pinned digests gives the same installed and fixed versions as the rows below. `docker run` on the pinned digests confirmed the image facts again: busybox, busybox-binsh and ssl_client 1.37.0-r31, libssl3 and libcrypto3 3.5.9-r0, no BusyBox `httpd` applet, no `busybox-extras`, Node 26.13.1 not linking the system libssl or libcrypto and with native zstd, one tar 7.5.23, and three files that import tar. A local stack confirmed the runtime facts: the `db` service publishes no port and has `ssl` off, `WEBSOCKETS_ENABLED` is not set and `/websocket` gives 404, and Public gets 403 on marketplace install and reinstall. An earlier trivy run also reported tar CVE-2026-140230 and CVE-2026-140231 (fixed in tar 8.0.0) on the Directus image; the run for issue #54 did not list them. Issue #58 lists them, so they now have a row. It was checked again on 2026-12-03 for issue #58, which lists the 22 findings above plus these two. The Docker Hub tag list (Docker Hub API) is unchanged: `postgres:17.12-alpine`, `17-alpine` and `17.12-alpine3.24` point at the pinned digest, `17.12-alpine3.23` is the older build above, and there is no `17.13-alpine`; `directus/directus:12.7.0`, `12.7`, `12` and `latest` point at the pinned digest and there is no 12.x release after 12.7.0. So no image was upgraded. `trivy image --skip-db-update --scanners vuln` (trivy 0.76.2, database updated 2026-12-03) on both pinned digests gives the same installed and fixed versions as every row below, including CVE-2026-140230 and CVE-2026-140231 (tar 7.5.23, fixed 8.0.0). It was checked again on 2026-12-06 for issue #63, which lists the 25 findings (ID and image) of the rows below plus three new ones: tar CVE-2026-140229 and cross-spawn CVE-2026-137197 and CVE-2026-137198 on the Directus image. Repeated lines in the issue are separate packages of the same image (busybox, busybox-binsh and ssl_client; libssl3 and libcrypto3), not separate findings. The Docker Hub tag list (Docker Hub API) is unchanged: `postgres:17.12-alpine`, `17-alpine`, `17.12-alpine3.24` and `17-alpine3.24` point at the pinned digest, `17.12-alpine3.23` is the older build above, and there is no `17.13-alpine`; `directus/directus:12.7.0`, `12.7`, `12` and `latest` point at the pinned digest and there is no 12.x release after 12.7.0. So no image was upgraded. `trivy image --skip-db-update --scanners vuln --ignore-unfixed` (trivy 0.76.2, database updated 2026-12-06) on both pinned digests gives the same installed and fixed versions as every earlier row below, so those rows are unchanged apart from the date. `docker run` on the pinned digests confirmed the image facts again: busybox, busybox-binsh and ssl_client 1.37.0-r31, libssl3 and libcrypto3 3.5.9-r0, 304 BusyBox applets with no `httpd`, no `busybox-extras`, Node 26.13.1 not linking the system libssl or libcrypto and with native zstd, one tar, and ws 8.21.0 and 8.23.0. A local stack confirmed that `docker compose top` shows only the `postgres` processes and, for Directus, `node docker-entrypoint.cjs`, `pm2-runtime` and `node /directus/cli.js`, and that Public gets 403 on marketplace install and reinstall. Note that BusyBox `grep` in the image has no `--include` option; the import searches below use `find /directus /usr/local/lib \( -name '*.js' -o -name '*.cjs' -o -name '*.mjs' \) -type f -exec grep -lE ... {} +`. Check again when a new image is published and upgrade if it carries the fix. Remove a row once the judge no longer reports it.

"Accepted, admin-only" means visitors and Club staff cannot trigger the flaw, but an administrator who installs a crafted or compromised marketplace extension can. Until a Directus release ships a fixed tar, administrators should not install marketplace extensions.

| ID | Image | Package | Decision | Reason | Date checked |
| --- | --- | --- | --- | --- | --- |
| CVE-2026-107494 | `postgres:17.12-alpine` | libssl3, libcrypto3 3.5.9-r0 | Does not apply | The flaw is in OpenSSL's QUIC stack. Postgres uses OpenSSL only for TLS over TCP (`postgres` imports `TLS_method` and no QUIC symbols). SSL is off (`SHOW ssl` gives `off`) and the `db` service publishes no port; only Directus reaches it on the Compose network. Alpine fixed it in openssl 3.5.10-r0; no postgres 17 image with that build exists yet. | 2026-12-06 |
| CVE-2026-107494 | `directus/directus:12.7.0` | libssl3, libcrypto3 3.5.9-r0 | Does not apply | Node 26.13.1 in the image bundles its own OpenSSL and does not link the system libssl or libcrypto (`ldd /usr/local/bin/node`). Only `apk` and BusyBox `ssl_client` link them, and neither runs in the service. Node has no QUIC module enabled (`node:quic` is unknown) and Directus serves plain HTTP behind host nginx. | 2026-12-06 |
| CVE-2026-140252 | `directus/directus:12.7.0` | tar 7.5.23 | Does not apply | The flaw is in `UnpackSync`. Directus imports tar only in `extensions/lib/installation/manager.js`, which uses the async `extract`. That path runs only for marketplace installs (`POST /extensions/registry/install` and `reinstall`), which refuse anyone who is not an admin. Public and Club staff cannot trigger it. `sqlite3` and `node-gyp` list tar for native builds at install time only. Fixed only in tar 8.0.0, which no Directus release ships. | 2026-12-06 |
| CVE-2026-140044 | `postgres:17.12-alpine` | busybox, busybox-binsh, ssl_client 1.37.0-r31 | Does not apply | The flaw is in the BusyBox `httpd` applet. This BusyBox has no `httpd` applet: `busybox --list` (304 applets) does not include it, `busybox httpd` gives "applet not found", and `busybox-extras` is not installed (`apk info -e busybox-extras`). `docker compose top` shows only `postgres` processes. Neither Compose file starts `httpd`, and the `db` service publishes no port. Alpine fixed it in busybox 1.37.0-r32; no postgres 17 alpine image with that build exists yet. | 2026-12-06 |
| CVE-2026-140044 | `directus/directus:12.7.0` | busybox, busybox-binsh, ssl_client 1.37.0-r31 | Does not apply | Same BusyBox build as above: `busybox --list` has no `httpd`, `busybox httpd` gives "applet not found", and `busybox-extras` is not installed. `docker compose top` shows only `node docker-entrypoint.cjs`, `pm2-runtime` and `node /directus/cli.js`. The only published port is Directus itself (`127.0.0.1:8065->8055`), and neither Compose file starts `httpd`. Fixed in busybox 1.37.0-r32, which no Directus image ships yet. | 2026-12-06 |
| CVE-2026-140234, CVE-2026-140235, CVE-2026-140236, CVE-2026-140238, CVE-2026-140239, CVE-2026-140244, CVE-2026-140245, CVE-2026-140246, CVE-2026-140247, CVE-2026-140248, CVE-2026-140249, CVE-2026-140250, CVE-2026-140251 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | These need a crafted archive passed to tar's parser or async `extract`: forged entry fields, symlinks outside the extraction folder, or a stuck extraction. The image has one tar, 7.5.23 (`find / -path '*/node_modules/tar/package.json'`). Searching all `.js`, `.cjs` and `.mjs` files under `/directus` and `/usr/local/lib` for imports of `tar` finds three: Directus `extensions/lib/installation/manager.js` (async `extract` of a downloaded marketplace package), and `node-gyp/lib/install.js` and `sqlite3/deps/extract.js`, which run only when building native modules at install time. The manager runs only from `POST /extensions/registry/install` and `reinstall`. `controllers/extensions.js` throws `ForbiddenError` there unless `accountability.admin` is true; Public gets 403 on both. Club staff has `admin_access: false` (`migrations/abar001-club-policies.mjs`). Only an administrator installing a crafted marketplace package can trigger them. Fixed in tar 8.0.0, which no Directus release ships. | 2026-12-06 |
| CVE-2026-140242 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | A non-finite PAX size drops entries on extraction and crashes when re-packing. Directus imports only `extract` from tar (`manager.js`) and never re-packs. Extraction runs only on the admin-only marketplace install path described above, where the effect is a broken install. Fixed in tar 7.5.24, which no Directus release ships. | 2026-12-06 |
| CVE-2026-140240 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | Availability, not path escape: a small crafted archive uses up memory or CPU during extraction and can stall or crash the Directus process, which takes the fixture data off the site until it restarts. Only the admin-only marketplace install path above extracts archives, so only an administrator installing a crafted package can trigger it. Fixed in tar 8.0.2, which no Directus release ships. | 2026-12-06 |
| CVE-2026-140230, CVE-2026-140231 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | Availability, not path escape. CVE-2026-140230: an entry with a deeply nested `linkpath` bypasses the `maxDepth` guard and makes `PathReservations.getDirs()` allocate quadratically, which can exhaust the Node heap. CVE-2026-140231: decompressed data is buffered in the parser without backpressure and zero-size entries queue without bound, so memory use can far exceed the archive size without hitting `maxDecompressionRatio`. Both sit in code the async `extract` uses: the async `Unpack` class owns the `PathReservations` and extends the shared `Parser` (`dist/esm/unpack.js` in the image). Directus calls that `extract` only in `extensions/lib/installation/manager.js`, on the admin-only marketplace install path described above, so only an administrator installing a crafted package can stall or crash Directus this way. Fixed in tar 8.0.0, which no Directus release ships. | 2026-12-06 |
| CVE-2026-140229 | `directus/directus:12.7.0` | tar 7.5.23 | Accepted, admin-only | Availability, not path escape. The flaw is in tar's `Parser` decompression guard: node zlib can inflate a whole compressed chunk before `[CHECKDECOMPRESSIONRATIO]` compares the output with `maxDecompressionRatio` (`dist/esm/parse.js` in the image), so a crafted compressed archive can exhaust memory despite the limit. The async `extract` reads archives through that `Parser`. Directus calls it only in `extensions/lib/installation/manager.js`, on a downloaded gzip package (`bin.tar.tgz`), on the admin-only marketplace install path described above (Public gets 403 on install and reinstall; Club staff has `admin_access: false`). Only an administrator installing a crafted package can stall or crash Directus this way. Fixed in tar 8.0.0, which no Directus release ships. | 2026-12-06 |
| CVE-2026-137197 | `directus/directus:12.7.0` | cross-spawn 7.0.6 (fixed in 7.1.1) | Does not apply | The flaw is command injection on Windows when the command is not a plain program name or path: cross-spawn escapes it wrongly for `cmd.exe`. Fixed in 7.1.1 per `trivy image --skip-db-update --scanners vuln --ignore-unfixed` on the pinned digest. The image runs Alpine Linux (`/etc/os-release`; `node -p process.platform` prints `linux`). On Linux cross-spawn skips that code: `lib/parse.js` sets `isWin = process.platform === 'win32'` and `parseNonShell` returns the command unchanged when it is false, so the call goes straight to `child_process.spawn`. The image has one cross-spawn, 7.0.6 (`find / -path '*/node_modules/cross-spawn/package.json'`). The import search above finds it imported in `execa/lib/arguments/options.js`, `cross-env/dist/index.js` and the MCP SDK's `client/stdio.js`. execa is imported by Directus only in `cli/commands/init/index.js`, which runs `npm install <driver> --production` (fixed arguments) for the interactive `directus init` command. The CLI loads that module at start, but only the `init` action calls execa, and the service never runs `init`: the Compose command runs `cli.js bootstrap`, `cli.js schema apply` and `docker-entrypoint.cjs` (pm2 `cli.js start`). Nothing outside the MCP SDK imports its stdio client, and cross-env is not imported (braintrust's `cli.js` only names it in a build script string). | 2026-12-06 |
| CVE-2026-137198 | `directus/directus:12.7.0` | cross-spawn 7.0.6 (fixed in 7.1.0) | Does not apply | The flaw is argument injection on Windows via backslashes before a double quote, in how cross-spawn escapes arguments for `cmd.exe`. Fixed in 7.1.0 per `trivy image --skip-db-update --scanners vuln --ignore-unfixed` on the pinned digest. The image runs Alpine Linux (`/etc/os-release`; `node -p process.platform` prints `linux`). On Linux cross-spawn skips that code: `lib/parse.js` sets `isWin = process.platform === 'win32'` and `parseNonShell` returns the command unchanged when it is false, so the call goes straight to `child_process.spawn`. The image has one cross-spawn, 7.0.6 (`find / -path '*/node_modules/cross-spawn/package.json'`). The import search above finds it imported in `execa/lib/arguments/options.js`, `cross-env/dist/index.js` and the MCP SDK's `client/stdio.js`. execa is imported by Directus only in `cli/commands/init/index.js`, which runs `npm install <driver> --production` (fixed arguments) for the interactive `directus init` command. The CLI loads that module at start, but only the `init` action calls execa, and the service never runs `init`: the Compose command runs `cli.js bootstrap`, `cli.js schema apply` and `docker-entrypoint.cjs` (pm2 `cli.js start`). Nothing outside the MCP SDK imports its stdio client, and cross-env is not imported (braintrust's `cli.js` only names it in a build script string). | 2026-12-06 |
| CVE-2026-140241 | `directus/directus:12.7.0` | tar 7.5.23 | Does not apply | Availability, not path escape: tar crashes on a zstd header only when Node lacks native zstd. Node 26.13.1 in the image has it (`node -e 'console.log(typeof require("zlib").createZstdDecompress)'` prints `function`). Even then, only an administrator could feed tar an archive, through the marketplace install path above. Fixed in tar 8.0.0. | 2026-12-06 |
| CVE-2026-140009 | `directus/directus:12.7.0` | ws 8.21.0 (8.23.0 also present, fixed) | Does not apply | Directus resolves ws 8.21.0 and uses it only for its WebSocket and GraphQL subscription servers, which start only when `WEBSOCKETS_ENABLED` is true. The 12.7.0 default in `@directus/env` is `false`, and neither Compose file sets it; an upgrade request to `/websocket` gets 404. The only ws client is pm2's `@pm2/js-api`, used only when linking to PM2 Plus (pm2.io), which is not configured. Revisit this row before enabling WebSockets. | 2026-12-06 |
