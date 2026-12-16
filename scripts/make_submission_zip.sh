#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

OUT_ZIP="../08_code.zip"
rm -f "$OUT_ZIP"

TMP_LIST="$(mktemp)"
trap 'rm -f "$TMP_LIST"' EXIT

git ls-files \
  | grep -v -E '^(data/|\.env$|node_modules/|\.git/)|/node_modules/' \
  > "$TMP_LIST"

FILE_COUNT="$(wc -l < "$TMP_LIST" | tr -d ' ')"

zip -q -@ "$OUT_ZIP" < "$TMP_LIST"

DATA_COUNT="$(unzip -l "$OUT_ZIP" | grep -c 'data/' || true)"
echo "Created $OUT_ZIP with $FILE_COUNT files"
echo "unzip -l $OUT_ZIP | grep -c 'data/': $DATA_COUNT"

if [ "$DATA_COUNT" -ne 0 ]; then
  echo "ERROR: data/ found inside $OUT_ZIP" >&2
  exit 1
fi
