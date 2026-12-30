#!/usr/bin/env bash
# Runs the test suites and writes the coverage of the extension's own scripts to
# coverage.lcov. TEST_CONCURRENCY sets how many test files run at once.
set -euo pipefail
cd "$(dirname "$0")/.."

exec node --test --test-concurrency="${TEST_CONCURRENCY:-4}" \
  --experimental-test-coverage --test-coverage-include='*.js' \
  --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=lcov --test-reporter-destination=coverage.lcov \
  'test/*.test.mjs'
