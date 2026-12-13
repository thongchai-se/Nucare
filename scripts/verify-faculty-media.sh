#!/bin/sh
# ตรวจ archive สื่อกับชื่อไฟล์จาก DB โดยไม่แตกไฟล์
set -eu
archive=$1
expected=$2
listing=$(mktemp)
members=$(mktemp)
trap 'rm -f "$listing" "$members"' EXIT
if ! gzip -t "$archive" || ! LC_ALL=C tar -tzf "$archive" > "$members" ||
   ! LC_ALL=C tar -tvzf "$archive" > "$listing"; then
  printf '%s\n' 'Media archive is corrupt or unreadable' >&2
  exit 1
fi

LC_ALL=C awk '
  function image(name) { return name ~ /^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/ }
  function category(value) { return value ~ /^(hero|gallery|student-activity|announcements)$/ }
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
  function directory(name, segments, n) {
    sub(/\/$/, "", name)
    if (name == ".") return 1
    n = split(name, segments, "/")
    return ((n == 1 || n == 2 || n == 3) && category(segments[1]) &&
      (n < 2 || (length(segments[2]) == 4 && segments[2] ~ /^[0-9]+$/)) &&
      (n < 3 || segments[3] ~ /^(0[1-9]|1[0-2])$/))
  }
  function validPath(name, parts, n) {
    n = split(name, parts, "/")
    return image(parts[n]) && mediaPath(parts[n]) == name
  }
  FILENAME == ARGV[1] {
    if (!image($0)) invalid++
    else required[mediaPath($0)] = 1
    next
  }
  FILENAME == ARGV[2] {
    if ($0 == "./" || $0 == ".") next
    sub(/^\.\//, "", $0)
    if (!validPath($0) && !directory($0)) invalid++
    next
  }
  {
    name = $NF
    if ($1 ~ /^d/ && (name == "./" || name == ".")) next
    sub(/^\.\//, "", name)
    if ($1 ~ /^d/ && directory(name)) next
    if ($1 !~ /^-/ || !validPath(name) || $3 !~ /^[0-9]+$/ || $3 <= 0 || present[name]++) invalid++
  }
  END {
    for (name in required) {
      checked++
      if (!present[name]) missing++
    }
    printf "Referenced media: %d, missing: %d, invalid entries: %d\n", checked, missing, invalid
    if (missing || invalid) exit 1
  }
' "$expected" "$members" "$listing"
