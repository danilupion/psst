# CLAUDE.md

Amigo Invisible: a family's Secret Santa draws, where nobody (organizer and server admin included) sees who got whom.
The draw runs in the organizer's browser; each giver's result is encrypted there and opened only by their link's key,
which lives in the URL fragment and never reaches the server.

- Overview, secrecy model, threat model and its limits: `README.md` · Deployment and gitops: `docs/delivery.md`

## Non-negotiables

- **The server never holds a pair.** No column, log line, error or response may carry a receiver, a result or a key.
  `apps/server/tests/secrecy.spec.ts` scans every table and the tables' files after real draws; keep it passing, and
  extend it when storage changes.
- **Database roles:** migrations run as `psst_owner` (the Job only); the server runs as `psst_app`, which owns
  nothing and gets explicit grants in the migrations. Never give the server the owner's connection.
- **Keys stay in fragments.** Never put a key or admin token in a path, a query string, a header the server logs,
  or a `wa.me`-style link.
- **Loading is not opening.** Only the POST from the «Descubrir» tap records an open and returns ciphertext.
- **Uploads never follow the results' order** (config order only), and every envelope of a draw has one length.
- **Strict CSP**: no inline script or style, nothing from another origin (no analytics, fonts, CDNs).
- **Logs**: method, route pattern and status only. No bodies, ids, names, addresses or user agents.
- **Fictional data only** in seeds, fixtures and tests.
- **Git:** no commit, push or branch operations without explicit permission.

## Layout

- `packages/domain`: pure, isomorphic logic: the config's schema and edits, matching (`src/matching`), Spanish
  explanations, payloads and AES-GCM envelopes (`src/envelope.ts`), the browser's whole draw (`src/seal.ts`)
- `apps/server`: Fastify + Kysely on PostgreSQL: API, the web app's files, headers, rate limits, retention, demo seed;
  `src/db/generated.ts` is kysely-codegen's (`pnpm db:types`); database tests in `tests/`
- `db/migrations/*.sql` (dbmate, forward-only) and `db/schema.sql` (generated dump: review it in every change)
- `apps/web`: Vite + Preact, Spanish UI, mobile first: `/` (create), `/admin/<id>#<token>`, `/s/<id>#<key>`
- `e2e`: Playwright against the production build · `helm-charts/psst`: the umbrella chart (migrations, server)

## Conventions

- TypeScript 7 strict via `@slango.configs/*`, ESM, no `any`. Tests next to code as `*.spec.ts`.
- Matching stays pure and takes an `Rng`; tests use `seededRng`, the browser `cryptoRng`.
- Migrations: SQL only, forward-only once shared, one concern each; then `pnpm db:migrate && pnpm db:types`.
- Local database: `cp .env.example .env && pnpm db:up && pnpm db:migrate`; `pnpm test:db` needs it.
- Dependencies: latest stable only, checked on npm when added; pnpm's 3-day minimum release age applies.
- UI strings in Spanish, gender-neutral where a name's gender is unknown. Markdown lines under 120 characters.
- Every pull request needs a changeset; a change to the web app or the domain bumps `@psst/server` too, and a new
  migration bumps `@psst/migrations`.
