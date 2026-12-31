#!/usr/bin/env bash
# Build and publish cityfinance-ng-ui-v2 on an Ubuntu server.
#
# Usage:  ./scripts/deploy.sh [dev|stag|prod] [branch]
# The environment defaults to prod.
#
# Run on the server from inside a git checkout of this repo. It resets the
# checkout to origin/<branch>, so local changes there are lost.
#
#   dev, stag  replace the folder the CI workflow publishes to
#   prod       add a timestamped release and flip the ../current symlink
#
# Set HEALTH_URL to the site's address to also check that it answers afterwards.

set -euo pipefail

ENVIRONMENT="${1:-prod}"
case "$ENVIRONMENT" in
  dev)  DEFAULT_BRANCH="development"; TARGET="/var/www/html/development-cicd/cityfinance-ng-ui-v2/dist_live_server" ;;
  stag) DEFAULT_BRANCH="staging";     TARGET="/var/www/html/staging-cicd/cityfinance-ng-ui-v2/dist_live" ;;
  prod) DEFAULT_BRANCH="production";  TARGET="" ;;
  *)
    echo "Usage: $0 [dev|stag|prod] [branch]" >&2
    exit 1
    ;;
esac

BRANCH="${2:-$DEFAULT_BRANCH}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE_DIR="$(dirname "$REPO_DIR")"
BUILD_DIR="$REPO_DIR/dist"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# Lock so two deploys of one environment never run at once
exec 9>"/tmp/cityfinance-ng-ui-v2-${ENVIRONMENT}.deploy.lock"
if ! flock -n 9; then
  echo "Another $ENVIRONMENT deploy is already running." >&2
  exit 1
fi

# Braces make bash read the whole block before the git reset can rewrite this file.
{
  log "Deploying '$BRANCH' to $ENVIRONMENT from $REPO_DIR"
  cd "$REPO_DIR"
  git fetch --all --prune
  git checkout "$BRANCH"
  git reset --hard "origin/$BRANCH"

  log "Installing dependencies"
  npm ci

  log "Building"
  rm -rf "$BUILD_DIR"
  npm run build
  [ -f "$BUILD_DIR/cityfinance-ng-ui-v2/browser/index.html" ] || { echo "Build output is missing." >&2; exit 1; }

  if [ "$ENVIRONMENT" = prod ]; then
    RELEASES_DIR="$BASE_DIR/releases"
    RELEASE_PATH="$RELEASES_DIR/$(date +%Y%m%d%H%M%S)"
    mkdir -p "$RELEASES_DIR"
    mv "$BUILD_DIR/cityfinance-ng-ui-v2/browser" "$RELEASE_PATH"
    ln -sfn "$RELEASE_PATH" "$BASE_DIR/current.tmp"
    mv -Tf "$BASE_DIR/current.tmp" "$BASE_DIR/current"
    cd "$RELEASES_DIR"
    ls -1t | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf
    log "Live: $RELEASE_PATH"
  else
    # Copy next to the target first, so the old build stays up until the swap.
    mkdir -p "$(dirname "$TARGET")"
    rm -rf "$TARGET.new" "$TARGET.old"
    cp -r "$BUILD_DIR" "$TARGET.new"
    if [ -d "$TARGET" ]; then
      mv "$TARGET" "$TARGET.old"
    fi
    mv "$TARGET.new" "$TARGET"
    rm -rf "$TARGET.old"
    log "Live: $TARGET"
  fi

  if [ -n "${HEALTH_URL:-}" ]; then
    log "Checking $HEALTH_URL"
    curl -fsS --retry 5 --retry-delay 2 --max-time 10 -o /dev/null "$HEALTH_URL" \
      || { log "Health check FAILED at $HEALTH_URL"; exit 1; }
  fi

  log "Deployment complete ($(git rev-parse --short HEAD))."
  exit 0
}
