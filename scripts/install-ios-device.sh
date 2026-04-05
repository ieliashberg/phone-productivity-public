#!/bin/sh
set -eu

: "${DEVICE_ID:?Set DEVICE_ID to a connected iPhone UDID before running this script.}"

PROJECT_PATH=${IOS_PROJECT_PATH:-PhoneProductivity/PhoneProductivity.xcodeproj}
SCHEME=${IOS_SCHEME:-PhoneProductivity}
CONFIGURATION=${IOS_CONFIGURATION:-Debug}
DERIVED_DATA_PATH=${IOS_DERIVED_DATA_PATH:-/tmp/PhoneProductivity-DeviceDerivedData}
APP_BUNDLE_ID=${IOS_APP_BUNDLE_ID:-com.example.phoneproductivity}
ALLOW_PROVISIONING_UPDATES=${ALLOW_PROVISIONING_UPDATES:-0}

set -- \
  xcodebuild \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration "$CONFIGURATION" \
  -destination "id=$DEVICE_ID" \
  -derivedDataPath "$DERIVED_DATA_PATH" \
  build

if [ "$ALLOW_PROVISIONING_UPDATES" = "1" ]; then
  set -- "$@" -allowProvisioningUpdates
fi

"$@"

APP_PATH="$DERIVED_DATA_PATH/Build/Products/$CONFIGURATION-iphoneos/PhoneProductivity.app"

if [ ! -d "$APP_PATH" ]; then
  echo "Expected built app at $APP_PATH" >&2
  exit 1
fi

xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"
xcrun devicectl device process launch --device "$DEVICE_ID" --terminate-existing "$APP_BUNDLE_ID"
