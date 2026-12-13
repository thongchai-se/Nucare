#!/bin/sh
set -eu
verify=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/verify-faculty-media.sh
scratch=$(mktemp -d)
organized=gallery-20261208-0123456789abcdefabcd.png
owner=0123456789abcdef0123456789abcdef
profile_json=profile-20261208-0123456789abcdefabcd.json
profile_avatar=avatar-20261208-0123456789abcdefabcd.png
activity_photo=activity-42-0123456789abcdef.png
trap 'rm -rf "$scratch"' EXIT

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
  if sh "$verify" "$@" >/dev/null 2>&1; then
    printf '%s\n' 'Invalid upload archive was accepted' >&2
    exit 1
  fi
}
printf 'missing.png\n' > "$scratch/expected"
must_fail "$scratch/media.tar.gz" "$scratch/expected"
printf 'fixture.png\n' > "$scratch/expected"
printf 'not a gzip archive\n' > "$scratch/corrupt.tar.gz"
must_fail "$scratch/corrupt.tar.gz" "$scratch/expected"
printf 'another file' > "$scratch/extra fixture.png"
tar -czf "$scratch/media.tar.gz" -C "$scratch" 'extra fixture.png'
must_fail "$scratch/media.tar.gz" "$scratch/expected"
: > "$scratch/fixture.png"
tar -czf "$scratch/media.tar.gz" -C "$scratch" ./fixture.png
must_fail "$scratch/media.tar.gz" "$scratch/expected"

# ตรวจ archive ของ volume profiles (ทั้งแบบ root เดี่ยวและแบบมี prefix profiles/)
mkdir -p "$scratch/profiles/$owner"
printf '{"phone":null,"file":"%s","legacyImage":null}\n' "$profile_avatar" > "$scratch/profiles/$owner/$profile_json"
printf 'synthetic avatar bytes' > "$scratch/profiles/$owner/$profile_avatar"
printf '%s/%s\n' "$owner" "$profile_json" > "$scratch/expected-profiles"
tar -czf "$scratch/profiles-root.tar.gz" -C "$scratch/profiles" .
sh "$verify" --kind profiles "$scratch/profiles-root.tar.gz" "$scratch/expected-profiles"
tar -czf "$scratch/profiles-prefixed.tar.gz" -C "$scratch" profiles
sh "$verify" --kind profiles "$scratch/profiles-prefixed.tar.gz" "$scratch/expected-profiles"
printf '%s/profile-20261209-aaaaaaaaaaaaaaaaaaaa.json\n' "$owner" > "$scratch/expected-profiles-missing"
must_fail --kind profiles "$scratch/profiles-root.tar.gz" "$scratch/expected-profiles-missing"
printf 'bad' > "$scratch/profiles/$owner/unexpected.txt"
tar -czf "$scratch/profiles-invalid.tar.gz" -C "$scratch/profiles" .
must_fail --kind profiles "$scratch/profiles-invalid.tar.gz" "$scratch/expected-profiles"

# ตรวจ archive ของ volume activity-photos (ทั้งแบบ root เดี่ยวและแบบมี prefix activity-photos/)
mkdir -p "$scratch/activity-photos/$owner"
printf 'synthetic activity photo bytes' > "$scratch/activity-photos/$owner/$activity_photo"
printf '%s/%s\n' "$owner" "$activity_photo" > "$scratch/expected-activity"
tar -czf "$scratch/activity-root.tar.gz" -C "$scratch/activity-photos" .
sh "$verify" --kind activity-photos "$scratch/activity-root.tar.gz" "$scratch/expected-activity"
tar -czf "$scratch/activity-prefixed.tar.gz" -C "$scratch" activity-photos
sh "$verify" --kind activity-photos "$scratch/activity-prefixed.tar.gz" "$scratch/expected-activity"
printf '%s/activity-99-0123456789abcdef.png\n' "$owner" > "$scratch/expected-activity-missing"
must_fail --kind activity-photos "$scratch/activity-root.tar.gz" "$scratch/expected-activity-missing"
: > "$scratch/activity-photos/$owner/$activity_photo"
tar -czf "$scratch/activity-empty.tar.gz" -C "$scratch/activity-photos" .
must_fail --kind activity-photos "$scratch/activity-empty.tar.gz" "$scratch/expected-activity"

printf '%s\n' 'Upload archive checks passed for site-media, profiles and activity-photos'
