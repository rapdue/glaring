<h1 align="center"><img src="docs/logo.svg" alt="" width="64" valign="middle"> Glaring</h1>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-5e81ac?style=flat" alt="License: MIT">
  <img src="https://img.shields.io/badge/Windows%20%7C%20Linux-81a1c1?style=flat" alt="Windows and Linux">
</p>

<p align="center">
  Run many terminals and AI coding CLIs side by side, grouped by project, with git right next to them.<br>
  Claude Code, Codex, GitHub Copilot, Antigravity and OpenCode, in the browser or as a desktop app.
</p>

<h3 align="center"><a href="#install">Install</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#remote-server">Remote server</a> &nbsp;·&nbsp; <a href="#security">Security</a></h3>

<p align="center"><img src="docs/features/sidebar.gif" alt="A project section with its changes, worktree count, containers and saved pages, Spotify and plan usage below" width="900"></p>

Glaring is for people who keep several AI agents and shells busy in several repositories at once.
Every folder gets a section in the sidebar; every console in it keeps running when you close the
browser tab, and comes back after a restart. A section shows at a glance what goes on in its project:
changed lines, git worktrees, Podman or Docker containers with their web addresses, and the pages your
agent built.

## Features

<table>
<tr>
<td width="36%" valign="middle">

### Consoles per project

Shells and AI CLIs grouped by folder. Each tab says whether it is working, waiting for you or done.

</td>
<td width="64%"><a href="docs/features/terminals.gif"><img src="docs/features/terminals.gif" alt="Three projects with their terminals"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Git view

Graph of all branches, staging, commit, push and pull, diffs side by side. Always one click from the tab.

</td>
<td width="64%"><a href="docs/features/git-view.gif"><img src="docs/features/git-view.gif" alt="The changes of a project with a side by side diff"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Worktrees

Create a worktree from the section menu. It stays inside its repository, and an agent that moves into one takes its tab there.

</td>
<td width="64%"><a href="docs/features/worktrees.gif"><img src="docs/features/worktrees.gif" alt="A new worktree is created"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Bots

A saved instruction for an AI CLI with its rights, started by hand, daily or when a review is asked for. It can hand over to the next bot.

</td>
<td width="64%"><a href="docs/features/bots.gif"><img src="docs/features/bots.gif" alt="A new bot is set up"></a></td>
</tr>
</table>

### Your agent talks back

<table>
<tr>
<td width="36%" valign="middle">

### Questions on a page

Say <em>ask me in Glaring</em>: the questions show as a page, each with a recommended answer, and the answers go back to the session.

</td>
<td width="64%"><a href="docs/features/questions.gif"><img src="docs/features/questions.gif" alt="Questions of an agent are answered"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Pages from the agent

Say <em>show it in Glaring</em>: reports, tables and diagrams become pages that stay in their section. They have no network access.

</td>
<td width="64%"><a href="docs/features/pages.gif"><img src="docs/features/pages.gif" alt="A page built by an agent"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Plan limits

How much of your Claude, Codex, Copilot and Antigravity plans is used, and when it resets.

</td>
<td width="64%"><a href="docs/features/usage.gif"><img src="docs/features/usage.gif" alt="The plan usage of each AI CLI"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Spotify

So your agents can listen to music while they work. ;) They have not said thank you yet, so feel free to listen in.<br><br>Needs Premium and your own Spotify app.

</td>
<td width="64%"><a href="docs/features/spotify.gif"><img src="docs/features/spotify.gif" alt="Spotify controls in the sidebar"></a></td>
</tr>
</table>

### Files and looks

<table>
<tr>
<td width="36%" valign="middle">

### Files

Browse the files of a tab, edit them with syntax colours, open them in VS Code.

</td>
<td width="64%"><a href="docs/features/files.gif"><img src="docs/features/files.gif" alt="The file view with a preview"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Folders

All your repositories at a glance: what is changed, what is not pushed, which containers run.

</td>
<td width="64%"><a href="docs/features/folders.gif"><img src="docs/features/folders.gif" alt="The folders view"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Themes

Nord by default, plus six more for the UI and the terminals. English and German.

</td>
<td width="64%"><a href="docs/features/themes.gif"><img src="docs/features/themes.gif" alt="Switching themes"></a></td>
</tr>
</table>

