#!/bin/sh
set -eu

xcodebuild \
  -project PhoneProductivity/PhoneProductivity.xcodeproj \
  -scheme PhoneProductivity \
  -configuration Debug \
  -destination 'generic/platform=iOS' \
  -derivedDataPath /tmp/PhoneProductivity-DerivedData \
  CODE_SIGNING_ALLOWED=NO \
  build
