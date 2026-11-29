# Delivery

How psst gets from main to the cluster, and what gitops holds for it. The pipeline is the fleet's standard one, as
kalenda's: CI on every push and pull request, then a release workflow that versions, builds the image, and writes its
tag into the chart, which Argo CD deploys.

## The pipeline

- **CI** (`.github/workflows/ci.yml`) runs on every push and pull request:
  - checks: lint, formatting, the chart (`helm lint --strict`), types, unit and API tests, and the production builds;
  - the end-to-end tests in headless Chromium.

  Pull requests run on GitHub's runners; main runs on the self-hosted runner. Every pull request needs a changeset
  (`pnpm release:note`, or `pnpm release:empty` for docs or CI). A change to the web app or the domain package must
  bump `@psst/server`, whose image carries them (`scripts/check-deployables-released.sh`).

- **Release** (`.github/workflows/release.yml`) runs after CI passes on main:
  1. `changeset version` and a commit;
  2. if `@psst/server`'s version is ahead of the tag in `helm-charts/psst/values.yaml` (`scripts/release-plan.sh`),
     the image is pushed as `harbor.danilupion.com/psst/server:<version>.<short sha>`;
  3. the tag is written into the chart, and the git tag `psst-server-v<tag>` is pushed.
- **One deployable**: the server (`apps/server/Dockerfile`, build context the repository root), which serves the
  built web app and the API on one port. Its chart is `helm-charts/psst`.

## In the cluster

The `psst` namespace runs one Deployment with one replica: SQLite has one writer, so a rollout stops the old pod
before starting the new one (`Recreate`). The database lives on a `local-path` PersistentVolumeClaim, kept if the
release is ever uninstalled.

- The pod runs as non-root on a read-only root filesystem.
- With `networkPolicy.enabled`, only the public gateway's Envoy pods reach it, and it reaches nothing at all: no
  DNS, no other service.
- `TRUST_PROXY` is on, so the rate limits count the address the gateway adds to `X-Forwarded-For`, in memory only.
- The host is `psst.danilupion.com`. The public gateway's wildcard certificate covers it, and external-dns makes its
  record from the route.

## What gitops needs

Prepared in the gitops checkout, not committed: review them, then commit when the steps below are done.

- `catalog/apps/psst/applicationset.yaml`: the chart `helm-charts/psst` on main, values from
  `catalog/apps/psst/values.yaml` and the cluster's file, and resources from `clusters/<cluster>/resources/apps/psst`.
- `clusters/danilupion-com/values/apps/psst.yaml`: the image repository, the route on `gateway-public`, the network
  policy, `local-path` storage, and the organizer code's secret.
- `clusters/danilupion-com/resources/apps/psst/service-accounts/default.yaml`: the default ServiceAccount pulls with
  `psst-harbor-pull`.
- `clusters/danilupion-com/projects/apps.yaml`: `https://github.com/danilupion/psst.git` in `sourceRepos`, and the
  `psst` namespace in `destinations`.
- `clusters/danilupion-com/kustomization.yaml`: the ApplicationSet.
- `clusters/juggernaut/resources/dev/actions-runner-controller/runner-psst.yaml`: kalenda's RunnerDeployment with
  `repository: danilupion/psst`, and psst in `runner-org-hooks.yaml`'s comment.

### Outside git

- **GitHub**: the `danilupion/psst` repository, with Actions allowed to push to main (the release commits).
- **Harbor**:
  - a `psst` project, with its tag-retention rule (repositories `**`, the 5 most recently pushed, tags `**`,
    untagged unticked, daily at 00:00 UTC);
  - a pull robot in the project, `robot$psst+psst-pull`;
  - push rights on `psst` for the robot behind the runners' `harbor-docker-config`.

### Secrets

Both scripts write a SealedSecret into a gitops checkout, sealed for danilupion.com:

| Script                                          | File (under `clusters/danilupion-com/resources/apps/psst/secrets/`)       |
| ----------------------------------------------- | ------------------------------------------------------------------------- |
| `scripts/seal-registry-pull-secret.sh <gitops>` | `psst-harbor-pull.yaml`: checks the pull robot with Harbor, then seals it |
| `scripts/seal-organizer-code.sh <gitops>`       | `psst-organizer-code.yaml`: the code asked before creating an event       |

The organizer code keeps strangers from using a public instance. To run without one, drop `organizerCodeSecret`
from the cluster's values.

## The first deployment

1. Harbor and GitHub as above. Then seal both secrets and commit the gitops changes; the Application syncs, but the
   pod waits for its image.
2. Push main here. CI runs on the self-hosted runner, then the release: version 0.1.0, the image, and its tag in the
   chart. Argo CD syncs the Deployment.
3. Check: the pod ready (its probes call `/healthz`), then on a phone create an event with the organizer code, draw,
   and open one link from another phone.

## Day two

- **Rollback**: set an older tag (Harbor keeps the last 5) in `helm-charts/psst/values.yaml` and push. The schema
  migrates forward on start (`apps/server/src/db.ts`), so a rollback across a migration needs care: there has been
  one migration so far.
- **Logs**: `kubectl logs -n psst deploy/psst`. They hold the method, the route's pattern and the status only.
- **Backups**: the nightly backups cover the node's `local-path` volumes. A backup holds ciphertext and the
  participant list, never a pair. Events delete themselves `RETENTION_DAYS` (60) after their date.
