#!/usr/bin/env bash
# Vercel cancels the build on exit 0 and builds on exit 1.
previous=${VERCEL_GIT_PREVIOUS_SHA:-}
if [[ -z "$previous" ]]; then
  exit 1
fi

base=$(git rev-parse --verify --end-of-options "$previous^{commit}" 2>/dev/null) || exit 1
head=$(git rev-parse --verify HEAD 2>/dev/null) || exit 1

# First deploys, missing history, and redeployments still need a build.
if [[ "$base" == "$head" ]] || ! git merge-base --is-ancestor "$base" "$head"; then
  exit 1
fi

if git diff --quiet --no-renames "$base" "$head" -- . \
  ':(exclude)android/**' ':(exclude)ios/**' ':(exclude)flutter/**' \
  ':(exclude).github/workflows/flutter.yml' ':(exclude).github/workflows/flutter-ios.yml' \
  ':(exclude).github/workflows/ios.yml'; then
  echo 'Skipping the web build: no files outside the native app projects changed.'
  exit 0
fi

exit 1
