#!/bin/bash
set -euo pipefail

REPO=dhruvsood12/snap311
TAG=geo-boundaries-v1
ASSET=ca_boundaries.v1.geojson
SHA256=944c67588b1feba2e4540afb2d568a828ea3efaf1b8ef766f909091a8bea63a5

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$ROOT/serve/cache"

sha_of() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  else
    sha256sum "$1" | cut -d' ' -f1
  fi
}

mkdir -p "$DEST"
if [ -f "$DEST/$ASSET" ] && [ "$(sha_of "$DEST/$ASSET")" = "$SHA256" ]; then
  echo "serve/cache/$ASSET is already the $TAG file (sha256 $SHA256)"
  exit 0
fi

TMP="$(mktemp -d "$DEST/.fetch.XXXXXX")"
cleanup() {
  rm -f "$TMP/$ASSET"
  rmdir "$TMP" 2>/dev/null || true
}
trap cleanup EXIT

gh release download "$TAG" -R "$REPO" -p "$ASSET" -D "$TMP"
GOT="$(sha_of "$TMP/$ASSET")"
if [ "$GOT" != "$SHA256" ]; then
  echo "fetch_boundaries: sha256 $GOT is not the pinned $SHA256; nothing was installed" >&2
  exit 1
fi
mv -f "$TMP/$ASSET" "$DEST/$ASSET"
echo "installed serve/cache/$ASSET from release $TAG (sha256 $SHA256)"
