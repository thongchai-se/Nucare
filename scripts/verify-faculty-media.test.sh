#!/bin/sh
set -eu
verify=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/verify-faculty-media.sh
scratch=$(mktemp -d)
organized=gallery-20261208-0123456789abcdefabcd.png
trap 'rm -f "$scratch/expected" "$scratch/fixture.png" "$scratch/media.tar.gz" "$scratch/corrupt.tar.gz" "$scratch/extra fixture.png" "$scratch/gallery/2026/12/$organized"; rmdir "$scratch/gallery/2026/12" "$scratch/gallery/2026" "$scratch/gallery" "$scratch"' EXIT
printf 'fixture.png\n' > "$scratch/expected"
printf 'synthetic file content' > "$scratch/fixture.png"
tar -czf "$scratch/media.tar.gz" -C "$scratch" ./fixture.png
sh "$verify" "$scratch/media.tar.gz" "$scratch/expected"

mkdir -p "$scratch/gallery/2026/12"
cp "$scratch/fixture.png" "$scratch/gallery/2026/12/$organized"
printf 'fixture.png\n%s\n' "$organized" > "$scratch/expected"
tar -czf "$scratch/media.tar.gz" -C "$scratch" ./fixture.png ./gallery
sh "$verify" "$scratch/media.tar.gz" "$scratch/expected"

must_fail() {
  if sh "$verify" "$1" "$scratch/expected" >/dev/null 2>&1; then
    printf '%s\n' 'Invalid media archive was accepted' >&2
    exit 1
  fi
}
printf 'missing.png\n' > "$scratch/expected"
must_fail "$scratch/media.tar.gz"
printf 'fixture.png\n' > "$scratch/expected"
printf 'not a gzip archive\n' > "$scratch/corrupt.tar.gz"
must_fail "$scratch/corrupt.tar.gz"
printf 'another file' > "$scratch/extra fixture.png"
tar -czf "$scratch/media.tar.gz" -C "$scratch" 'extra fixture.png'
must_fail "$scratch/media.tar.gz"
: > "$scratch/fixture.png"
tar -czf "$scratch/media.tar.gz" -C "$scratch" ./fixture.png
must_fail "$scratch/media.tar.gz"
printf '%s\n' 'Media archive checks passed for matching files, missing files, corrupt archives, invalid names and empty files'
