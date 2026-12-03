# Abarusura RFC website

The public website of Abarusura RFC, a community rugby club in Hoima: a static SvelteKit site that reads fixtures from a Directus CMS.

## Folders

- `frontend/`: the SvelteKit site, with unit tests next to the code and Playwright journey tests in `e2e/`.
- `directus/`: Directus 12.7.0 and Postgres in Docker, with the schema snapshot, migrations, the fixture-rules extension and `make-env.sh`.
- `docs/`: the design and prototype, user journeys, security standards and the project profile.

## Run locally

You need Node 24 and Docker. `make-env.sh` writes `directus/.env` from the owner's secrets in `pass`. Without that store, use `CI=1 ./make-env.sh` for random local values.

Start Directus on port 8065 with one of these lines (the first needs the `pass` store):

```sh
cd directus && ./make-env.sh && docker compose up -d
cd directus && CI=1 ./make-env.sh && docker compose up -d
```

Then, from the repo root, start the site:

```sh
cd frontend && nvm use && npm ci
npm run dev
```

The site reads Directus at `VITE_DIRECTUS_URL`, which defaults to `http://localhost:8065`.

Other commands, run in `frontend/`:

- `npm run build`: build the site into `frontend/build/`.
- `npm run lint`: type check and lint.
- `npx vitest run`: unit tests.

## More

- `AGENTS.md`: the full command list and the rules for changes.
- `frontend/README.md` and `directus/README.md`: details for each part.
