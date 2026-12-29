#!/bin/sh
set -eu
out="$(mktemp -d)/catalog"
if git fetch origin catalog; then
  git worktree add -B catalog "$out" FETCH_HEAD
else
  git worktree add --orphan -b catalog "$out"
fi
node tools/build.mjs "$out"
cd "$out"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add --all
if git diff --cached --quiet; then
  echo "Nothing changed"
else
  git commit -m "chore: publish the catalog"
  git push origin HEAD:refs/heads/catalog
fi
