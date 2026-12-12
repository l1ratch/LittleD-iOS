#!/usr/bin/env bash
# Selects the newest installed Xcode 26 on a GitHub macOS runner.
set -euo pipefail

FOUND=""
for VERSION in 26.6 26.5 26.4 26.3 26.2 26.1 26.0; do
  if [ -d "/Applications/Xcode_${VERSION}.app" ]; then
    sudo xcode-select -s "/Applications/Xcode_${VERSION}.app/Contents/Developer"
    FOUND="$VERSION"
    break
  fi
done

if [ -z "$FOUND" ]; then
  CANDIDATE=$(ls -d /Applications/Xcode*26*.app 2>/dev/null | sort -V | tail -n 1 || true)
  if [ -n "$CANDIDATE" ]; then
    sudo xcode-select -s "$CANDIDATE/Contents/Developer"
    FOUND="$CANDIDATE"
  fi
fi

if [ -z "$FOUND" ]; then
  echo "::error::Xcode 26 was not found on this runner."
  ls -d /Applications/Xcode*.app || true
  exit 1
fi

xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
