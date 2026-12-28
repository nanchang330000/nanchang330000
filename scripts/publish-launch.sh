#!/usr/bin/env bash
# Publishes launch/ to the GitHub Pages repository (main branch root).
# Usage: LAUNCH_REMOTE=git@github.com:<owner>/<pages-repo>.git bash scripts/publish-launch.sh
# Requires SSH access to github.com for the account that owns the Pages repo.
# Optional env: LAUNCH_REPO_PATH (owner/repo for GitHub API), LAUNCH_CUSTOM_DOMAIN.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${LAUNCH_REMOTE:?set LAUNCH_REMOTE to the GitHub Pages repository remote}"
REPO_PATH="${LAUNCH_REPO_PATH:-}"
CUSTOM_DOMAIN="${LAUNCH_CUSTOM_DOMAIN:-}"

if [[ ! -f "$ROOT/launch/index.html" ]]; then
  echo "launch/index.html not found" >&2
  exit 1
fi

AUTHOR_NAME="${AUTHOR_NAME:-$(git -C "$ROOT" config user.name || true)}"
AUTHOR_EMAIL="${AUTHOR_EMAIL:-$(git -C "$ROOT" config user.email || true)}"
AUTHOR_NAME="${AUTHOR_NAME:-nanchang-online}"
AUTHOR_EMAIL="${AUTHOR_EMAIL:-nanchang-online@users.noreply.github.com}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Copy the site (including dotfiles such as .nojekyll) into a clean standalone repo.
cp -R "$ROOT/launch/." "$TMP/"
rm -rf "$TMP/.git"
cd "$TMP"
git init -q -b main
git add -A
git -c user.name="$AUTHOR_NAME" -c user.email="$AUTHOR_EMAIL" commit -q -m "chore(launch): publish landing page"
git remote add origin "$REMOTE"
echo "[launch] pushing to $REMOTE (main)"
git push --force origin main

if [[ -n "$REPO_PATH" ]] && command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  if ! gh api "repos/$REPO_PATH/pages" >/dev/null 2>&1; then
    echo "[launch] enabling GitHub Pages (main / root)"
    gh api -X POST "repos/$REPO_PATH/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null
  fi
  current_cname="$(gh api "repos/$REPO_PATH/pages" --jq '.cname // .custom_domain // empty' 2>/dev/null || true)"
  if [[ -n "$CUSTOM_DOMAIN" && "$current_cname" != "$CUSTOM_DOMAIN" ]]; then
    echo "[launch] setting custom domain $CUSTOM_DOMAIN (was ${current_cname:-none})"
    gh api -X PUT "repos/$REPO_PATH/pages" -f "cname=$CUSTOM_DOMAIN" >/dev/null || true
  fi
  echo "[launch] Pages: https://$(gh api "repos/$REPO_PATH/pages" --jq '.html_url // empty' 2>/dev/null || echo "$REPO_PATH")"
fi
if [[ -n "$CUSTOM_DOMAIN" ]]; then
  echo "[launch] done. Custom domain: https://$CUSTOM_DOMAIN/ (DNS must point to GitHub Pages)"
else
  echo "[launch] done."
fi
