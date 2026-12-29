#!/usr/bin/env bash
# Sets up Glaring as a remote server on Ubuntu 24.04 (run as root):
#
#   sudo ./linux.sh --domain glaring.example.ch
#
# Installs Node, Caddy (HTTPS) and the sandbox packages of Claude Code, creates the user "glaring"
# (no sudo) and runs Glaring as its systemd service. Prints a link to register the first passkey.
# Point the domain's DNS record at this machine first. Running it again updates the setup.
#
#   --domain NAME    host name browsers use (required)
#   --no-caddy       you run a reverse proxy yourself: forward HTTPS to the port, with WebSockets
#   --listen ADDR    address Glaring listens on (127.0.0.1; 0.0.0.0 for a proxy in a container)
#   --port N         port Glaring listens on (4455)
#   --tls-internal   Caddy signs the certificate itself (tests, no public DNS)
#   --repo URL       where to get Glaring from
#   --ref REF        branch or tag (newest release tag)
set -euo pipefail

DOMAIN='' CADDY=1 LISTEN=127.0.0.1 PORT=4455 TLS='' REPO=https://github.com/rapdue/glaring.git REF=''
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
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || { echo 'Give the host name: --domain glaring.example.ch' >&2; exit 2; }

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

# A server set up before 2.0 keeps its user, folders and service under the former name.
if id hearth >/dev/null 2>&1; then NAME=hearth; else NAME=glaring; fi

say "User $NAME"
id "$NAME" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$NAME"
HOME_DIR=$(getent passwd "$NAME" | cut -d: -f6)
APP=$HOME_DIR/$NAME
# --pty: what runs as that user, which the AI agents can change, never gets root's terminal.
as_app() { runuser --pty -u "$NAME" -- env HOME="$HOME_DIR" "$@"; }
# AI CLIs installed with npm -g go to the user's own folder: there is no sudo.
grep -q '^prefix=' "$HOME_DIR/.npmrc" 2>/dev/null || as_app sh -c 'echo "prefix=$HOME/.npm-global" >> "$HOME/.npmrc"'
grep -q '.npm-global' "$HOME_DIR/.profile" 2>/dev/null || as_app sh -c 'echo "PATH=\"\$HOME/.npm-global/bin:\$HOME/.local/bin:\$PATH\"" >> "$HOME/.profile"'

say 'Glaring'
[ -d "$APP/.git" ] || as_app git clone -q "$REPO" "$APP"
as_app mkdir -p "$HOME_DIR/.config/$NAME" "$HOME_DIR/.config/systemd/user"
as_app tee "$HOME_DIR/.config/$NAME/server.env" >/dev/null <<ENV
GLARING_PUBLIC_URL=https://$DOMAIN
HOST=$LISTEN
PORT=$PORT
ENV
as_app bash "$APP/install/update.sh" --no-restart ${REF:+--ref "$REF"}

say 'Service'
as_app tee "$HOME_DIR/.config/systemd/user/$NAME.service" >/dev/null <<UNIT
[Unit]
Description=Glaring

[Service]
WorkingDirectory=%h/$NAME
EnvironmentFile=%h/.config/$NAME/server.env
Environment=PATH=%h/.npm-global/bin:%h/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/usr/bin/env node server.js
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
sed "s/@NAME@/$NAME/g" > /usr/local/bin/glaring <<'CMD'
#!/bin/sh
# glaring setup-link | pair-code | update [--ref REF] | status | logs | restart
# --pty: what runs as that user, which the AI agents can change, never gets the terminal of root.
[ "$(id -un)" = @NAME@ ] || exec runuser --pty -u @NAME@ -- "$0" "$@"
export HOME="$(getent passwd @NAME@ | cut -d: -f6)" XDG_RUNTIME_DIR="/run/user/$(id -u)"
cd "$HOME/@NAME@" || exit 1
case "$1" in
  setup-link|pair-code) set -a; . "$HOME/.config/@NAME@/server.env"; set +a; exec node server.js "$1" ;;
  update) shift; exec bash install/update.sh "$@" ;;
  status) exec systemctl --user status @NAME@ ;;
  restart) exec systemctl --user restart @NAME@ ;;
  logs) exec journalctl --user -u @NAME@ -n 100 ;;
  *) echo 'Usage: glaring setup-link | pair-code | update | status | restart | logs' >&2; exit 2 ;;
esac
CMD
chmod 755 /usr/local/bin/glaring
# The former command: paired apps before 2.0 update with it.
ln -sfn glaring /usr/local/bin/hearth
# Linger: the service runs without anyone logged in, from boot on.
loginctl enable-linger "$NAME"
systemctl start "user@$(id -u "$NAME").service"
USER_RUN=(as_app env XDG_RUNTIME_DIR="/run/user/$(id -u "$NAME")" systemctl --user)
"${USER_RUN[@]}" daemon-reload
"${USER_RUN[@]}" enable -q "$NAME"
"${USER_RUN[@]}" restart "$NAME"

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
  if [ ! -e $FILE ] || grep -qE '^# (Glaring|Hearth)|/usr/share/caddy' $FILE; then
    printf '# Glaring\n%s {\n\treverse_proxy 127.0.0.1:%s%s\n}\n' "$DOMAIN" "$PORT" "$TLS" > $FILE
    systemctl enable -q caddy
    systemctl restart caddy
  else
    printf '%s is in use. Add:\n\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$FILE" "$DOMAIN" "$PORT"
  fi
fi

say "Glaring runs at https://$DOMAIN"
glaring setup-link
echo 'Open only the ports 22, 80 and 443 in the firewall of this server.'
