# Security

Glaring runs commands on the machine it runs on. It is meant for one user.

**On your own computer** (the default) it has no login: it listens on 127.0.0.1 and answers only
loopback host names (and the names in `GLARING_HOSTS`). Do not make this mode reachable from a
network.

**As a remote server** (`GLARING_PUBLIC_URL`, see the README) it is made to be reachable over
HTTPS:

- Every request and every terminal connection needs a login, whatever address it comes from. The one
  exception is *Phone access* (off by default), under `/m/`: a phone paired with a code shown to a
  logged-in user (6 digits, 5 minutes, 5 tries) can read the tabs and type into them with its token.
  Removing a passkey or a login also unpairs all phones.
- The login is a passkey with user verification; there are no passwords. Logins end after 30
  days without use, and when removed in the settings. Only hashes of tokens are stored.
- A first passkey can only be registered through a link made on the server (`glaring setup-link`,
  valid once, 15 minutes).

Limits to know:

- A login gives full control of the server's `glaring` user (`hearth` on servers set up before 2.0).
- The terminals, and so the AI agents, run as the same user as Glaring itself. A program there can
  change Glaring's database and code, for example to add a passkey. Treat the whole server as the
  boundary: keep nothing on it that the agents must not reach.
- TLS is the reverse proxy's job (the install script sets up Caddy).

## Reporting a problem

Please do not open a public issue for a security problem. Use
[GitHub's private vulnerability reporting](https://github.com/rapdue/glaring/security/advisories/new)
instead. You will get an answer within a few days.
