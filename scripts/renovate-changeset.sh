#!/usr/bin/env bash
# Renovate PRs don't write changesets. Write a patch changeset for every workspace package the PR touches and every
# deployable it changes (scripts/check-deployables-released.sh: a root dependency bump changes deployables whose own
# directories it doesn't touch), or an empty one when there are none, to .changeset/renovate-<sha>.md.
# CI's renovate-changeset job only accepts files of exactly this shape, so keep the two in step.
# Usage: scripts/renovate-changeset.sh <base-ref>
set -euo pipefail
base="${1:?usage: $0 <base-ref>}"
if pnpm release:check > /dev/null 2>&1 && scripts/check-deployables-released.sh "$base" > /dev/null 2>&1; then
  echo "No changeset needed: one exists and releases every changed deployable, or the PR changes no package"
  exit 0
fi
paths=$(git diff --name-only "$(git merge-base "$base" HEAD)" HEAD | grep -E '^((apps|packages)/[^/]+|db|e2e)/' |
  sed -E 's#^((apps|packages)/[^/]+|db|e2e)/.*#\1#' | sort -u || true)
names=$(
  {
    for path in $paths; do
      if [ -f "$path/package.json" ]; then
        node -p "require('./$path/package.json').name"
      fi
    done
    scripts/check-deployables-released.sh --affected "$base"
  } | sort -u | sed '/^$/d'
)
file=".changeset/renovate-$(git rev-parse --short HEAD).md"
{
  echo '---'
  # Single quotes, as Prettier writes them: this file reaches main without the PR's own format check (it is amended in
  # after the checks).
  if [ -n "$names" ]; then
    while read -r name; do
      echo "'$name': patch"
    done <<< "$names"
  fi
  echo '---'
  echo
  echo 'Dependencies bump'
} > "$file"
cat "$file"
