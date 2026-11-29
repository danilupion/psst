#!/usr/bin/env bash
# Whether the release must ship the server's image (which carries the web app): when @psst/server's version is ahead
# of the image tag in the chart's values.yaml. Tags are "<version>.<short sha>", so only the version part is compared.
#
# Comparing against the chart, rather than diffing the last commit, makes the release idempotent: a failed or skipped
# run is picked up by the next one. Output: "<package name> <version>" when due, nothing otherwise. Requires yq.
set -euo pipefail
chart=helm-charts/psst
package=apps/server
name=$(node -p "require('./$package/package.json').name")
version=$(node -p "require('./$package/package.json').version")
tag=$(yq '.image.tag // ""' "$chart/values.yaml")
if [ "${tag%.*}" != "$version" ]; then
  echo "$name $version"
fi
