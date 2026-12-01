#!/usr/bin/env bash
# Publishes the draft GitHub release for a tag once all desktop builds are attached.
# Used by .github/workflows/release.yml (needs GH_TOKEN); can also be run by hand:
#   scripts/publish-release.sh v0.31.0
#
# - Checks the files: Windows (.exe, .msi) and Linux (.deb, .rpm) are required; if the
#   macOS build (.app.tar.gz, .dmg) is still missing — GitHub's macOS runners are often
#   busy — it publishes anyway with a note, and running it again once macOS has arrived
#   (the workflow does) removes the note.
# - Notes: docs/releases/<tag>.md if it exists, otherwise the commit subjects since the
#   previous tag; plus the standard download/signing footer.
# - Marks it "latest" only if no newer version has been released already.
set -euo pipefail
tag="${1:?usage: publish-release.sh vX.Y.Z}"
version="${tag#v}"

required=(
  "Tactics_${version}_x64-setup.exe"
  "Tactics_${version}_x64_en-US.msi"
  "Tactics_${version}_amd64.deb"
  "Tactics-${version}-1.x86_64.rpm"
  "latest.json" # what installed apps check for updates
)
mac=(
  "Tactics_${version}_universal.app.tar.gz"
  "Tactics_${version}_universal.dmg"
)
assets="$(gh release view "$tag" --json assets -q '.assets[].name')"
missing=()
for name in "${required[@]}"; do grep -qxF "$name" <<<"$assets" || missing+=("$name"); done
if ((${#missing[@]})); then
  echo "Not publishing $tag; missing: ${missing[*]}" >&2
  exit 1
fi
mac_missing=false
for name in "${mac[@]}"; do grep -qxF "$name" <<<"$assets" || mac_missing=true; done

notes="$(mktemp)"
if [[ -f "docs/releases/$tag.md" ]]; then
  cat "docs/releases/$tag.md" >"$notes"
else
  previous="$(git tag --list 'v*' --sort=-v:refname | grep -A1 -xF "$tag" | tail -n +2 | head -1 || true)"
  echo "## What's new in $version" >"$notes"
  echo >>"$notes"
  git log --format='- %s' ${previous:+"$previous..$tag"} | grep -v '^- Release ' >>"$notes" || true
fi
if $mac_missing; then
  printf '\n> **macOS:** the macOS build is still on its way (GitHub'"'"'s macOS build machines are busy); it will be added to this release shortly.\n' >>"$notes"
fi
cat >>"$notes" <<'FOOTER'

Desktop builds of Tactics. Play in the browser (also on phones) instead: https://nerggnet.github.io/tactics/

Already installed? The app offers new versions itself on its title screen. These builds are not code-signed. macOS: right-click the app → Open (or System Settings → Privacy & Security → Open Anyway) the first time. Windows: "More info" → "Run anyway" in the SmartScreen dialog.
FOOTER

# Only the newest version is "latest" (an older build may finish after a newer one).
latest="$(gh release view --json tagName -q .tagName 2>/dev/null || echo v0.0.0)"
newest="$(printf '%s\n%s\n' "$latest" "$tag" | sort -V | tail -1)"
mark=$([[ "$newest" == "$tag" ]] && echo true || echo false)

gh release edit "$tag" --draft=false --latest="$mark" --title "Tactics $tag" --notes-file "$notes"
echo "Published $tag (latest: $mark, macOS $($mac_missing && echo pending || echo included))"
