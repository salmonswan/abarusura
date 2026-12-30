# AGENTS.md

## What this is

The public website of Abarusura RFC, a community rugby club. It is a static SvelteKit site in `frontend/` that reads fixtures from a Directus 12.7.0 + Postgres CMS in `directus/` (Docker). Club staff edit content in the Directus admin. Visitors are mostly on phones with slow or costly data.

## Commands

All app commands run in `frontend/`. Use Node 24 (`frontend/.nvmrc`; `nvm use`).

| Task | Command |
|---|---|
| Install | `npm ci` |
| Dev server | `npm run dev` |
| Build (writes `frontend/build/`) | `npm run build` |
| Type check / lint (app, configs, e2e) | `npm run lint` |
| Unit tests | `npx vitest run` |
| Unit tests as CI runs them | `npx vitest run --reporter=default --reporter=junit --outputFile.junit=../results/junit-tests.xml` |
| Journey (e2e) tests | `../directus/make-env.sh && PLAYWRIGHT_JUNIT_OUTPUT_FILE=../results/junit-e2e.xml npx playwright test --reporter=list,junit` |

- Playwright needs Docker. It starts Directus from `../directus/docker-compose.yml` (port 8065) and serves the build with `npm run preview` on port 4173. Run `npm run build` before the e2e tests.
- `directus/make-env.sh` writes `directus/.env`. It does nothing if the file already exists. With `CI` set it uses random throwaway values; otherwise it reads the owner's secrets from `pass`. Agents always run it with `CI=1` (factory jobs set it) and never use `pass`.
- To run Directus by hand: `cd directus && ./make-env.sh && docker compose up -d`.
- The site reads Directus at `VITE_DIRECTUS_URL`, which defaults to `http://localhost:8065`.
- Test reports and screenshots go to `results/` at the repo root. It is gitignored.

## Layout

- `frontend/src/routes/`: pages (`/`, `/story`, `/fixtures`, `/academy`, `/kabalega-7s`, `/partners`).
- `frontend/src/lib/`: logic modules with `*.test.ts` unit tests next to them, plus `components/` (Svelte).
- `frontend/e2e/`: Playwright journey tests, including `a11y.spec.ts` (axe, reflow, focus) and `directus-access.spec.ts` (access rules, CORS).
- `frontend/static/`: fonts (self-hosted Oswald and its OFL licence), logo, images.
- `directus/`: Compose files, `schema/snapshot.yaml`, `migrations/` (custom migrations), `extensions/fixture-rules/` (hook that enforces read and validation rules), `make-env.sh`. See `directus/README.md`.
- `docs/design.md` plus `docs/design/prototype.html`: the agreed design. The prototype is the reference.
- `docs/journeys/`: one file per user journey. Each lists the tests that cover it under `Covered by:`.
- `docs/standards.yml` and `docs/standards.md`: the security standards list (OWASP ASVS) with review notes. Reference only: the tool that generated `standards.md` left with the old pipeline.
- `docs/project-profile.md`: what the app does and which data it holds.
- `.factory/` and `.github/workflows/factory-judge.yml`: the CI judge (`judge.json` holds this repo's commands, `baseline.json` the accepted existing findings).

## Rules

- Base branch is `main`. Changes reach it only through pull requests. The owner merges.
- Fill in the PR template (`.github/pull_request_template.md`). If app code changes, change a journey too, or give the reason under "Journey not changed because:".
- The `factory-judge` check must pass: build, lint, unit and journey tests, test integrity (no skipped, focused, deleted or weakened tests), protected files, journeys, secrets, dependencies and container images (no new high or critical findings), static analysis, licences. The judge posts its report on the PR.
- Every journey in `docs/journeys/` must point to an existing test file. A new journey needs a Playwright test and must use the format in `docs/journeys/_example.md`.
- Write the tests first, then the code. New logic gets unit tests in `src/lib/*.test.ts`.
- Pin exact dependency versions. Install with `npm ci`.
- Accessibility: every page must pass axe WCAG 2.2 AA, with and without reduced motion. It must reflow at 320px with no sideways scroll. Keyboard focus must stay visible below the sticky header. Text and background pairs must meet AA contrast. Follow the colour rules in `docs/design.md`. Motion must never hide content. With reduced motion or scripts off, all content stays readable. Tabs follow the ARIA tabs pattern.
- Show dates and times in `Africa/Kampala` time for every visitor.
- Fonts are served from the site. Pages make no request to Google Fonts.
- Directus schema lives in the repo. Make schema edits only on a disposable dev database, then export `schema/snapshot.yaml` (steps in `directus/README.md`). A new Directus image needs a snapshot exported from that image in the same PR.
- Directus access: Public can only read published fixtures. Public reads with fields `'*'`, so every new fixture field is public. Check new fields for public exposure first. Never give app access to a role that should only see published fixtures, because roles with app access can see drafts.

## Do not

- Do not edit an applied migration in `directus/migrations/`. Add a new file, for example `abar002-NAME.mjs`.
- Do not change protected files: `.factory/**`, `.github/**`, `AGENTS.md`, `CLAUDE.md`, agent and editor configs, git hooks, `frontend/.nvmrc`, `.npmrc`, `**/vite.config.*`, `**/vitest.config.*`, `**/playwright.config.*`, scanner config and ignore files. A change to them needs the owner's second approval.
- Keep `docs/standards.md` consistent with `docs/standards.yml` when either changes.
- Do not commit photos (`frontend/static/images/*.jpg`). They stay off GitHub until the club confirms consent for each one. Photos may show children.
- Do not commit `directus/.env`. Do not print or read its values or the `pass` entries.
- Do not run `make-env.sh` on a server, and do not use `docker compose down -v` there.
- Agents may deploy to staging and carry out the production cutover through a documented, owner-approved release procedure. A production cutover requires explicit owner approval of the release commit and planned changes to shared Directus, production files, DNS, nginx, and TLS. Verify staging before promotion, retain the previous release and required backups, and run smoke checks after the cutover. Do not expose server secrets, delete volumes, or restart shared nginx; validate its configuration before any reload.
- Do not add Directus collections or fields by hand in the admin. Applying the snapshot deletes them.
