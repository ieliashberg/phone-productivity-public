#!/bin/sh
set -eu

LOG_PATH=${DISCORD_RELAY_LOG_PATH:-${RELAY_LOG_PATH:-/tmp/phone-productivity/relay-events.ndjson}}

mkdir -p "$(dirname "$LOG_PATH")"
touch "$LOG_PATH"

tail -n 40 -f "$LOG_PATH"
