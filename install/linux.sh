#!/usr/bin/env bash
# Sets up Hearth as a remote server on Ubuntu 24.04 (run as root):
#
#   sudo ./linux.sh --domain hearth.example.ch
#
# Installs Node, Caddy (HTTPS) and the sandbox packages of Claude Code, creates the user "hearth"
# (no sudo) and runs Hearth as its systemd service. Prints a link to register the first passkey.
# Point the domain's DNS record at this machine first. Running it again updates the setup.
#
#   --domain NAME    host name browsers use (required)
#   --no-caddy       you run a reverse proxy yourself: forward HTTPS to the port, with WebSockets
#   --listen ADDR    address Hearth listens on (127.0.0.1; 0.0.0.0 for a proxy in a container)
#   --port N         port Hearth listens on (4455)
#   --tls-internal   Caddy signs the certificate itself (tests, no public DNS)
#   --repo URL       where to get Hearth from
#   --ref REF        branch or tag (newest release tag)
set -euo pipefail

DOMAIN='' CADDY=1 LISTEN=127.0.0.1 PORT=4455 TLS='' REPO=https://github.com/rapdue/hearth.git REF=''
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN=$2; shift 2 ;;
    --no-caddy) CADDY=0; shift ;;
    --listen) LISTEN=$2; shift 2 ;;
    --port) PORT=$2; shift 2 ;;
    --tls-internal) TLS=$'\n\ttls internal'; shift ;;
    --repo) REPO=$2; shift 2 ;;
    --ref) REF=$2; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo 'Run as root (sudo).' >&2; exit 1; }
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || { echo 'Give the host name: --domain hearth.example.ch' >&2; exit 2; }

say() { printf '\n== %s\n' "$*"; }
export DEBIAN_FRONTEND=noninteractive

say 'Packages'
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg git build-essential python3 bubblewrap socat

say 'Node.js'
if ! node -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 13) ? 0 : 1)' 2>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -q nodejs
fi

# Ubuntu forbids unprivileged user namespaces, which Claude Code's sandbox (bubblewrap) needs.
if [ -d /etc/apparmor.d ] && [ ! -e /etc/apparmor.d/bwrap ]; then
  cat > /etc/apparmor.d/bwrap <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>

profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
PROFILE
  apparmor_parser -r /etc/apparmor.d/bwrap 2>/dev/null || echo 'AppArmor profile for bwrap not loaded (it is at the next boot).'
fi

say 'User hearth'
id hearth >/dev/null 2>&1 || useradd --create-home --shell /bin/bash hearth
HOME_DIR=$(getent passwd hearth | cut -d: -f6)
APP=$HOME_DIR/hearth
# --pty: what runs as hearth, which the AI agents can change, never gets root's terminal.
as_hearth() { runuser --pty -u hearth -- env HOME="$HOME_DIR" "$@"; }
# AI CLIs installed with npm -g go to the user's own folder: there is no sudo.
grep -q '^prefix=' "$HOME_DIR/.npmrc" 2>/dev/null || as_hearth sh -c 'echo "prefix=$HOME/.npm-global" >> "$HOME/.npmrc"'
grep -q '.npm-global' "$HOME_DIR/.profile" 2>/dev/null || as_hearth sh -c 'echo "PATH=\"\$HOME/.npm-global/bin:\$HOME/.local/bin:\$PATH\"" >> "$HOME/.profile"'

say 'Hearth'
[ -d "$APP/.git" ] || as_hearth git clone -q "$REPO" "$APP"
as_hearth mkdir -p "$HOME_DIR/.config/hearth" "$HOME_DIR/.config/systemd/user"
as_hearth tee "$HOME_DIR/.config/hearth/server.env" >/dev/null <<ENV
HEARTH_PUBLIC_URL=https://$DOMAIN
HOST=$LISTEN
PORT=$PORT
ENV
as_hearth bash "$APP/install/update.sh" --no-restart ${REF:+--ref "$REF"}

say 'Service'
as_hearth tee "$HOME_DIR/.config/systemd/user/hearth.service" >/dev/null <<'UNIT'
[Unit]
Description=Hearth

[Service]
WorkingDirectory=%h/hearth
EnvironmentFile=%h/.config/hearth/server.env
Environment=PATH=%h/.npm-global/bin:%h/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/usr/bin/env node server.js
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
cat > /usr/local/bin/hearth <<'CMD'
#!/bin/sh
# hearth setup-link | update [--ref REF] | status | logs | restart
# --pty: what runs as hearth, which the AI agents can change, never gets the terminal of root.
[ "$(id -un)" = hearth ] || exec runuser --pty -u hearth -- "$0" "$@"
export HOME="$(getent passwd hearth | cut -d: -f6)" XDG_RUNTIME_DIR="/run/user/$(id -u)"
cd "$HOME/hearth" || exit 1
case "$1" in
  setup-link) set -a; . "$HOME/.config/hearth/server.env"; set +a; exec node server.js setup-link ;;
  update) shift; exec bash install/update.sh "$@" ;;
  status) exec systemctl --user status hearth ;;
  restart) exec systemctl --user restart hearth ;;
  logs) exec journalctl --user -u hearth -n 100 ;;
  *) echo 'Usage: hearth setup-link | update | status | restart | logs' >&2; exit 2 ;;
esac
CMD
chmod 755 /usr/local/bin/hearth
# Linger: the service runs without anyone logged in, from boot on.
loginctl enable-linger hearth
systemctl start "user@$(id -u hearth).service"
USER_RUN=(as_hearth env XDG_RUNTIME_DIR="/run/user/$(id -u hearth)" systemctl --user)
"${USER_RUN[@]}" daemon-reload
"${USER_RUN[@]}" enable -q hearth
"${USER_RUN[@]}" restart hearth

if [ "$CADDY" = 1 ]; then
  say 'Caddy'
  if ! command -v caddy >/dev/null; then
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -q
    apt-get install -y -q caddy
  fi
  FILE=/etc/caddy/Caddyfile
  # Only the file of the package (its welcome page) or one written here is replaced.
  if [ ! -e $FILE ] || grep -qE '^# Hearth|/usr/share/caddy' $FILE; then
    printf '# Hearth\n%s {\n\treverse_proxy 127.0.0.1:%s%s\n}\n' "$DOMAIN" "$PORT" "$TLS" > $FILE
    systemctl enable -q caddy
    systemctl restart caddy
  else
    printf '%s is in use. Add:\n\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$FILE" "$DOMAIN" "$PORT"
  fi
fi

say "Hearth runs at https://$DOMAIN"
hearth setup-link
echo 'Open only the ports 22, 80 and 443 in the firewall of this server.'
