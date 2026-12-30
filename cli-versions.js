// Versions of the AI CLIs: the installed one (`<cmd> --version`), the newest one (npm registry,
// where the CLI is published there, else the release file of its updater) and the command that
// updates it. The UI shows an update
// when the newest version is higher, and runs the command in a new tab on request.

// Antigravity is not on npm: its updater reads one file per system, {version, url, …}.
const AGY_RELEASES = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests';
function agyRelease(platform = process.platform, arch = process.arch, musl = platform === 'linux' && !process.report?.getReport().header.glibcVersionRuntime) {
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch];
  const system = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[platform];
  return cpu && system ? `${AGY_RELEASES}/${system}_${cpu}${musl ? '_musl' : ''}.json` : '';
}

// cmd: program; pkg: npm package with the newest version ('' = unknown); release: in its place, the
// address of a {version} file; update: command that
// updates the CLI (its own updater where it has one, else npm).
const CLI_VERSIONS = [
  { cmd: 'claude', pkg: '@anthropic-ai/claude-code', update: 'claude update' },
  { cmd: 'agy', pkg: '', release: agyRelease, update: 'agy update' },
  { cmd: 'copilot', pkg: '@github/copilot', update: 'copilot update' },
  { cmd: 'codex', pkg: '@openai/codex', update: 'npm install -g @openai/codex@latest' },
  { cmd: 'opencode', pkg: '@opencode/cli', update: 'opencode upgrade' },
  { cmd: 'gemini', pkg: '@google/gemini-cli', update: 'npm install -g @google/gemini-cli@latest' },
  { cmd: 'amp', pkg: '@sourcegraph/amp', update: 'npm install -g @sourcegraph/amp@latest' },
  { cmd: 'qwen', pkg: '@qwen-code/qwen-code', update: 'npm install -g @qwen-code/qwen-code@latest' },
  { cmd: 'crush', pkg: '@charmland/crush', update: 'npm install -g @charmland/crush@latest' },
  { cmd: 'cline', pkg: 'cline', update: 'npm install -g cline@latest' },
  { cmd: 'cursor-agent', pkg: '', update: 'cursor-agent update' },
  { cmd: 'goose', pkg: '', update: 'goose update' },
];

/** First version number (1.2.3) in a program's output, or ''. */
function parseVersion(out) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(out || ''));
  return m ? [m[1], m[2], m[3] ?? '0'].join('.') : '';
}

/** -1, 0 or 1 for two versions such as 2.1.3 (missing parts count as 0). */
function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Checks the given CLIs. run(cmd) → output of `<cmd> --version` (throws when missing);
 * latest(pkg or release address) → newest version ('' when unknown). Only installed CLIs are returned.
 */
async function checkVersions(cmds, { run, latest }) {
  const defs = CLI_VERSIONS.filter(d => cmds.includes(d.cmd));
  const rows = await Promise.all(defs.map(async d => {
    let version = '';
    try { version = parseVersion(await run(d.cmd)); } catch { return null; }
    let newest = '';
    const source = d.pkg || d.release?.();
    if (source) try { newest = parseVersion(await latest(source)); } catch {}
    return { cmd: d.cmd, version, latest: newest, update: d.update, outdated: !!(version && newest && compareVersions(version, newest) < 0) };
  }));
  return rows.filter(Boolean);
}

module.exports = { CLI_VERSIONS, agyRelease, parseVersion, compareVersions, checkVersions };
