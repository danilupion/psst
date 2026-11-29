#!/usr/bin/env bash
# Seals psst's registry pull secret (psst-harbor-pull, on the namespace's default ServiceAccount) for the cluster
# into a gitops checkout. Before sealing, it asks Harbor's token service for a token as the cluster will, so a wrong
# secret, or a robot without pull rights, is caught here rather than as an image pull error in the cluster. Nothing
# secret is printed or written unencrypted: the secret reaches curl and jq through stdin and kubectl through /dev/fd,
# never argv or the environment. Adapted from kalenda's.
#
# Usage: scripts/seal-registry-pull-secret.sh <path-to-gitops>
# Run it in a terminal: it asks for the pull robot's secret (input hidden), shown by Harbor when the robot was made
# (a system robot, Administration → Robot Accounts: robot$psst-pull, pull only on the psst project). It replaces an
# existing pull secret.
# CHECK_ONLY=1 checks the secret and seals nothing. KUBESEAL_ARGS="--cert <file>" seals against another certificate.
set -euo pipefail
set +x # a trace would print the secret
# Never exported to the tools below, even if the caller's shell exports these names.
unset REGISTRY_SECRET secret_q config

GITOPS="${1:?usage: $0 <path-to-gitops>}"
for tool in curl jq kubectl kubeseal; do
  command -v "$tool" >/dev/null || { echo "$tool is missing" >&2; exit 1; }
done
CLUSTER_SEAL_ARGS='--context danilupion.com --controller-namespace sealed-secrets --controller-name sealed-secrets'
read -r -a KUBESEAL_ARGS <<<"${KUBESEAL_ARGS:-$CLUSTER_SEAL_ARGS}"
APP_DIR="$GITOPS/clusters/danilupion-com/resources/apps/psst/secrets"
REGISTRY_HOST=harbor.danilupion.com
# shellcheck disable=SC2016 # a literal $: Harbor's robot prefix
REGISTRY_ROBOT='robot$psst-pull'
REGISTRY_PULL_SECRET=psst-harbor-pull
# The one image the cluster pulls.
PROBE=psst/server
REGISTRY_URL="https://$REGISTRY_HOST"

OUT="$APP_DIR/$REGISTRY_PULL_SECRET.yaml"
[ -d "$APP_DIR" ] || { echo "Not a gitops checkout with psst's secrets (create the directory first): $APP_DIR is missing" >&2; exit 1; }

# curl only over HTTPS, and never reading ~/.curlrc (-q, first), which could log the Authorization header.
curl_opts=(-q -sS --max-time 15 --proto "=https" --proto-redir "=https")

printf 'Secret of %s on %s: ' "$REGISTRY_ROBOT" "$REGISTRY_HOST"
IFS= read -rs REGISTRY_SECRET || true
echo
[ -n "$REGISTRY_SECRET" ] || { echo "Empty registry secret" >&2; exit 1; }

# The registry's token service, found as the cluster finds it: /v2/ answers 401 with a Bearer challenge naming the
# realm (where tokens come from) and the service.
headers=$(curl "${curl_opts[@]}" -o /dev/null -D - "$REGISTRY_URL/v2/" | tr -d '\r') ||
  { echo "Couldn't reach $REGISTRY_URL/v2/" >&2; exit 1; }
challenge=$(sed -n 's/^[Ww][Ww][Ww]-[Aa]uthenticate: *[Bb]earer //p' <<<"$headers" | head -n 1)
realm=$(sed -n 's/.*realm="\([^"]*\)".*/\1/p' <<<"$challenge")
service=$(sed -n 's/.*service="\([^"]*\)".*/\1/p' <<<"$challenge")
if [ -z "$realm" ]; then
  echo "No Bearer challenge from $REGISTRY_URL/v2/ ($(head -n 1 <<<"$headers")): is that the registry?" >&2
  exit 1
