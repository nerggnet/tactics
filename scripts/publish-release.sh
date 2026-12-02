#!/usr/bin/env bash
# Publishes the draft GitHub release for a tag once all desktop builds are attached.
# Used by .github/workflows/release.yml (needs GH_TOKEN); can also be run by hand:
#   scripts/publish-release.sh v0.31.0
#
# - Checks the files: Windows (.exe, .msi), the Linux AppImage and the update manifest
#   (latest.json) are required. (No macOS builds for now: see release.yml.)
# - Notes: docs/releases/<tag>.md if it exists, otherwise the commit subjects since the
#   previous tag; plus the standard download/signing footer.
# - Marks it "latest" only if no newer version has been released already.
set -euo pipefail
tag="${1:?usage: publish-release.sh vX.Y.Z}"
version="${tag#v}"

# A build that finishes after the release was published (e.g. a re-run) can't find it
# as a draft, so it makes a second, draft release for the same tag. Move that draft's files
# into the published release (merging the update manifests, latest.json) and delete it.
slug="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
repo="repos/$slug"
release_ids() { gh api "$repo/releases" --paginate --jq ".[] | select(.tag_name==\"$tag\" and .draft==$1) | .id"; }
main_id="$(release_ids false | head -1)"
if [[ -n "$main_id" ]]; then
  for draft_id in $(release_ids true); do
    dir="$(mktemp -d)"
    main_assets="$(gh api "$repo/releases/$main_id/assets" --paginate --jq '.[] | "\(.id) \(.name)"')"
    while read -r aid name; do
      gh api -H "Accept: application/octet-stream" "$repo/releases/assets/$aid" >"$dir/$name"
      existing="$(awk -v n="$name" '$2 == n { print $1 }' <<<"$main_assets")"
      if [[ "$name" == "latest.json" && -n "$existing" ]]; then
        gh api -H "Accept: application/octet-stream" "$repo/releases/assets/$existing" >"$dir/main-latest.json"
        jq -s '.[0] * { platforms: (.[0].platforms + .[1].platforms) }' "$dir/main-latest.json" "$dir/$name" >"$dir/merged.json"
        mv "$dir/merged.json" "$dir/$name"
      fi
      [[ -n "$existing" ]] && gh api -X DELETE "$repo/releases/assets/$existing"
      gh api -X POST -H "Content-Type: application/octet-stream" \
        "https://uploads.github.com/repos/$slug/releases/$main_id/assets?name=$name" --input "$dir/$name" >/dev/null
      echo "Moved $name from a duplicate draft release"
    done < <(gh api "$repo/releases/$draft_id/assets" --paginate --jq '.[] | "\(.id) \(.name)"')
    gh api -X DELETE "$repo/releases/$draft_id"
  done
fi

# The AppImage is published without a version in its name: it updates itself in place, so
# a versioned file name would soon be wrong (and the latest one has a fixed download link).
# Rename it and its signature, and point the update manifest at the new name.
appimage="Velden_${version}_amd64.AppImage"
stable="Velden-x86_64.AppImage"
release_id="$(gh release view "$tag" --json databaseId -q .databaseId)"
release_assets() { gh api "$repo/releases/$release_id/assets" --paginate --jq '.[] | "\(.id) \(.name)"'; }
renamed=false
for suffix in "" ".sig"; do
  aid="$(release_assets | awk -v n="$appimage$suffix" '$2 == n { print $1 }')"
  if [[ -n "$aid" ]]; then
    gh api -X PATCH "$repo/releases/assets/$aid" -f name="$stable$suffix" >/dev/null
    renamed=true
  fi
done
manifest_id="$(release_assets | awk '$2 == "latest.json" { print $1 }')"
if [[ -n "$manifest_id" ]]; then
  dir="$(mktemp -d)"
  gh api -H "Accept: application/octet-stream" "$repo/releases/assets/$manifest_id" >"$dir/latest.json"
  if grep -qF "/$appimage\"" "$dir/latest.json"; then
    sed -i.bak "s|/$appimage\"|/$stable\"|g" "$dir/latest.json"
    gh api -X DELETE "$repo/releases/assets/$manifest_id"
    gh api -X POST -H "Content-Type: application/octet-stream" \
      "https://uploads.github.com/repos/$slug/releases/$release_id/assets?name=latest.json" --input "$dir/latest.json" >/dev/null
    renamed=true
  fi
fi
$renamed && echo "AppImage published as $stable"

required=(
  "Velden_${version}_x64-setup.exe"
  "Velden_${version}_x64_en-US.msi"
  "$stable" # Linux, any distribution; updates itself
  "latest.json" # what installed apps check for updates
)
assets="$(gh release view "$tag" --json assets -q '.assets[].name')"
missing=()
for name in "${required[@]}"; do grep -qxF "$name" <<<"$assets" || missing+=("$name"); done
if ((${#missing[@]})); then
  echo "Not publishing $tag; missing: ${missing[*]}" >&2
  exit 1
fi

notes="$(mktemp)"
if [[ -f "docs/releases/$tag.md" ]]; then
  cat "docs/releases/$tag.md" >"$notes"
else
  previous="$(git tag --list 'v*' --sort=-v:refname | grep -A1 -xF "$tag" | tail -n +2 | head -1 || true)"
  echo "## What's new in $version" >"$notes"
  echo >>"$notes"
  git log --format='- %s' ${previous:+"$previous..$tag"} | grep -v '^- Release ' >>"$notes" || true
fi
cat >>"$notes" <<'FOOTER'

Desktop builds of Velden: The Serpent's Throne. Play in the browser (also on phones) instead: https://nerggnet.github.io/tactics/

Already installed? The app offers new versions itself on its title screen. These builds are not code-signed. Windows: "More info" → "Run anyway" in the SmartScreen dialog.
FOOTER

# Only the newest version is "latest" (an older build may finish after a newer one).
latest="$(gh release view --json tagName -q .tagName 2>/dev/null || echo v0.0.0)"
newest="$(printf '%s\n%s\n' "$latest" "$tag" | sort -V | tail -1)"
mark=$([[ "$newest" == "$tag" ]] && echo true || echo false)

gh release edit "$tag" --draft=false --latest="$mark" --title "Velden $tag" --notes-file "$notes"
echo "Published $tag (latest: $mark)"
