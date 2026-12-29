// A Linux machine reached over SSH (remote-link.js): the system's ssh, so keys, agent and ssh config
// apply. This Glaring installs itself there (its own files, over the connection: nothing to download
// from GitHub, and both sides have the same version), starts it on 127.0.0.1 only and keeps a local
// port forward to it. What the user typed only ever is an argument of ssh, never part of a script.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');
const { publicUrl } = require('./auth');

class SshError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

/** user@host or a name from the ssh config. Anything ssh could take for an option is refused. */
function parseTarget(text) {
  const target = String(text || '').trim();
  const m = /^(?:([A-Za-z0-9_][A-Za-z0-9._-]*)@)?([A-Za-z0-9_:][A-Za-z0-9._:-]*)$/.exec(target);
  if (!m || target.length > 255) throw new SshError('invalid');
  return target;
}

// Host keys are checked strictly, whatever the ssh config says, and nothing asks for a password.
const OPTIONS = [
  'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ConnectTimeout=15', 'ServerAliveInterval=15', 'ServerAliveCountMax=3',
  // A shared connection (ControlMaster) would keep the forward alive after this process has ended.
  'ControlMaster=no', 'ControlPath=none', 'ForwardAgent=no', 'ForwardX11=no', 'PermitLocalCommand=no', 'RemoteCommand=none',
];

