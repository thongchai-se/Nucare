#!/bin/sh
# ตรวจ archive ไฟล์อัปโหลด (site-media, profiles, activity-photos) กับรายการจาก DB โดยไม่แตกไฟล์
set -eu

kind="site-media"
if [ "${1:-}" = "--kind" ]; then
  if [ $# -lt 4 ]; then
    printf '%s\n' 'Usage: verify-faculty-media.sh [--kind site-media|profiles|activity-photos] ARCHIVE EXPECTED' >&2
    exit 2
  fi
  kind=$2
  shift 2
fi

if [ $# -ne 2 ]; then
  printf '%s\n' 'Usage: verify-faculty-media.sh [--kind site-media|profiles|activity-photos] ARCHIVE EXPECTED' >&2
  exit 2
fi

case "$kind" in
  site-media|profiles|activity-photos) ;;
  *)
    printf 'Unsupported upload archive kind: %s\n' "$kind" >&2
    exit 2
    ;;
esac

archive=$1
expected=$2
listing=$(mktemp)
members=$(mktemp)
trap 'rm -f "$listing" "$members"' EXIT
if ! gzip -t "$archive" || ! LC_ALL=C tar -tzf "$archive" > "$members" ||
   ! LC_ALL=C tar -tvzf "$archive" > "$listing"; then
  printf 'Upload archive (%s) is corrupt or unreadable\n' "$kind" >&2
  exit 1
fi

LC_ALL=C awk -v kind="$kind" '
  function image(name) { return name ~ /^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/ }
  function category(value) { return value ~ /^(hero|gallery|student-activity|announcements)$/ }
  function ownerKey(value) { return value ~ /^[a-f0-9]{32}$/ }
  function mediaPath(name, a, n, tail, date, prefix, suffix, parts) {
    n = split(name, a, "-")
    if (n < 3) return name
    date = a[n-1]
    tail = a[n]
    split(tail, parts, "\\.")
    if (length(date) != 8 || date !~ /^[0-9]+$/ || length(parts[1]) != 20 ||
        parts[1] !~ /^[a-f0-9]+$/ || parts[2] !~ /^(jpg|png|webp)$/) return name
    suffix = length(date) + length(tail) + 2
    prefix = substr(name, 1, length(name) - suffix)
    if (!category(prefix) || substr(date, 5, 2) !~ /^(0[1-9]|1[0-2])$/) return name
    return prefix "/" substr(date, 1, 4) "/" substr(date, 5, 2) "/" name
  }
  function normalizeEntry(name) {
    sub(/^\.\//, "", name)
    if (kind == "profiles") {
      if (name == "profiles" || name == "profiles/") return "."
      sub(/^profiles\//, "", name)
    } else if (kind == "activity-photos") {
      if (name == "activity-photos" || name == "activity-photos/") return "."
      sub(/^activity-photos\//, "", name)
    }
    return name
  }
  function directory(name, segments, n) {
    sub(/\/$/, "", name)
    if (name == "." || name == "") return 1
    if (kind == "site-media") {
      n = split(name, segments, "/")
      return ((n == 1 || n == 2 || n == 3) && category(segments[1]) &&
        (n < 2 || (length(segments[2]) == 4 && segments[2] ~ /^[0-9]+$/)) &&
        (n < 3 || segments[3] ~ /^(0[1-9]|1[0-2])$/))
    }
    return ownerKey(name)
  }
  function validPath(name, parts, n) {
    n = split(name, parts, "/")
    if (kind == "site-media") {
      return image(parts[n]) && mediaPath(parts[n]) == name
    }
    if (kind == "profiles") {
      return n == 2 && ownerKey(parts[1]) &&
        (parts[2] ~ /^profile-[0-9]{8}-[a-f0-9]{20}\.json$/ ||
         parts[2] ~ /^avatar-[0-9]{8}-[a-f0-9]{20}\.(jpg|png|webp)$/)
    }
    return n == 2 && ownerKey(parts[1]) &&
      parts[2] ~ /^activity-[1-9][0-9]*-[a-f0-9]{16}\.(jpg|png|webp)$/
  }
  FILENAME == ARGV[1] {
    if (kind == "site-media") {
      if (!image($0)) invalid++
      else required[mediaPath($0)] = 1
    } else {
      if (!validPath($0)) invalid++
      else required[$0] = 1
    }
    next
  }
  FILENAME == ARGV[2] {
    if ($0 == "./" || $0 == ".") next
    entry = normalizeEntry($0)
    if (entry == ".") next
    if (!validPath(entry) && !directory(entry)) invalid++
    next
  }
  {
    name = $NF
    if ($1 ~ /^d/ && (name == "./" || name == ".")) next
    entry = normalizeEntry(name)
    if ($1 ~ /^d/ && directory(entry)) next
    if ($1 !~ /^-/ || !validPath(entry) || $3 !~ /^[0-9]+$/ || $3 <= 0 || present[entry]++) invalid++
  }
  END {
    for (name in required) {
      checked++
      if (!present[name]) missing++
    }
    label = (kind == "site-media") ? "Referenced media" : (kind == "profiles" ? "Referenced profiles" : "Referenced activity photos")
    printf "%s: %d, missing: %d, invalid entries: %d\n", label, checked, missing, invalid
    if (missing || invalid) exit 1
  }
' "$expected" "$members" "$listing"
