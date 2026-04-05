#!/bin/sh
set -eu

node --test tests/smoke/*.test.mjs
