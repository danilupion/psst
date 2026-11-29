# Amigo Invisible

A small self-hosted web app for a family's Secret Santa ("amigo invisible"). The draw runs in the organizer's
browser, each result is encrypted there, and every giver gets a link that only their browser can open. **Nobody sees
who got whom**: not the organizer, and not whoever runs the server.

- No accounts, no email, no analytics, no third-party scripts, fonts or CDNs.
- Mobile first, in Spanish: participants open their links from WhatsApp on their phones.
- One container, one port, SQLite. TypeScript on Node 26: Fastify, better-sqlite3, Vite and Preact.

## Contents

- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Threat model, and what this does not protect against](#threat-model-and-what-this-does-not-protect-against)
- [Deploying](#deploying)
- [Configuration](#configuration)
- [Development](#development)

## Quick start

Requires Node 26 (see `.nvmrc`) and pnpm 12 (pinned in `package.json`).

```sh
pnpm install
pnpm demo
```

`pnpm demo` builds everything, starts the server on <http://localhost:3000> with a throwaway database in
`.local-data/demo`, and prints the organizer's link for a fictional family ("Navidad 2026 familia (demo)": four
households, an exclusion, an adults' draw and a kids' draw). Open it, press **Sortear**, copy a link, and open it in a
private window to see the participant's side. `localhost` counts as a secure context, so WebCrypto works over plain
http there.

`pnpm start` runs the same server on `.local-data` without the demo.

## How it works

### Concepts

- **Event**: "Navidad 2026 familia", with an optional date, budget and notes. It holds one or more draws.
- **Person**: a name, a household and a kind (adult or kid). The kind only sets defaults: adults join the classic
  draws and give in the kids' draws; kids receive.
- **Household**: people who live together. By default nobody gives to someone in their own household, which covers
  couples and parents with their kids.
- **Exclusions**: "A must not give to B", one way or both. This is also how to avoid last year's pairs: the server
  never knows any pair, so it can't remember them for you.
- **Draws**:
  - **Classic**: everyone gives once and receives once, nobody gets themselves. Optionally **one single loop**
    (A → B → C → … → A), for revealing the gifts in a chain on the day.
  - **Kids**: adults give, kids receive. A giver is a person or a **unit** that buys together (a couple, by default
    a household's adults). Each unit gets one kid and each kid gets ⌊U/K⌋ or ⌈U/K⌉ units; with fewer units than kids
    it balances the other way. Every adult in a unit gets their own link, which shows the kid and everyone else
    assigned to that same kid, to coordinate with.
- Everyone who gives in at least one draw gets **one link for the whole event** with all their assignments. People
  who only receive (small kids) get none.

### Matching

`packages/domain/src/matching` is pure (no I/O) and deterministic for a given random source, so it's easy to test;
the browser uses `crypto.getRandomValues`, without modulo bias.

- **Classic**: rejection sampling of random permutations first, which is exactly uniform over the valid draws. After
  2,000 attempts, a randomized maximum matching settles in polynomial time whether any draw exists at all. Then a
  randomized backtracking search runs, most constrained giver first with shuffled candidates.
- **Single loop**: rejection sampling of random cyclic permutations (Sattolo's algorithm, also uniform). Then a check
  that everyone can reach everyone (strong connectivity), and a backtracking search for a Hamiltonian cycle: shuffled
  candidates, fewest onward options first, pruning dead ends.
- **Kids**: rejection sampling of uniformly random balanced assignments, then a randomized two-phase maximum flow
  with capacities. The flow fills every kid (or unit) up to ⌊n⌋ first, then up to ⌈n⌉; it is polynomial, so an
  impossible kids' draw is settled at once.
- Every search has a work budget: nothing ever hangs. An impossible draw is explained in plain Spanish. The
  explanation names the people or kids with no valid candidate, or a household that is more than half of a draw. If
  neither applies, it says the exclusions are too tight and lists each person's candidate count.
- The organizer's page runs the same check live on every edit, before **Sortear** is pressed.

### The secrecy model

1. **The draw runs in the organizer's browser.** The page never shows the mapping, never stores it, and keeps no
   reference to it once the envelopes are uploaded: the results and payloads live only inside one function
   (`packages/domain/src/seal.ts`).
2. **One envelope per giver.** The browser builds a JSON payload for each giver: their assignments, their kids'
   co-givers, and the event's name, date, budget and notes. It encrypts the payload with a fresh random 256-bit
   AES-GCM key (WebCrypto).
   - Every envelope of an event is padded to the same length, so ciphertext sizes don't tell a long name from a
     short one; the server refuses uploads of unequal lengths.
   - The envelope id is bound in as associated data, so a ciphertext can't be passed off as another envelope's.
   - Envelopes are uploaded in the config's order of people, never in an order that follows from the results (a
     single loop's order would otherwise give the chain away). The server refuses any other order.
3. **The server gets** `{envelopeId, giverName, iv, ciphertext}` per giver. The envelope id is 128 random bits.
   **The key never leaves the browser.**
4. **Each giver's link** is `https://<host>/s/<envelopeId>#<key>`. Browsers never send the fragment to a server, so
   the database only ever holds ciphertext. Giver names are stored in plaintext, since the participant list isn't
   secret; receivers never are, and no column anywhere can hold one.
5. **Loading the page is not an open.** It fetches only whose link it is, and says "Este enlace es para Ana. Si no
   eres Ana, no lo abras". Only a tap on **Descubrir** POSTs `/api/envelopes/:id/open`, which records the open and
   returns the ciphertext; the browser decrypts it. Link previews and prefetchers only GET, so they never count. The
   open endpoint accepts JSON only, so another site can't fake one with a form either.
6. **Each open is recorded** with a timestamp and a coarse device label ("iPhone · Safari"), and no IP address. The
   participant sees the full history ("Primera apertura: 29 nov 18:02 desde iPhone · Safari. Abierto 3 veces.")
   and is told that if the first open wasn't them, someone saw their result and the organizer should draw again.
7. **The organizer's link** is `https://<host>/admin/<eventId>#<adminToken>`; the server stores only a SHA-256 of
   the token. The page shows the link once, prominently, asking to save it. The admin page shows, per person,
   whether their link was opened, with the first open's time and device: never a result.
8. **Sending links**: one row per giver with **Compartir** (Web Share API) and **Copiar**. There are no `wa.me` links,
   which would put the key in a URL sent to WhatsApp's servers. The links stay in the organizer's localStorage so one
   can be sent again, until **Olvidar enlaces en este dispositivo**.
9. **Drawing again** deletes every envelope of the event (and their opens) and makes new links, after a warning that
   says who has already opened theirs.
10. **Hardening**:
    - Pages get a strict CSP (`default-src 'self'`, no inline script or style), `Referrer-Policy: no-referrer`,
      `frame-ancestors 'none'` and `noindex`.
    - No external requests: the server makes no outbound connection, and the Helm chart's NetworkPolicy denies all
      egress.
    - The open, meta, creation and admin endpoints are rate-limited. Addresses are held only in memory, for the
      window.
    - Request logs carry the method, the route's pattern and the status: no bodies, ids, names, addresses or user
      agents.
    - Events, with their envelopes and opens, are deleted `RETENTION_DAYS` (60) after the event's date.
      `secure_delete` zeroes deleted rows on disk and the WAL is truncated after deletions, so nothing deleted
      lingers in the files.
    - An optional `ORGANIZER_CODE` keeps strangers from creating events on a public instance.

### Data model (SQLite)

| Table       | Columns                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `events`    | id, name, date, budget, notes, config_json, admin_token_hash, version, drawn_version, timestamps |
| `envelopes` | id, event_id, giver_id, giver_name, iv, ciphertext, created_at                                   |
| `opens`     | envelope_id, opened_at, device_label                                                             |

`config_json` holds the people, households, exclusions and draw definitions, so the organizer can edit and draw
again. It contains no results. `version` gives optimistic concurrency, so two devices can't silently overwrite each
other.

## Threat model, and what this does not protect against

**What it protects against:**

- **A participant seeing someone else's result.** Every link opens only its own envelope, under its own key.
- **The organizer peeking without anyone noticing.** The organizer holds every link (that's how they send them),
  but opening one is recorded and shown to its owner, with time and device. The organizer never sees a result
  otherwise.
- **The server's admin reading the database, the logs or backups.** These hold ciphertext without keys, giver names,
  the config (who takes part, households, exclusions), open timestamps and device labels. They hold no pair, and
  no receiver. A test runs real draws, then reads the raw SQLite files and fails on any copy of a receiver's name
  beyond the participant list.
- **Link previews and prefetchers** (WhatsApp, Telegram, mail scanners) opening envelopes. They only GET, and a GET
  is never an open.

**What it does not protect against, honestly:**

- **The organizer's own browser during the draw.** The draw runs there. Someone running a modified client, a
  malicious browser extension, or simply watching devtools while pressing **Sortear** can capture the whole mapping.
  Nothing on the page shows it, but nothing can stop a determined organizer from instrumenting their own browser.
- **The server's admin deploying modified code.** The JavaScript comes from the server, so whoever controls the server
  can serve a version that sends results or keys home. They can't do it after the fact, but they can do it for the
  next draw. Self-hosting means trusting yourself.
- **Peek detection catches casual curiosity, not determined cheating.** A curious organizer who opens someone's link
  is caught. Someone who captures the mapping during the draw, or who has a participant's phone, is not: the latter
  shows up as an open on a familiar device. Someone who reads a participant's screen over their shoulder isn't
  caught either.
- **Whoever gets a link before its owner.** Links are bearer secrets. Anyone who has one can open it; it will show
  in the history, and the owner can ask for a new draw. Send each link to its owner only.
- **Metadata.** The server knows who takes part, the households, the exclusions, and when each link was opened from
  what kind of device. It knows the event's name, date, budget and notes. It doesn't know who gives to whom.
- **The organizer's device after the draw.** The links stay in its localStorage until forgotten. Anyone with that
  device can open them, which again shows in each link's history.
- **The randomness after the fallback.** Rejection sampling is uniform. When the rules are so tight that it fails
  and the search takes over, the result is random but not exactly uniform. With family-sized groups this is rare.

## Deploying

HTTPS is required: WebCrypto only works in a secure context. The app is one container serving the web app and the
API on one port; put it behind your reverse proxy, which terminates TLS.

### With Docker Compose

```sh
cp .env.example .env     # optional: set ORGANIZER_CODE, RETENTION_DAYS…
docker compose up -d --build
```

The container listens on `127.0.0.1:3000` (`PUBLISH_PORT`). It runs with a read-only root filesystem, no
capabilities and the database in the `amigo-invisible-data` volume. `TRUST_PROXY` defaults to `true` there, so the
rate limits count the address your proxy forwards. Then point the proxy at it.

Caddy:

```caddyfile
amigo.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

nginx (inside your `server { listen 443 ssl; … }` block):

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  # Keep request bodies and query strings out of the access log if you log them; the app's own logs never have them.
}
```

Traefik: route the host to the container's port 3000, as for any HTTP service.

Whatever the proxy, don't add analytics or third-party scripts, and keep its access logs short-lived.

**Backups**: the volume holds one SQLite file. Back it up with `sqlite3 amigo-invisible.sqlite ".backup copy.sqlite"`,
or stop the container and copy the volume. A backup holds what the database does: ciphertext and the participant list,
never a pair.

### On Kubernetes

The Helm chart in `helm-charts/psst` deploys it with one replica (SQLite has one writer, so rollouts use
`Recreate`). It runs on a PersistentVolumeClaim, with an optional Gateway API `HTTPRoute` and an optional
NetworkPolicy: ingress from the gateway only, no egress at all. The release workflow builds the image and writes its
tag into the chart; Argo CD deploys it. See [docs/delivery.md](docs/delivery.md).

## Configuration

Every setting is optional; see [.env.example](.env.example).

| Variable         | Default             | What it does                                                                     |
| ---------------- | ------------------- | -------------------------------------------------------------------------------- |
| `HOST`, `PORT`   | `127.0.0.1`, `3000` | Where the server listens (the image sets `HOST=0.0.0.0`)                         |
| `DATA_DIR`       | `.local-data`       | The SQLite database's directory (`/data` in the image)                           |
| `RETENTION_DAYS` | `60`                | Days after the event's date (or last change, without a date) before it's deleted |
| `TRUST_PROXY`    | `false`             | Behind a proxy: rate-limit by the last `X-Forwarded-For` entry (memory only)     |
| `ORGANIZER_CODE` | (none)              | If set, creating an event asks for it                                            |
| `LOG_LEVEL`      | `info`              | `fatal` … `trace`, or `silent`                                                   |
| `DEMO`           | `false`             | Seed the fictional demo event and print its admin link (`pnpm demo` sets it)     |

## Development

```text
packages/domain   Pure and isomorphic: config schema, edits, matching, explanations, payloads, AES-GCM envelopes
apps/web          Vite + Preact: the organizer's pages and the participant's envelope; draws and encrypts
apps/server       Fastify + SQLite: the API, the web app's files, security headers, rate limits, retention, demo
e2e               Playwright, against the production build, on phone viewports
helm-charts/psst  The Helm chart Argo CD deploys
```

| Command                           | What it does                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm dev`                        | Vite on :5173 (proxying `/api`) and the server on :3000, rebuilt on change    |
| `pnpm build` · `pnpm build:check` | Production builds · type check                                                |
| `pnpm test`                       | Unit and API tests (Vitest)                                                   |
| `pnpm test:e2e`                   | Playwright (first `pnpm --filter @psst/e2e exec playwright install chromium`) |
| `pnpm lint` · `pnpm format`       | oxlint (type-aware) and markdownlint · Prettier                               |
| `pnpm release:note`               | Add a changeset (CI requires one per pull request)                            |

The tests cover:

- **Matching**: thousands of random instances per flavour, each checked against a brute force. Every rule holds,
  a draw is found whenever one exists, a single loop is one cycle, and the kids balance holds. Uniformity on small
  cases is checked with chi-square bounds. Impossible inputs come back with a useful reason, and large, tight inputs
  never hang.
- **Crypto**: a round trip, equal padded lengths, and refusal of a tampered ciphertext, a wrong key, or a ciphertext
  moved to another envelope.
- **API**: opens are recorded only by the POST; the GET returns the giver's name and nothing else. Also covered:
  admin auth, concurrency, upload checks, re-draws, deletion, rate limits, headers, log contents and retention.
- **Secrecy at rest**: full draws, a re-draw and opens, then a scan of the raw SQLite files for every receiver's name.
- **End to end**: the organizer creates an event, adds the family, draws and copies a link. A link preview doesn't
  count as an open. The participant reveals, and the organizer sees the open and the re-draw warning.
