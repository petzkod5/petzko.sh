#!/bin/sh
# Regenerate the SPA's runtime config (window.__APP_ENV__) from environment
# variables at container startup. Lets the deployment environment label be set
# per-deploy via BUILD_ENV (e.g. from the Helm chart) without rebuilding.
#
# Runs automatically: nginx's entrypoint executes /docker-entrypoint.d/*.sh.
set -eu

: "${BUILD_ENV:=prod}"
# Cluster serving this page (drives the "serving you" highlight). Empty unless
# set per-cluster via the Helm chart.
: "${CLUSTER_ID:=}"
# Runtime switch for the desk experience. Only an exact "on" turns it on, and
# only the literals below reach config.js, so no other value can break it.
case "${DESK_EXPERIENCE:-}" in
  on) desk_experience=on ;;
  *) desk_experience=off ;;
esac
# Written to a writable tmpfs (the container root FS is read-only); nginx
# serves /config.js from here via an alias.
conf="/tmp/config.js"

printf 'window.__APP_ENV__ = { buildEnv: "%s", clusterId: "%s", deskExperience: "%s" };\n' \
  "$BUILD_ENV" "$CLUSTER_ID" "$desk_experience" > "$conf"
echo "runtime-config: buildEnv=${BUILD_ENV} clusterId=${CLUSTER_ID} deskExperience=${desk_experience}"
