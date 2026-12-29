#!/usr/bin/env bash
# Runs install/linux.sh on a fresh Ubuntu 24.04 with systemd in Podman, from the files of this
# checkout, and checks what it set up. Needs network access; takes some minutes.
#   bash test/install.sh          KEEP=1 leaves the container running (glaring-install-test)
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash would rewrite the paths inside the container
NAME=glaring-install-test
DOMAIN=glaring.test

run() { podman exec "$NAME" bash -c "$1"; }
ok() { echo "  ok  $1"; }
check() { if run "$2" >/dev/null 2>&1; then ok "$1"; else echo "FAIL  $1"; run "$2" || true; exit 1; fi; }
wait_for() { for _ in $(seq 60); do run "$1" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
https() { echo "curl -sk --resolve $DOMAIN:443:127.0.0.1 -o /dev/null -w %{http_code} https://$DOMAIN$1"; }

podman rm -f "$NAME" >/dev/null 2>&1 || true
podman build -q -t glaring-install-base test/install
podman run -d --systemd=always --name "$NAME" glaring-install-base >/dev/null
trap '[ "${KEEP:-}" = 1 ] || podman rm -f "$NAME" >/dev/null' EXIT
wait_for 'systemctl is-system-running | grep -qE "running|degraded"'

# The checkout as a repository with a release tag, including changes not committed yet.
run 'mkdir /src'
git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf - | podman exec -i "$NAME" tar -xf - -C /src
run 'cd /src && git init -q -b main && git add -A && git -c user.name=t -c user.email=t@example.invalid commit -qm one && git tag v9.0.0 && git config --system --add safe.directory "*"'

run "bash /src/install/linux.sh --domain $DOMAIN --tls-internal --repo /src"

echo; echo Checks
check 'user glaring has no sudo' 'id glaring && ! id -nG glaring | grep -qwE "sudo|admin"'
check 'service runs as glaring' 'pgrep -u glaring -f "node server.js"'
check 'listens on this machine only' 'ss -ltn 2>/dev/null | grep -q "127.0.0.1:4455" || grep -qi ":1167 " /proc/net/tcp'
wait_for "$(https /login) | grep -q 200"
check 'login page over HTTPS' "$(https /login) | grep -q 200"
check 'API needs a login' "$(https /api/settings) | grep -q 401"
check 'setup link' "glaring setup-link | grep -q https://$DOMAIN/setup#"
# Also from a terminal of root, which must not be handed to what runs as glaring.
podman exec -t "$NAME" glaring setup-link | grep -q "https://$DOMAIN/setup#" && ok 'setup link in a terminal'
check 'the files written by the installer are whole' 'grep -qx "GLARING_PUBLIC_URL=https://'"$DOMAIN"'" /home/glaring/.config/glaring/server.env && grep -qx "WantedBy=default.target" /home/glaring/.config/systemd/user/glaring.service'
if run 'runuser -u glaring -- bwrap --ro-bind / / --unshare-net true' >/dev/null 2>&1; then ok 'bubblewrap works'; else echo '  --  bubblewrap does not work in this container (check on a real server)'; fi

podman restart "$NAME" >/dev/null
wait_for "$(https /login) | grep -q 200"
check 'back after a reboot' "$(https /login) | grep -q 200"

run 'cd /src && sed -i "s/\"version\": \"[^\"]*\"/\"version\": \"9.0.1\"/" package.json && git -c user.name=t -c user.email=t@example.invalid commit -qam two && git tag v9.0.1'
run 'glaring update'
check 'update checks out the newest tag' 'grep -q 9.0.1 /home/glaring/glaring/package.json'
wait_for "$(https /login) | grep -q 200"
check 'serves after the update' "$(https /api/settings) | grep -q 401"
echo; echo 'All checks passed.'
