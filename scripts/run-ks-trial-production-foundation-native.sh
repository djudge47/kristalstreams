#!/usr/bin/env bash
# Reproducible local-only PostgreSQL fixture, no Supabase/Stripe/Roomba connections.
set -euo pipefail
: "${KS_TRIAL_PG_BIN:?Set KS_TRIAL_PG_BIN to a local PostgreSQL bin directory containing initdb and pg_ctl.}"
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
dir=$(mktemp -d)
cleanup(){ "$KS_TRIAL_PG_BIN/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$dir"; }
trap cleanup EXIT
umask 077
export KS_TRIAL_FIXTURE_USER=ks_trial_test
export KS_TRIAL_FIXTURE_PASSWORD=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
printf '%s\n' "$KS_TRIAL_FIXTURE_PASSWORD" > "$dir/password"
"$KS_TRIAL_PG_BIN/initdb" -D "$dir/data" --username="$KS_TRIAL_FIXTURE_USER" --pwfile="$dir/password" --auth=scram-sha-256 --no-locale --encoding=UTF8 > "$dir/init.log"
"$KS_TRIAL_PG_BIN/pg_ctl" -D "$dir/data" -l "$dir/server.log" -o "-h 127.0.0.1 -k '' -p 55483" start
KS_TRIAL_NATIVE_FIXTURE=disposable-local-only node "$root/scripts/test-ks-trial-production-foundation-native.mjs"
