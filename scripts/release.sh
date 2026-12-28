#!/usr/bin/env bash
# Packs the miniapp and publishes build/ to the release branch.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Commit your changes first." >&2
  exit 1
fi

bun install --frozen-lockfile
bun run typecheck
bun test

work=$(mktemp -d)
trap 'git worktree remove --force "$work/release"; rm -rf "$work"' EXIT
if git fetch origin release 2>/dev/null; then
  git worktree add --detach "$work/release" FETCH_HEAD
else
  git worktree add --detach "$work/release"
  git -C "$work/release" checkout --orphan release-build
  git -C "$work/release" rm -rfq .
fi

# Start from what is published, so pack keeps the earlier versions listed.
rm -rf build
mkdir build
find "$work/release" -maxdepth 1 -type f ! -name .git -exec cp {} build/ \;
bun run pack
cp build/* "$work/release/"

git -C "$work/release" add -A
if git -C "$work/release" diff --cached --quiet; then
  echo "Nothing new to publish."
  exit 0
fi
git -C "$work/release" commit -qm "Release $(bun -p 'require("./miniapp.json").version') from $(git rev-parse --short HEAD)"
git -C "$work/release" push origin HEAD:refs/heads/release