fi
# The credentials go only to the registry itself, whatever realm it names.
if [[ "$realm" != "$REGISTRY_URL"/* ]]; then
  echo "The registry names a token service elsewhere ($realm): not sending the secret there" >&2
  exit 1
fi

# token_request [scope]: the answer's body, a new line, and its HTTP status. The credentials go through curl's config
# on stdin, quoted as its format wants (\ and " escaped).
robot_q=${REGISTRY_ROBOT//\\/\\\\}
robot_q=${robot_q//\"/\\\"}
secret_q=${REGISTRY_SECRET//\\/\\\\}
secret_q=${secret_q//\"/\\\"}
token_request() {
  local scope_args=()
  [ -z "${1:-}" ] || scope_args=(--data-urlencode "scope=$1")
  printf 'user = "%s:%s"\n' "$robot_q" "$secret_q" |
    curl "${curl_opts[@]}" -K - -G -w '\n%{http_code}' --data-urlencode "service=$service" \
      ${scope_args[@]+"${scope_args[@]}"} --url "$realm" || true
}

# First without a scope, as `docker login` asks: the token service answers a wrong secret, or a disabled or expired
# robot, with 401. (With a scope it would hand out an anonymous token instead, which grants only what anonymous gets.)
answer=$(token_request)
case "${answer##*$'\n'}" in
  200) ;;
  401)
    echo "The registry refuses this robot and secret: renew the robot there (its secret, and its expiry if it" >&2
    echo "lapsed) and paste the new secret" >&2
    exit 1
    ;;
  *)
    echo "Couldn't check with the registry (answer: ${answer##*$'\n'})" >&2
    exit 1
    ;;
esac

# Then with the probe's pull scope: the token must be the robot's, not anonymous, and grant pull on the probe. The
# token is a JWT: its claims are the middle part, in unpadded base64url.
answer=$(token_request "repository:$PROBE:pull")
[ "${answer##*$'\n'}" = 200 ] || { echo "Couldn't get a pull token (answer: ${answer##*$'\n'})" >&2; exit 1; }
claims=$(printf '%s' "${answer%$'\n'*}" | jq -er --arg probe "$PROBE" '
  (.token // .access_token) | split(".")[1] | gsub("-"; "+") | gsub("_"; "/")
  | . as $p | $p + ("===" | .[0:((4 - ($p | length) % 4) % 4)]) | @base64d | fromjson
  | (.sub // ""),
    ([.access[]? | select(.type == "repository" and .name == $probe) | .actions[]?] | join(","))' 2>/dev/null) ||
  { echo "Couldn't read the registry's token" >&2; exit 1; }
subject=$(head -n 1 <<<"$claims")
granted=$(sed -n 2p <<<"$claims")
# The subject is the robot's name, with or without the registry's robot prefix (robot$ by default).
if [ -z "$subject" ] || { [ "$subject" != "$REGISTRY_ROBOT" ] && [ "$subject" != "${REGISTRY_ROBOT#*\$}" ]; }; then
  echo "The registry didn't issue the token to $REGISTRY_ROBOT (${subject:-anonymous}): it refuses this secret" >&2
  exit 1
fi
if [[ ",$granted," != *",pull,"* ]]; then
  echo "The registry accepts the secret, but the robot can't pull $PROBE: give it pull rights on the project," >&2
  echo "then run this again" >&2
  exit 1
fi
echo "The registry accepts the secret, and the robot can pull $PROBE"
if [ -n "${CHECK_ONLY:-}" ]; then
  echo "CHECK_ONLY: nothing sealed"
  exit 0
fi

# Built before sealing, so a failure stops here rather than sealing an empty config.
config=$(printf '%s' "$REGISTRY_SECRET" | jq -Rsc --arg host "$REGISTRY_HOST" --arg robot "$REGISTRY_ROBOT" '
  {auths: {($host): {username: $robot, password: ., auth: ("\($robot):\(.)" | @base64)}}}')
unset REGISTRY_SECRET secret_q

# Sync wave -2, so Argo CD applies it before the Deployment (wave 0).
tmp="$OUT.tmp"
trap 'rm -f "$tmp"' EXIT
if ! {
  printf '# yamllint disable rule:line-length\n'
  printf '# SealedSecret encryptedData contains long base64 strings that cannot be wrapped.\n'
  printf '# Pull secret for %s/psst (%s, pull only), on the default SA.\n' "$REGISTRY_HOST" "$REGISTRY_ROBOT"
  printf '# Generated by scripts/seal-registry-pull-secret.sh in danilupion/psst.\n'
  kubectl create secret generic "$REGISTRY_PULL_SECRET" -n psst --type=kubernetes.io/dockerconfigjson \
    --from-file=.dockerconfigjson=<(printf '%s' "$config") --dry-run=client -o yaml \
    | kubeseal "${KUBESEAL_ARGS[@]}" --format yaml \
    | kubectl annotate --local -f - "argocd.argoproj.io/sync-wave=-2" -o yaml
} >"$tmp" || ! grep -q '^kind: SealedSecret$' "$tmp" || ! grep -q '^ *\.dockerconfigjson: ' "$tmp"; then
  echo "Failed to seal $OUT" >&2
  exit 1
fi
mv "$tmp" "$OUT"
echo "sealed $OUT"
echo "Done. Review with: git -C \"$GITOPS\" status"
