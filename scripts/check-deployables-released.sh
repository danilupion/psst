#!/usr/bin/env bash
# The server is the one deployable, and its image carries the web app and the domain package: if a commit since the
# merge-base with the base touched any of them (turbo counts workspace dependencies as changes), a changeset must
# bump @psst/server, or the release won't rebuild the image (scripts/release-plan.sh). Turbo marks every package when
# the root package.json changes, so a root devDependency bump counts too, conservatively.
#
# Usage: scripts/check-deployables-released.sh <base-ref>              fail if the changed server isn't released
#        scripts/check-deployables-released.sh --affected <base-ref>   print @psst/server if it changed
set -euo pipefail
mode=check
if [ "${1:-}" = --affected ]; then
  mode=affected
  shift
fi
base="${1:?usage: $0 [--affected] <base-ref>}"
deployable=@psst/server

# After a force push the previous tip is on no branch, so the clone lacks it; GitHub still serves it by SHA.
if [[ "$base" =~ ^[0-9a-f]{40}$ ]] && ! git rev-parse --verify --quiet "$base^{commit}" > /dev/null; then
  git fetch --quiet --no-tags origin "$base" || true
fi
if ! git rev-parse --verify --quiet "$base^{commit}" > /dev/null; then
  echo "Base $base isn't in this clone (a new branch or a force push?), so releases can't be checked" >&2
  exit 1
fi

affected=$(
  pnpm exec turbo ls --filter="...[$base...HEAD]" --output=json |
    node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () =>
      console.log(JSON.parse(s).packages.items.map((p) => p.name).join("\n")))'
)
if ! grep -qx "$deployable" <<< "$affected"; then
  [ "$mode" = affected ] || echo "The server didn't change"
  exit 0
fi
if [ "$mode" = affected ]; then
  echo "$deployable"
  exit 0
fi

plan=$(mktemp)
errors=$(mktemp)
trap 'rm -f "$plan" "$errors"' EXIT
if ! pnpm exec changeset status --since="$base" --output="$plan" > /dev/null 2> "$errors"; then
  cat "$errors" >&2
  echo '{"releases": []}' > "$plan"
fi
if ! PLAN="$plan" NAME="$deployable" node -e "
  const plan = JSON.parse(require('node:fs').readFileSync(process.env.PLAN, 'utf8'));
  process.exit(plan.releases.some((r) => r.name === process.env.NAME && r.type !== 'none') ? 0 : 1);"; then
  echo "The server (or the web app or domain it ships) changed, but no changeset releases $deployable, so its image" >&2
  echo "wouldn't be rebuilt. Run 'pnpm release:note' and include it." >&2
  exit 1
fi
echo "The changed server is in the release plan"
