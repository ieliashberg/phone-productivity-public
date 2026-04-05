#!/bin/sh
set -eu

./scripts/check-fast.sh
./scripts/smoke-mocked-e2e.sh
./scripts/build-ios-smoke.sh
