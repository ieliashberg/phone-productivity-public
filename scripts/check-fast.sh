#!/bin/sh
set -eu

TMP_ROOT=/tmp/phone-productivity
mkdir -p \
  "$TMP_ROOT/home" \
  "$TMP_ROOT/module-cache" \
  "$TMP_ROOT/clang-cache" \
  "$TMP_ROOT/swiftpm"

node --test \
  tests/dom/*.test.mjs \
  tests/runtime/*.test.mjs \
  tests/static/*.test.mjs

env \
  HOME="$TMP_ROOT/home" \
  XDG_CACHE_HOME="$TMP_ROOT/home/.cache" \
  XDG_CONFIG_HOME="$TMP_ROOT/home/.config" \
  SWIFTPM_MODULECACHE_OVERRIDE="$TMP_ROOT/module-cache" \
  CLANG_MODULE_CACHE_PATH="$TMP_ROOT/clang-cache" \
  swift test \
    --disable-sandbox \
    --scratch-path "$TMP_ROOT/swiftpm"
