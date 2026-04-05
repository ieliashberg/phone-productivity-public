#!/bin/sh
set -eu

: "${DEVICE_ID:?Set DEVICE_ID to a connected iPhone UDID before running this script.}"

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <url>" >&2
  exit 1
fi

URL_TO_OPEN=$1

xcrun devicectl device process launch \
  --device "$DEVICE_ID" \
  --terminate-existing \
  --activate \
  --payload-url "$URL_TO_OPEN" \
  com.apple.mobilesafari