function sshArgs(target, command, { config = '', forward = null } = {}) {
  return [
    ...(config ? ['-F', config] : []), '-T', ...OPTIONS.flatMap(o => ['-o', o]),
    ...(forward ? ['-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${forward.local}:127.0.0.1:${forward.remote}`] : []),
    '--', parseTarget(target), ...command,
  ];
}

/** Why ssh itself failed, from what it wrote. */
function failure(stderr) {
  const code = /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key for .* has changed/i.test(stderr) ? 'hostkey-changed'
    : /Host key verification failed|host key is known|REVOKED HOST KEY/i.test(stderr) ? 'hostkey-unknown'
    : /Permission denied \(|Too many authentication failures/i.test(stderr) ? 'auth'
    : /Could not request local forwarding|cannot listen to port|bind.*Address already in use/i.test(stderr) ? 'forward'
    : /Could not resolve hostname|Connection refused|timed out|No route to host|Network is unreachable|Connection (closed|reset)|Connection to .* closed|client_loop|Connection (abort|corrupted)|kex_exchange_identification|not responding|Broken pipe/i.test(stderr) ? 'unreachable'
    : 'ssh';
  const detail = stderr.trim().split(/\r?\n/).filter(l => l && !/^[@\s]*$/.test(l)).slice(-3).join('\n').slice(-600);
  return new SshError(code, detail);
}

// ---- the scripts run on the target, by bash from its standard input ----

const PRELUDE = `set -u
umask 077
R="$HOME/.local/share/glaring-ssh"
out() { printf 'GL %s=%s\\n' "$1" "$2"; }
die() { out error "$1"; out detail "\${2:-}"; exit 1; }
version_of() { sed -n 's/.*"version": *"\\([0-9A-Za-z.+-]*\\)".*/\\1/p' "$1" 2>/dev/null | head -n 1; }
new_enough() { "$1" -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 13) ? 0 : 1)' 2>/dev/null; }
# Node of this installation, else the machine's own with npm.
find_node() {
  NODE="$R/node/bin/node"
  if new_enough "$NODE"; then return 0; fi
  NODE=$(command -v node || true)
  [ -n "$NODE" ] && new_enough "$NODE" && command -v npm >/dev/null
}
# The server this installation started, and no other process.
server_pid() {
  local pid
  pid=$(cat "$R/pid" 2>/dev/null) || return 1
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$(cd "$R/app" 2>/dev/null && pwd -P)" ] || return 1
  tr '\\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q 'server\\.js' || return 1
  echo "$pid"
}
stop_server() {
  local pid i
  pid=$(server_pid) || return 0
  kill "$pid" 2>/dev/null
  for i in $(seq 50); do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.2; done
  kill -9 "$pid" 2>/dev/null
}
# An installation made by install/linux.sh: its command names the user it runs as.
system_user() {
  local c u
  for c in /usr/local/bin/glaring /usr/local/bin/hearth; do
    u=$(sed -n 's/.*runuser .*-u \\(glaring\\|hearth\\) .*/\\1/p' "$c" 2>/dev/null | head -n 1)
    if [ -n "$u" ] && id "$u" >/dev/null 2>&1; then echo "$u"; return 0; fi
  done
  return 1
}
# Runs a script as that user, in the installation, with its server's settings.
as_system() {
  local u=$1 script=$2 home run
  home=$(getent passwd "$u" | cut -d: -f6)
  run='cd "$HOME/$1" || exit 1; set -a; . "$HOME/.config/$1/server.env" || exit 1; set +a; '"$script"
  if [ "$(id -un)" = "$u" ]; then HOME="$home" bash -c "$run" bash "$u" </dev/null
  else runuser -u "$u" -- env HOME="$home" bash -c "$run" bash "$u" </dev/null; fi
}
`;

// Changes nothing: what is there.
const PROBE = `${PRELUDE}main() {
  [ "$(uname -s)" = Linux ] || die nolinux "$(uname -s)"
  if u=$(system_user); then
    if [ "$(id -un)" != "$u" ] && [ "$(id -u)" != 0 ]; then die other-user "$u"; fi
    out system "$u"
    as_system "$u" 'printf "GL url=%s\\nGL port=%s\\n" "\${GLARING_PUBLIC_URL:-\${HEARTH_PUBLIC_URL:-}}" "\${PORT:-4455}"
      printf "GL version=%s\\n" "$(sed -n "s/.*\\"version\\": *\\"\\([0-9A-Za-z.+-]*\\)\\".*/\\1/p" package.json | head -n 1)"
      grep -q "pair-code" server.js && echo "GL paircode=1"; true' || die system-unreadable "$u"
    return 0
  fi
  [ -f "$R/app/package.json" ] && out version "$(version_of "$R/app/package.json")"
  [ "$(id -u)" = 0 ] && out root 1
  return 0
}
main </dev/null; exit $?
`;

// The files of this Glaring follow the last line, as a .tar.gz on the same standard input.
const INSTALL = `${PRELUDE}fetch() {
  if command -v curl >/dev/null; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null; then wget -qO "$2" "$1"
  else die missing-tools curl; fi
}
get_node() {
  local arch tmp base=https://nodejs.org/dist/latest-v24.x name
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) die no-node "$(uname -m)" ;; esac
  if ldd --version 2>&1 | grep -qi musl; then die no-node musl; fi
  tmp=$(mktemp -d "$R/download.XXXXXX") || die install-failed mktemp
  fetch "$base/SHASUMS256.txt" "$tmp/sums" || die install-failed 'Node.js could not be downloaded'
  name=$(sed -n "s/^[0-9a-f]*  \\(node-v[0-9.]*-linux-$arch\\.tar\\.gz\\)$/\\1/p" "$tmp/sums" | head -n 1)
  [ -n "$name" ] || die install-failed 'No Node.js for this machine'
  fetch "$base/$name" "$tmp/$name" || die install-failed 'Node.js could not be downloaded'
  (cd "$tmp" && grep "  $name$" sums | sha256sum -c - >/dev/null) || die install-failed 'Checksum of Node.js does not match'
  mkdir "$tmp/node" && tar -xzf "$tmp/$name" -C "$tmp/node" --strip-components=1 || die install-failed 'Node.js could not be unpacked'
  rm -rf "$R/node" && mv "$tmp/node" "$R/node" && rm -rf "$tmp"
  NODE="$R/node/bin/node"
  # So that the terminals find npm (to install AI CLIs): at the end of PATH, nothing of the user's is replaced.
  grep -qs 'glaring-ssh/node/bin' "$HOME/.profile" || printf '\\nPATH="$PATH:$HOME/.local/share/glaring-ssh/node/bin" # added by Glaring\\n' >> "$HOME/.profile"
}
main() {
  local missing='' t log
  mkdir -p "$R/data" || die install-failed "$R"
  # A failed installation leaves nothing half done behind.
  trap 'rm -rf "$R/app.new" "$R"/download.*' EXIT
  rm -rf "$R/app.new" "$R/app.old" && mkdir "$R/app.new" || die install-failed "$R"
  tar -xzf - -C "$R/app.new" || die install-failed 'The files did not arrive'
  # node-pty is compiled on Linux.
  for t in make g++ python3; do command -v "$t" >/dev/null || missing="$missing $t"; done
  [ -z "$missing" ] || die missing-tools "\${missing# }"
  find_node </dev/null || get_node </dev/null
  log="$R/install.log"
  (cd "$R/app.new" && PATH="$(dirname "$NODE"):$PATH" npm install --omit=dev --no-audit --no-fund) </dev/null >"$log" 2>&1 \\
    || die install-failed "$(grep -v '^$' "$log" | tail -n 4 | tr '\\n' ' ')"
  stop_server </dev/null
  if [ -d "$R/app" ]; then mv "$R/app" "$R/app.old" || die install-failed "$R/app"; fi
  mv "$R/app.new" "$R/app" || die install-failed "$R/app"
  rm -rf "$R/app.old"
}
main; exit $?
`;

const START = `${PRELUDE}free_port() {
  "$NODE" -e 'require("net").createServer().on("error", () => process.exit(1)).listen(+process.argv[1], "127.0.0.1", function () { console.log(this.address().port); this.close(); })' "$1" 2>/dev/null
}
main() {
  local pid port i bin
  R=$(cd "$R" && pwd -P) || die start-failed "$R"
  port=$(cat "$R/port" 2>/dev/null || true)
  case "$port" in ''|*[!0-9]*) port=0 ;; esac
  if pid=$(server_pid) && [ "$port" != 0 ]; then out port "$port"; out pid "$pid"; return 0; fi
  find_node || die start-failed 'Node.js is missing'
  # The port from before, unless somebody else has it now.
  [ "$port" != 0 ] && port=$(free_port "$port") || port=$(free_port 0) || die start-failed 'No free port'
  echo "$port" > "$R/port"
  bin=$(dirname "$NODE")
  cd "$R/app" || die start-failed "$R/app"
  # A server reachable only on this machine, and only with a login: other users of it get nothing.
  HOST=127.0.0.1 PORT="$port" GLARING_PUBLIC_URL="http://localhost:$port" GLARING_DATA="$R/data" GLARING_ID=ssh \\
    PATH="$HOME/.local/bin:$HOME/.npm-global/bin:$PATH:$bin" \\
    setsid nohup "$NODE" server.js </dev/null >"$R/server.log" 2>&1 &
  pid=$!
  echo "$pid" > "$R/pid"
  for i in $(seq 150); do
    if grep -q '^Glaring: http' "$R/server.log" 2>/dev/null; then out port "$port"; out pid "$pid"; return 0; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
  done
  die start-failed "$(grep -v '^$' "$R/server.log" | tail -n 4 | tr '\\n' ' ')"
}
main </dev/null; exit $?
`;

const PAIR_CODE = `${PRELUDE}main() {
  local port
  find_node || die pair-failed 'Node.js is missing'
  port=$(cat "$R/port") || die pair-failed 'No port'
  cd "$R/app" || die pair-failed "$R/app"
  GLARING_PUBLIC_URL="http://localhost:$port" GLARING_DATA="$R/data" GLARING_ID=ssh "$NODE" server.js pair-code || die pair-failed
}
main </dev/null; exit $?
`;

const SYSTEM_PAIR_CODE = `${PRELUDE}main() {
  local u
  u=$(system_user) || die pair-failed 'The installation is gone'
  as_system "$u" 'exec "$(command -v node)" server.js pair-code' || die pair-failed
}
main </dev/null; exit $?
`;

// Holds the forward open: ends when this Glaring is gone (its end of standard input closes), or when
// the server this Glaring started is gone, so that nobody else's program on its port gets requests.
const HOLD = `main() {
  echo 'GL ready=1'
  while :; do
    if read -r -t 2 _; then :; else [ $? -gt 128 ] || exit 0; fi
    [ "$1" = 0 ] || kill -0 "$1" 2>/dev/null || exit 3
  done
}
main "$@"; exit
`;

// ---- this Glaring's files, as a .tar.gz ----

function tarHeader(name, size, mode) {
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    const at = name.indexOf('/', name.length - 101);
    if (at < 0 || at > 155) throw new SshError('install-failed', 'Path too long: ' + name);
    [prefix, name] = [name.slice(0, at), name.slice(at + 1)];
  }
  const h = Buffer.alloc(512);
  const octal = (n, at, len) => h.write(n.toString(8).padStart(len - 1, '0') + '\0', at, 'ascii');
  h.write(name, 0, 100);
  octal(mode, 100, 8); octal(0, 108, 8); octal(0, 116, 8); octal(size, 124, 12); octal(0, 136, 12);
  h.write('        ', 148, 'ascii');
  h.write('0', 156, 'ascii');
  h.write('ustar\x0000', 257, 'ascii');
  h.write(prefix, 345, 155);
  h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
  return h;
}

/** What a server needs: the scripts, the phone page, the built UI, and a package.json to install from. */
function bundle(dir) {
  if (!fs.existsSync(path.join(dir, 'web', 'build', 'index.html'))) throw new SshError('no-ui');
  const files = [];
  const walk = rel => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const sub = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(sub); else if (e.isFile()) files.push(sub);
    }
  };
  for (const e of fs.readdirSync(dir, { withFileTypes: true }))
    if (e.isFile() && (e.name.endsWith('.js') || ['package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md'].includes(e.name))) files.push(e.name);
  walk('mobile');
  walk('web/build');
  // The desktop app's package.json lacks parts of the original: only what npm needs here.
  const { name, version, type, engines, dependencies, allowScripts } = require(path.join(dir, 'package.json'));
  const entries = [['package.json', Buffer.from(JSON.stringify({ name, version, type, engines, dependencies, allowScripts }, null, 2) + '\n')],
    ...files.map(f => [f, fs.readFileSync(path.join(dir, f))])];
  const blocks = entries.flatMap(([f, data]) => [tarHeader(f, data.length, 0o644), data, Buffer.alloc((512 - data.length % 512) % 512)]);
  return zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

const facts = text => Object.fromEntries([...text.matchAll(/^GL (\w+)=(.*?)\r?$/gm)].map(m => [m[1], m[2]]));
const compareVersions = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

/**
 * version: of this Glaring, from appDir. run: the ssh program; config: an ssh config file instead of
 * the user's (both can be set by environment variables).
 */
function createSsh({ version, appDir = __dirname, run = process.env.GLARING_SSH || 'ssh', config = process.env.GLARING_SSH_CONFIG || '' }) {
  const children = new Set();

  function start(args) {
    const child = spawn(run, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    children.add(child);
    child.on('close', () => children.delete(child));
    child.on('error', () => children.delete(child));
    child.stdin.on('error', () => {});
    return child;
  }

  // Runs a script on the target, resolves what it reports.
  function script(target, text, { payload, timeout = 60000 } = {}) {
    const args = sshArgs(target, ['bash', '-s'], { config });
    return new Promise((resolve, reject) => {
      const child = start(args);
      let stdout = '', stderr = '';
      const timer = setTimeout(() => { stderr += '\nConnection timed out'; child.kill(); }, timeout);
      child.stdout.on('data', d => { stdout = (stdout + d).slice(-20000); });
      child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
      child.on('error', e => { clearTimeout(timer); reject(new SshError(e.code === 'ENOENT' ? 'nossh' : 'ssh', e.message)); });
      child.on('close', code => {
        clearTimeout(timer);
        const said = facts(stdout);
        if (said.error) return reject(new SshError(said.error, said.detail || ''));
        if (code) return reject(failure(stderr));
        resolve({ said, stdout });
      });
      child.stdin.write(text);
      child.stdin.end(payload);
    });
  }

  return {
    /**
     * Makes sure Glaring runs on the target. Installs it when there is none; upgrade: replaces an
     * older one installed this way. Never touches an installation of install/linux.sh.
     * allowRoot: the user agreed to install it for root, where it and all it starts run as root.
     * Returns {mode: 'managed'|'system', origin, port, pid}.
     */
    async ensure(target, { upgrade = false, allowRoot = false, onStep = () => {} } = {}) {
      onStep('connecting');
      const { said } = await script(target, PROBE);
      if (said.system) {
        if (!said.paircode) throw new SshError('too-old', said.version || '');
        let origin;
        try { origin = publicUrl(said.url).origin; } catch { throw new SshError('system-unreadable', said.system); }
        if (!/^\d{1,5}$/.test(said.port || '')) throw new SshError('system-unreadable', said.system);
        return { mode: 'system', origin, port: Number(said.port), pid: 0 };
      }
      if (!said.version && said.root && !allowRoot) throw new SshError('root');
      if (!said.version || (upgrade && compareVersions(version, said.version) > 0)) {
        onStep('installing');
        await script(target, INSTALL, { payload: bundle(appDir), timeout: 15 * 60 * 1000 });
      }
      onStep('starting');
      const started = (await script(target, START)).said;
      const port = Number(started.port), pid = Number(started.pid);
      if (!port || !pid) throw new SshError('start-failed');
      return { mode: 'managed', origin: `http://localhost:${port}`, port, pid };
    },

    /** A code that pairs once, made on the target: only somebody with a shell there can. */
    async pairCode(target, { mode }) {
      const { stdout } = await script(target, mode === 'system' ? SYSTEM_PAIR_CODE : PAIR_CODE);
      const code = /^[ \t]*([A-Za-z0-9_-]{43})[ \t]*\r?$/m.exec(stdout)?.[1];
      // What the script wrote is not repeated: it may hold the code.
      if (!code) throw new SshError('pair-failed');
      return code;
    },

    /** The forward: {port (on this machine), closed: resolves with why it ended, close()}. */
    async tunnel(target, { port: remote, pid }) {
      const local = await freePort();
      const child = start(sshArgs(target, ['bash', '-s', '--', String(Number(pid) || 0)], { config, forward: { local, remote: Number(remote) } }));
      let stderr = '';
      child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
      const closed = new Promise(resolve => {
        child.on('error', e => resolve(new SshError(e.code === 'ENOENT' ? 'nossh' : 'ssh', e.message)));
        child.on('close', code => resolve(code === 3 ? new SshError('server-stopped') : code === 0 ? new SshError('closed') : failure(stderr)));
      });
      // Only once the script answers is the local port ssh's: nothing is sent to it before.
      const ready = new Promise(resolve => {
        let text = '';
        child.stdout.on('data', d => { if ((text = (text + d).slice(-200)).includes('GL ready=1')) resolve(null); });
      });
      const timer = setTimeout(() => { stderr += '\nConnection timed out'; child.kill(); }, 45000);
      child.stdin.write(HOLD);
      const failed = await Promise.race([ready, closed]);
      clearTimeout(timer);
      if (failed) throw failed;
      // A forward that was up and ended is a lost connection, whatever ssh says about it: try again.
      const lost = closed.then(e => (e.code === 'ssh' ? new SshError('closed', e.detail) : e));
      return { port: local, closed: lost, close: () => { child.kill(); } };
    },

    /** Ends the ssh processes this Glaring started, and only those. */
    close() { for (const child of children) child.kill(); },
  };
}

module.exports = { createSsh, parseTarget, sshArgs, failure, bundle, SshError, scripts: { PRELUDE, PROBE, INSTALL, START, PAIR_CODE, SYSTEM_PAIR_CODE, HOLD } };
