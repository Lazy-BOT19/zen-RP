#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_DIR="$ROOT_DIR/extension"
DIST_DIR="$ROOT_DIR/dist"

VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$EXT_DIR/manifest.json','utf8')).version)")"
OUT_VERSIONED="$DIST_DIR/zen-rp-${VERSION}.xpi"
OUT_LATEST="$DIST_DIR/zen-rp.xpi"

mkdir -p "$DIST_DIR"
rm -f "$OUT_VERSIONED" "$OUT_LATEST"

(
  cd "$EXT_DIR"
  zip -r -q "$OUT_VERSIONED" . -x "*.DS_Store" -x "__MACOSX/*"
)

cp "$OUT_VERSIONED" "$OUT_LATEST"
echo "Extension compilée :"
echo "  - $OUT_VERSIONED"
echo "  - $OUT_LATEST"
