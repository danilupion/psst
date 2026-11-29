#!/usr/bin/env bash
# Lists the deployables the release must ship: each umbrella-chart dependency backed by a workspace package whose
# version is ahead of its image tag in the umbrella values.yaml. Tags are "<version>.<short sha>", so only the version
# part is compared. Dependencies without a package.json ship no image of ours and are skipped.
#
# Comparing against the chart, rather than diffing the last commit, makes the release idempotent: a failed or skipped
# run is picked up by the next one. Output: "<chart key> <package name> <version>" per deployable. Requires yq.
set -euo pipefail
umbrella=helm-charts/psst
while read -r key repository; do
  # Each subchart lives in <package>/helm-chart.
  package="$(dirname "$umbrella/${repository#file://}")"
  if [ ! -f "$package/package.json" ]; then
    continue
  fi
  name=$(node -p "require('./$package/package.json').name")
  version=$(node -p "require('./$package/package.json').version")
  tag=$(KEY="$key" yq '.[env(KEY)].image.tag // ""' "$umbrella/values.yaml")
  if [ "${tag%.*}" != "$version" ]; then
    echo "$key $name $version"
  fi
done < <(yq '.dependencies[] | .name + " " + .repository' "$umbrella/Chart.yaml")