### Away from your desk

<table>
<tr>
<td width="36%" valign="middle">

### Cloudflare Tunnel and phone

Reach your Glaring from another computer through a <a href="#cloudflare-tunnel">Cloudflare Tunnel</a> with a passkey login, or from the <a href="#phone-android">Android app</a>.

</td>
<td width="64%"><a href="docs/features/access.gif"><img src="docs/features/access.gif" alt="The access settings"></a></td>
</tr>
<tr>
<td width="36%" valign="middle">

### Linux machines over SSH

Add a machine with your SSH key. Glaring installs itself there and you switch machines in the sidebar.

</td>
<td width="64%"><a href="docs/features/ssh.gif"><img src="docs/features/ssh.gif" alt="Adding a machine over SSH"></a></td>
</tr>
</table>

Or run Glaring as a [remote server](#remote-server) on your own Linux machine, behind a passkey login.

<sub>The animations are recorded from Glaring with demo projects and made-up usage and music data.</sub>

### And also

Subagents listed under their tab · sessions that survive restarts · history of old sessions ·
desktop notifications · sections and pages with colors, one window per screen · running time and token
analytics · folder views (your own web pages next to a tab) · clickable links · updates for the AI CLIs ·
setup guide.

<details>
<summary><b>All features in detail</b></summary>

- **Clickable links.** A URL a program prints opens in the browser, a local folder in the file
  manager and a local file in VS Code (at its line, as in `server.js:42`). On Windows an `.exe` or
  `.msi` is started instead, after asking.
- **Consoles per project.** PowerShell, cmd, Git Bash, WSL, bash, zsh or fish, and the AI CLIs
  [Claude Code](https://github.com/anthropics/claude-code), Antigravity (`agy`),
  [GitHub Copilot CLI](https://github.com/github/copilot-cli), [OpenAI Codex](https://github.com/openai/codex)
  and [OpenCode](https://github.com/sst/opencode). Only installed ones are offered.
- **Files and changes at hand.** Two buttons at the top right open the files or the git changes of the
  tab's folder; a third one opens that folder in the file manager.
- **Bots.** A saved instruction for an AI CLI, started as a normal tab: its instruction (own text or a
  file of the project), skill files to read, rights (read only, ask, or full) and, if wanted, a new git
  worktree for each run. *Read only* is offered for Claude Code, Codex and GitHub Copilot.
  **Hand over:** tell Claude Code "then hand over to Reviewer", or use the button on a tab: the bot
  starts in a new tab, in the same folder. A bot with *full* rights is only started by you. With the
  agent hooks on, Claude Code is reminded once when it stops with a handover still open.
  **On its own**, while Glaring runs: daily at a time, or when your review of a pull request is asked
  for (needs the GitHub CLI; read only, the pull request is not checked out, nothing is posted).
- **Git worktrees.** A worktree is shown inside its repository's section, and an AI CLI that moves into
  one takes its tab there. Right click the section to create or open a worktree.
- **Your theme stays.** A program cannot replace the text and background colour of the terminals.
- **Status at a glance.** Each tab shows whether it is working, waiting for you or done, with
  optional desktop notifications. Running time is counted per tool and, for the AI CLIs, per section; the
  analytics page also reads the local logs of the AI CLIs (turns, tokens, models).
  With *AI CLI status through hooks* Claude Code, Codex, GitHub Copilot and
  Antigravity report working, waiting and done themselves (Glaring asks when one is first opened,
  before it adds hooks to its configuration); otherwise Glaring judges by the terminal output.
  Codex runs the hooks only after you trust them once with `/hooks`.
  A CLI that reports its state in its output ([Program Status, OSC 7501](https://www.superlogical.com/rex/docs/build/program-status),
  e.g. Claude Code) needs neither: the tab also shows what it waits for, such as the permission it asks
  for. The hooks, when on, still provide resume and the folder.
  The desktop app marks its taskbar icon while a tab that finished or waits has not been looked at.
  With *Auto move session to new folder* (off by default) a tab follows a `cd` in PowerShell, cmd or Bash,
  and its AI CLI (needs the hooks), to the section of the folder or worktree. A section opened that way closes again with its last
  tab, and a section without tabs closes when its folder is deleted.
- **Plan limits.** The bottom of the sidebar shows, and on a click in detail with today's running time, for each CLI you are logged in to, how much of its
  plan Claude Code, Codex, GitHub Copilot and Antigravity have used and when that resets. To get the
  numbers Glaring asks Anthropic (at most every 15 minutes), OpenAI and GitHub with the login the CLI
  stored (for Copilot that of the GitHub CLI for the same account, or `COPILOT_GITHUB_TOKEN`); each
  token goes only to its own vendor and is never renewed. These addresses are not documented and may
  change. For Antigravity it runs `agy usage`. On macOS Claude Code has no numbers (login in the
  keychain).
- **Subagents, read only.** The subagents that Claude Code, Codex, GitHub Copilot and Antigravity
  start themselves are listed under their tab (running or finished, with their duration, nested ones
  indented). A click shows the task, the tool calls and the answer in place of the terminal, as they
  happen; nothing can be typed to them. Needs the status through hooks. Glaring reads this from the CLI's
  own logs, whose format is not documented and may change with a new version of the CLI. Codex stores
  the task of a subagent encrypted, so it is not shown.
- **Questions on a page.** Tell Claude Code to *ask me in Glaring*: its questions, each with a
  recommended answer, show on a page of the tab instead of the terminal, and the answers go back to
  the session when you submit them. Unanswered questions stay with their tab over a restart; their answers are then typed into the resumed session. For tabs of Claude Code, Codex, GitHub Copilot and
  OpenCode 2 that Glaring opens: the CLI gets the tool for that run, its configuration is not changed
  (OpenCode: not when `OPENCODE_CONFIG` is set already). Not for Antigravity, which takes MCP servers
  only from its own configuration.
- **Pages from the agent.** Tell Claude Code to *show it in Glaring*: a report, table or diagram it
  builds shows as a page. The page has no network access; a button on it can put text into the input
  line, which you send yourself. A page can show picture files of the computer, such as screenshots. Pages are saved under their section, survive restarts and are deleted
  only when you delete them or close the section, which asks first. For the same tabs as
  questions on a page. A page with a prompt can be
  built again: the button on it starts the AI CLI in a tab "↻ title", which replaces the one of the
  run before, and the clock sets it to run every few minutes or hours, or daily. The agent sends the
  prompt along with the page; you can change it. Permission prompts stop a run until you answer
  them, unless you switch them off for that page. Times count only while Glaring runs.
- **Folder views.** *Settings → General* adds web pages of your own (a board, a dashboard, a dev
  server's preview) as buttons next to Files and Changes; `{folder}` in the address is the folder of
  the tab. A page that forbids being framed stays empty.
- **Spotify.** Connected under *Settings → General*, the sidebar shows what plays, above the usage:
  play, pause, skip, position, volume and device. It needs Spotify Premium and your own app from the
  [Spotify developer dashboard](https://developer.spotify.com/dashboard): Glaring shows the redirect
  URI to add there. The login and its tokens stay in Glaring's data folder (`spotify.json`).
- **Sessions survive.** Open tabs and their output are kept by the server; after a restart the AI
  CLIs resume their last session. Old sessions can be reopened from the history.
  With the hooks on, each tab of Claude Code, Codex, GitHub Copilot and Antigravity remembers its
  own conversation: *Restart* and a server restart continue exactly that one.
- **Faster start of AI CLIs** (Windows, optional). *AI CLI start: via cmd* skips PowerShell, which
  takes about half a second to start; the tab is a cmd after the CLI ends.
- **Sections and pages.** Colors, renaming, fixed / A–Z / last-finished order, collapse all; pages
  such as work and private, plus an All page that shows and searches everything. A page can also
  open in its own window, e.g. one per screen; closing that window gives the page back.
- **AI CLI updates.** The settings show the installed version of each AI CLI and update or install
  it in a new tab.
- **Git view.** Graph of all branches, staging, commit, push/pull, diffs inline or side by side.
  A file opens at its first change.
- **Folder view.** Browse folders; repositories show their changes (green: clean and pushed), compose projects their
  Podman or Docker containers, with links to their web addresses.
- **File view.** All files of a section; a text file opens in an editor with syntax colours.
  Ctrl+S saves, and a file an agent changed meanwhile is not overwritten without asking. Files and
  folders also open in VS Code or the file manager. Upload files from the computer you are sitting at
  with the button or by dropping them on the view.
- **Remote server.** Run it on your own Linux server, behind a passkey login.
- **Setup guide.** A new installation walks you through language and theme, the AI CLIs to install,
  status hooks and notifications, and the default folder, with the recommended choices marked. Every
  step can be skipped; *Settings → General* runs it again.
- **One place for state.** Settings, sections and pages live in a small SQLite database that the
  browser and the desktop app share.
- English and German UI. Windows and Linux (macOS untested).

</details>

## Install

### Desktop app

| | Download |
| --- | --- |
| Windows installer | [Glaring-Setup.exe](https://github.com/rapdue/glaring/releases/latest/download/Glaring-Setup.exe) |
| Windows portable | [Glaring-portable.exe](https://github.com/rapdue/glaring/releases/latest/download/Glaring-portable.exe) |
| Linux AppImage | [Glaring.AppImage](https://github.com/rapdue/glaring/releases/latest/download/Glaring.AppImage) |
| Linux .deb | [all releases](https://github.com/rapdue/glaring/releases) |

The Windows installer installs per user (no admin rights). The installed app and the AppImage
**update themselves**: a new release downloads in the background and installs when you quit
Glaring, or right away from the tray menu. The portable exe does not update.

- The app's own server listens on a random port that only its window can use.
- **Browser access** is off until you switch it on in Settings (port 4455 by default); it then
  opens again at every start. The tray menu switches it too.
- Closing the window asks whether Glaring should keep running in the tray (with "remember").

The installers are not code-signed yet, so Windows SmartScreen asks once before running them.

### Browser, from source

Needs [Node.js](https://nodejs.org) 22.13 or newer (24 recommended) and git.

```sh
git clone https://github.com/rapdue/glaring.git
cd glaring
npm install
npm run web:build    # the user interface (SvelteKit), once and after changes to web/
npm start            # http://localhost:4455
```

On Windows, `.\start.ps1` does the same and opens the browser.

### Docker / Podman

```sh
GLARING_ROOT=/path/to/your/code docker compose up -d     # http://localhost:4455
```

The container sees only `GLARING_ROOT` (as `/work`). Behind a Traefik reverse proxy, add
[`compose.traefik.yaml`](compose.traefik.yaml).

## Remote server

Run Glaring on your own server, so that the AI CLIs keep working while your computer is off, and
open it in any browser, also on the phone. Everything needs a login with a passkey. You need an
Ubuntu 24.04 server (2 vCPU and 4 GB RAM are a sensible minimum) and a host name whose DNS record
points at it. On the server, as root:

```sh
d=$(mktemp -d) && git clone https://github.com/rapdue/glaring.git "$d" && bash "$d/install/linux.sh" --domain glaring.example.ch
```

Always clone into a new folder like this: a fixed path in `/tmp` could be prepared by a program on
the server, and you run the script as root.

The script installs Node, [Caddy](https://caddyserver.com) for HTTPS and the packages of Claude
Code's sandbox, creates the user `glaring` (without sudo), runs Glaring as its service and prints a
link. Open it within 15 minutes to register your first passkey (Windows Hello, phone or security
key). Allow only the ports 22, 80 and 443 in the server's firewall.

Then, in a Glaring terminal on the server: install and log in to your AI CLIs (Settings offers the
installation), and give git access to your repositories, e.g. with `gh auth login` or an SSH key.
Grant only what the agents need: a fine-grained token for chosen repositories, and branch
protection on `main`.

On the server:

| Command | Does |
| --- | --- |
| `glaring setup-link` | A new link to register a passkey, also when all are lost |
| `glaring pair-code` | A code that pairs one Glaring, once, within 2 minutes ([over SSH](#a-linux-machine-over-ssh) it is made for you) |
| `glaring update` | Installs the newest release and restarts; running terminals end, the AI CLIs resume |
| `glaring status`, `logs`, `restart` | The service |

With your own reverse proxy use `--no-caddy`, and `--listen 0.0.0.0` if the proxy runs in a
container (then keep the port closed in the firewall). The proxy must keep the `Host` header,
forward WebSockets and set `X-Forwarded-For`.

To try it on your computer with Podman or Docker (http is accepted for `localhost` only):

```sh
podman build -t glaring-server .
podman run -d --name glaring-server -p 4460:4455 -e GLARING_PUBLIC_URL=http://localhost:4460 glaring-server
podman exec glaring-server node server.js setup-link
```

After a reboot of the server the CLIs start again once a window connects.

### Pair your Glaring with the server

The Glaring on your computer can show the server in its own window: its terminals and their state,
pasting images, and notifications. Both need Glaring 1.12.0 or later.

The button at the bottom of the sidebar names the machine you see, *This computer* at first. It opens
a menu to switch between this computer and your paired servers; a dot tells of a machine that needs
you, is busy or has finished.

1. On your computer: that button → *Add machine* (or *Settings* → *Access* → *Your server*), enter
   the server's address. A code appears.
2. Open the server in the browser with the button below it, log in with your passkey and enter the code.

You can pair several servers this way. *Manage machines* in the menu leads to the settings, where each
can be removed, updated or, after its pairing has ended, paired again.

The server then lists this Glaring among the logins, where you can remove it; unused for 30 days, it
ends by itself. **The token on your computer runs commands on the server**: treat the computer like a
logged-in browser. A paired Glaring cannot add passkeys or remove logins itself, but whoever can run
commands on the server can change its database.

A server's page is the server's own UI, loaded through a further port of your Glaring that only this
computer reaches, one per server, so it cannot touch your local terminals or those of another server. It works where Glaring is opened on the
computer it runs on (desktop app, `localhost`). When the versions differ, the page says so and offers
to update the server (`glaring update`, which ends the terminals there).

### A Linux machine over SSH

A Linux machine you can already reach with `ssh` needs no domain, no root and no open port. On your
computer: the machine button → *Add machine via SSH*, enter `user@host` or a name from your SSH config.

Your system's `ssh` is used, so your keys, agent and `~/.ssh/config` apply (set the port there).
**Keys only**: nothing can ask for a password. Host keys are checked strictly: connect to a new
machine once with `ssh` in a terminal and compare its fingerprint, otherwise it is refused.

Glaring then

1. installs itself into `~/.local/share/glaring-ssh` when it is not there: it copies its own files
   over the connection (same version on both sides), downloads Node.js if there is none new enough
   (checksum verified, and its folder is added at the end of `PATH` in `~/.profile`) and runs
   `npm install`. The machine needs `python3`, `make` and `g++` (`apt install build-essential python3`),
   `curl` or `wget`, internet access to nodejs.org and npm, and `git` for the git view;
2. starts it on `127.0.0.1` only, behind the login of a remote server, so other users of the machine
   get nothing;
3. keeps a port forward to it and pairs with a code made on the machine over SSH.

A lost connection is made again by itself; a refused login or host key is not retried. Quitting
Glaring ends the SSH connection only: the server and its terminals keep running, until the machine
restarts (the next connection starts it again). *Remove* also leaves them there; to remove them too,
run on the machine `kill $(cat ~/.local/share/glaring-ssh/pid); rm -rf ~/.local/share/glaring-ssh`.
*Update server* copies your Glaring's version over again and restarts it.

An installation made by `install/linux.sh` is used as it is, not changed: connect as its user
(`glaring` or `hearth`) or as root. It must have `pair-code` (the release that brings SSH or newer).
Where you connect as `root` to a machine without Glaring, it asks first: everything would run as root.
Windows and macOS machines cannot be added this way.

## Cloudflare Tunnel

Reach the Glaring on your computer from another one, with a browser only. No port is opened:
`cloudflared` connects out to Cloudflare.

1. Install `cloudflared` (Windows: `winget install Cloudflare.cloudflared`).
2. In Cloudflare, create a tunnel and add a public host name that points to `http://localhost:4457`.
3. In Glaring: **Settings → Cloudflare Tunnel**, enter the host name and the tunnel token, switch it on.
4. **Passkey link**: open it within 15 minutes on the other computer and register a passkey.

The phone app reaches your computer through the tunnel too: switch on **Phone access**, and enter the
host name in the app, then the code from **Show code**. A paired phone needs no passkey.

Everything else that comes through the tunnel needs that passkey, with or without Cloudflare Access.
Once it is set up, the cloud button at the top of the sidebar switches it off and on.
Whoever has it can run commands on your computer. Glaring must be running; a server with
`GLARING_PUBLIC_URL` does not need this.

## Phone (Android)

Read your tabs and send new prompts from the phone, in the same network as the computer.

1. In Glaring: **Settings → Phone access**, switch it on. It shows the address (port 4456). Windows asks
   once whether to allow the connection: allow it for private networks.
2. Build the app with `pwsh android/build.ps1` (needs a JDK and the Android SDK), copy
   `android/build/glaring.apk` to the phone and install it.
3. In the app enter the address, then the code from **Show code**.

The phone shows an inbox of the open tabs, sorted by what they need (needs you, done, working,
idle), and the same tabs grouped by folder (Spaces). A tab opens as its terminal, in colour: type
into it with the keyboard button and the key bar (Esc, Ctrl, Alt, Tab, arrows, Enter, Ctrl+C), write
a longer prompt with the compose button and attach up to four images to it (they are saved on the
computer as temporary files and their paths pasted, like images pasted there), swipe the head for the next tab of the folder. It cannot
open or close tabs. Only paired devices get in (**Unpair all**
removes them). The connection is plain http: switch it on only in a network you trust, and never
forward the port to the internet.

On a [remote server](#remote-server) switch it on in the settings there and enter the server's address
(`glaring.example.ch`) in the app. No port is opened: the app uses `https://…/m/`, where the pairing
takes the place of the passkey. A phone not used for 30 days has to be paired again.

## Security

Glaring runs commands on the machine it runs on. Without `GLARING_PUBLIC_URL` it has **no login**:
it listens on `127.0.0.1` only and answers only the host names `localhost`, `127.0.0.1` and `[::1]`
(plus `GLARING_HOSTS`), which blocks pages of other sites, including DNS rebinding. To reach it
over a network use the [remote server](#remote-server) setup, never a plain published port.
Found a problem? See [SECURITY.md](SECURITY.md).

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4455` | Port of the browser server |
| `HOST` | `127.0.0.1` | Address it listens on |
| `GLARING_ID` | `hearth` | Id of the server: names its list of open tabs. Only one server per id runs. The desktop app uses `hearth` too, so it shares the tabs of `npm start`; start a second server with another id (`.\start.ps1 -Id dev`). |
| `GLARING_DATA` | see below | Folder of the database |
| `GLARING_HOSTS` | | Extra host names to answer, comma separated (`.lan` allows all subdomains) |
| `GLARING_SSH` | `ssh` | The ssh program for [machines over SSH](#a-linux-machine-over-ssh) |
| `GLARING_SSH_CONFIG` | | An SSH config file instead of your own |
| `GLARING_PUBLIC_URL` | | Address of a [remote server](#remote-server), e.g. `https://glaring.example.ch`: switches the passkey login on |
| `GLARING_PORT` | random | Desktop app: fixed port of its own server |
| `GLARING_STANDALONE` | | Desktop app: `1` never connects to a running `npm start` server |

The database `glaring.db` lives in `%APPDATA%\glaring` (Windows), `~/Library/Application Support/glaring`
(macOS) or `~/.config/glaring` (Linux).

## Development

```sh
npm test             # server tests (node:test)
npm run web:dev      # the UI with hot reload on http://localhost:5173, using a server on :4467
npm run web:check    # type check of the UI
npm run app          # desktop app from source (needs npm run web:build)
npm run dist         # Windows installer and portable exe in dist/
npm run dist:linux   # AppImage and .deb (run on Linux)
```

Releases are built by GitHub Actions: bump the version and push the tag.

```sh
npm version patch    # or minor / major: updates package.json and tags v<version>
git push --follow-tags
```

The [release workflow](.github/workflows/release.yml) tests, builds Windows and Linux, and
attaches the files to the release that the apps update from.

The server is plain Node (`server.js`, no build step): `pty-sessions.js` keeps the terminals,
`store.js` the database, `electron/main.js` is the desktop shell. The user interface in `web/`
is a SvelteKit app (Svelte 5, TypeScript, Tailwind CSS) built to static files in `web/build`,
which the server serves. Tests of the UI: `npx vitest run --project server` (logic) and
`npx playwright test` (end to end against a real server on port 4469), both in `web/`.

## License

[MIT](LICENSE). Bundled libraries: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
