# Delivery

How psst gets from main to the cluster, and what gitops holds for it. The pipeline is the fleet's standard one, as
kalenda's: CI on every push and pull request, then a release workflow that versions, builds the images, and writes
their tags into the umbrella chart, which Argo CD deploys.

## The pipeline

- **CI** (`.github/workflows/ci.yml`) runs on every push and pull request:
  - checks: lint, formatting, the charts (`helm lint --strict`), types, unit tests and the production builds;
  - the database: the server's API and secrecy tests on Postgres 18.6 with production's roles (the `psst-database`
    action runs `db/local/init.sh`), then the check that `db/schema.sql` and the Kysely types are what the
    migrations make;
  - the end-to-end tests in headless Chromium, on their own database.

  Pull requests run on GitHub's runners; main runs on the self-hosted runner. Every pull request needs a changeset
  (`pnpm release:note`, or `pnpm release:empty` for docs or CI), and every changed deployable must be in it
  (`scripts/check-deployables-released.sh`; a change to the web app or the domain package changes the server).

- **Release** (`.github/workflows/release.yml`) runs after CI passes on main:
  1. `changeset version` and a commit;
  2. an image for each deployable whose version is ahead of its tag in `helm-charts/psst/values.yaml`
     (`scripts/release-plan.sh`), pushed as `harbor.danilupion.com/psst/<component>:<version>.<short sha>`;
  3. the tags written into the chart, and git tags `psst-<component>-v<tag>`.
- **Deployables**: the migrations (`db`: dbmate and `db/migrations`) and the server (`apps/server`, which serves the
  built web app and the API on one port). Each has its `Dockerfile` (build context: the repository root) and its
  subchart in `<package>/helm-chart`; the umbrella chart `helm-charts/psst` puts them together with the release's
  ConfigMap.

## In the cluster

One namespace, `psst`, synced by Argo CD in waves:

1. **-2**: the SealedSecrets (the two connection strings, the organizer code, the registry pull secret).
2. **-1**: the migration Job (a Sync hook), as `psst_owner`. A failed migration rolls back and stops the sync; the
   running pods keep serving.
3. **0**: the server, as `psst_app` (it refuses to start as the owner), with rolling updates.

The database is `psst` on the shared PostgreSQL, so the nightly dumps already cover it.

- The pod runs as non-root on a read-only root filesystem.
- With `networkPolicy.enabled`, only the public gateway's Envoy pods reach it, and it reaches only DNS and Postgres.
- `TRUST_PROXY` is on, so the rate limits count the address the gateway adds to `X-Forwarded-For`, in memory only.
- The host is `psst.danilupion.com`. The public gateway's wildcard certificate covers it, and external-dns makes its
  record from the route.

## What gitops holds

- `clusters/danilupion-com/values/data/postgresql.yaml`: the `psst` database, owned by `psst_owner`, with the extra
  role `psst_app`. The provisioning hook creates the roles (login, no superuser, `CONNECT` on the database).
- `catalog/apps/psst/applicationset.yaml`: the chart `helm-charts/psst` on main, values from
  `catalog/apps/psst/values.yaml` and the cluster's file, resources from `clusters/<cluster>/resources/apps/psst`,
  and kalenda's retry, since the migration Job may run before the database exists.
- `clusters/danilupion-com/values/apps/psst.yaml`: both images' repositories, the secrets' names, the route on
  `gateway-public`, and the network policy.
- `clusters/danilupion-com/resources/apps/psst/`: the SealedSecrets and the default ServiceAccount, which pulls with
  `psst-harbor-pull`.
- `clusters/danilupion-com/projects/apps.yaml` and `kustomization.yaml`: the repository, the namespace and the
  ApplicationSet.
- `clusters/juggernaut/resources/dev/actions-runner-controller/runner-psst.yaml`: the CI runner.

### Outside git

- **GitHub**: the `danilupion/psst` repository, with Actions allowed to push to main (the release commits).
- **Harbor**:
  - a `psst` project (it holds `psst/migrations` and `psst/server`), with its tag-retention rule (repositories
    `**`, the 5 most recently pushed, tags `**`, untagged unticked, daily at 00:00 UTC);
  - a pull robot, `robot$psst-pull` (a system robot, pull only on the `psst` project);
  - push rights on `psst` for the robot behind the runners' `harbor-docker-config`.

### Secrets

Each script writes SealedSecrets into a gitops checkout (under `clusters/danilupion-com/resources/`), sealed for
danilupion.com:

- `scripts/seal-gitops-secrets.sh <gitops>`: `data/postgresql/psst-db-credentials.yaml` (both roles' passwords, for
  the provisioning hook), and `apps/psst/secrets/psst-owner-db.yaml` and `psst-app-db.yaml` (their `DATABASE_URL`s).
  First setup only: it refuses to overwrite.
- `scripts/seal-organizer-code.sh <gitops>`: `apps/psst/secrets/psst-organizer-code.yaml`, the code asked before
  creating an event. To run without one, drop `organizerCodeSecret` from the cluster's values.
- `scripts/seal-registry-pull-secret.sh <gitops>`: `apps/psst/secrets/psst-harbor-pull.yaml`, after checking the pull
  robot with Harbor.

## Day two

- **Rollback**: set older tags (Harbor keeps the last 5) in `helm-charts/psst/values.yaml` and push. Migrations are
  forward-only: a rollback past one needs a new migration that undoes it.
- **Rotating a database password**: delete its files and re-seal by hand (the script refuses to overwrite); the
  provisioning hook applies the new password on the database's next sync.
- **Logs**: `kubectl logs -n psst deploy/psst-server`. They hold the method, the route's pattern and the status only.
- **Backups**: the shared PostgreSQL's nightly dumps include `psst`. A dump holds ciphertext and the participant list,
  never a pair; dumps rotate (three on the node, restic's history beyond). Events delete themselves
  `RETENTION_DAYS` (60) after their date.
