#!/usr/bin/env bash
# Brings a Glaring server to the newest release (or --ref) and restarts it, which ends the running
# terminals; their AI CLIs resume their session. Run as the service's user: `glaring update`.
set -euo pipefail

# Read as a whole before it runs: the checkout below replaces this very file.
main() {
  local ref='' restart=1
  while [ $# -gt 0 ]; do
    case "$1" in
      --ref) ref=$2; shift 2 ;;
      --no-restart) restart=0; shift ;;
      *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
  done
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  git fetch -q --tags --force --prune origin
  [ -n "$ref" ] || ref=$(git tag --list 'v*' --sort=-v:refname | head -n 1)
  [ -n "$ref" ] || { echo 'No release tag found: give one with --ref.' >&2; exit 1; }
  git rev-parse -q --verify "origin/$ref" >/dev/null && ref=origin/$ref
  git cat-file -e "$ref:server-auth.js" 2>/dev/null || { echo "$ref cannot run as a remote server yet: give a newer one with --ref." >&2; exit 1; }
  git checkout -q --detach "$ref"
  echo "Glaring $ref: installing"
  npm ci --omit=dev --no-audit --no-fund
  npm run web:build --silent
  if [ "$restart" = 1 ]; then
    echo 'Restarting'
    # Servers set up before 2.0 keep their service's former name.
    local service=glaring
    [ -e "$HOME/.config/systemd/user/glaring.service" ] || service=hearth
    XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)} systemctl --user restart --no-block "$service"
  fi
}
main "$@"
exit
