<p align="center">
  <img src=".github/readme/banner.svg" width="100%" alt="uptime: a dark dashboard with five sample monitors (API, Mail, NAS, Postgres, Website), each with its uptime and a bar of its last 24 checks in green, amber and red">
</p>

<p align="center">
  A small uptime monitor in the spirit of Uptime Kuma, cut down to the parts I actually need:
  HTTP(S), TCP and ping checks, Kuma's retry rules, one password, and a push through alerta
  when a monitor goes down and when it is back.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#how-a-check-works">Checks</a> ·
  <a href="#alerts">Alerts</a> ·
  <a href="#security">Security</a> ·
  <a href="#database">Database</a> ·
  <a href="#running-it-on-a-server">Server</a> ·
  <a href="#development">Development</a>
</p>

## What's in it

- Checks for HTTP(S) URLs, TCP ports and ping.
- The retry rules of Uptime Kuma, so a single dropped packet doesn't wake you up at night.
- One push when a monitor goes down, one when it's back. Nothing in between.
- One password to log in. Three wrong tries and that IP is locked out for 48 hours.
- Dark mode only.
- A plain Node process under pm2 with its data in Postgres. No container.

What's left out on purpose: user accounts, other notification channels than alerta, and any monitor
type beyond these three.

## Quick start

You need Node 24, yarn (classic) and an empty Postgres database.

```bash
createdb uptime
nvm use
yarn install
cp .env.example .env
yarn -s hash-password
```

`hash-password` asks for the password twice (12 characters at least) and prints an
`AUTH_PASSWORD_HASH=...` line. Paste that into `.env` and fill in the rest, see
[Configuration](#configuration).

Then start the backend, from the IDE or with `yarn start`, and the UI in a second terminal:

```bash
yarn dev
```

Vite serves the UI on `http://localhost:5173` and passes `/api` on to the backend. For production
there is no Vite: the backend serves the built UI itself, see
[Running it on a server](#running-it-on-a-server).

## Configuration

Everything lives in `.env`. `.env.example` has every key with a comment.

| Key                  | What it is                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `NODE_ENV`           | `development` locally. With `production` the backend serves the built UI from `dist/`.      |
| `HOST`, `PORT`       | Where the server listens. Default `127.0.0.1:3040`.                                         |
| `LOG_LEVEL`          | `info` shows monitors going down and up, alerta pushes, logins, bans. `debug` every check.  |
| `TRUST_PROXY`        | `false` without a reverse proxy. Behind one: `loopback` or its IP/CIDR. See the note below. |
| `DATABASE_URL`       | Postgres, e.g. `postgres://user:password@127.0.0.1:5432/uptime`. No password: `~/.pgpass`.  |
| `AUTH_PASSWORD_HASH` | Output of `yarn hash-password`. The server refuses to start without a valid hash.           |
| `SESSION_TTL_HOURS`  | How long a login lasts. 1 to 720 hours.                                                     |
| `ALERTA_URL`         | Base URL of alerta, e.g. `https://alerta.example.com`. Empty: no alerts at all.             |
| `ALERTA_API_KEY`     | Your alerta API key (sent as `Authorization: Bearer`).                                      |
| `ALERTA_ENDPOINTS`   | Comma-separated names of your alerta endpoints, e.g. `homeassistant_zu_hause`.              |
| `ALERTA_TOPIC`       | alerta topic (inbox entry), default `uptime`.                                               |

> [!WARNING]
> `TRUST_PROXY` decides which IP a failed login bans. Without a proxy leave it at `false`. Behind a
> proxy on the same host set `HOST=127.0.0.1` and `TRUST_PROXY=loopback`, otherwise every visitor
> looks like 127.0.0.1 and one attacker bans everybody. Never set `true` on a port the internet
> reaches directly: anyone could then pick their IP with `X-Forwarded-For`.

## How a check works

Every active monitor runs in its own loop, with the same rules as Uptime Kuma. Here is one outage
of a monitor that is checked every 60 seconds and gets 2 retries:

<p align="center">
  <img src=".github/readme/check-flow.svg" width="100%" alt="Timeline of one outage: three passed checks 60 s apart, two failed checks 20 s apart that stay pending (retry 1/2 and 2/2), a third failure that makes the monitor down and sends the push 'API is down', three more down checks 60 s apart, then a passed check that sends 'API is up again, down for about 4 min.'">
</p>

- A passed check makes the monitor `up`, resets the retry counter and waits the check interval.
- A failed check with retries left makes it `pending` and waits only the retry interval.
- A failed check with no retries left makes it `down`. From there it's the check interval again.

What counts as passed depends on the type:

| Type     | Passes when                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP(S)  | A `GET` (redirects followed) returns a status code from the accepted list. Default `200-299`, ranges and lists like `200-299, 301` work. Response time is the time to the headers. |
| TCP port | A connection opens. It is closed again right away.                                                                                                                        |
| Ping     | One ICMP echo request through the system's `ping` command gets an answer.                                                                                                 |

## Alerts

Only through alerta (`POST /api/notify`), and only when something changes that matters:

- A monitor goes `down`: one push. Nothing more while it stays down.
- It comes back `up`: one push ("up again", with how long it was down). After that the next outage
  gets reported again.
- `pending` sends nothing. Neither does a pending that recovers, or a monitor that is up from its
  first check.

If alerta can't be reached or rejects the push, the next check tries again, so no alert gets lost.
That state is in Postgres and survives restarts. Both pushes of a monitor share a tag, so on the
phone "up again" replaces "down".

## Security

- There is one password and no username. `.env` only holds its scrypt hash (`yarn hash-password`).
- Three wrong passwords ban the IP for 48 hours. Bans are kept in the table `login_failures`, so a
  restart lifts nothing. IPv6 clients are banned by their /64.
- A banned IP gets nothing from the API, not even with a valid session cookie. `yarn unban <ip>`
  (or `yarn unban --all`) lifts the ban.
- Each wrong guess also waits a second. Every attempt is counted in one statement before the
  password is checked, so parallel requests can't squeeze in a fourth guess.
- The session cookie is a random token and the database only has its SHA-256. `HttpOnly`,
  `SameSite=Strict`, and `Secure` as soon as the request came in over https.
- JSON bodies only, unknown fields get rejected. Requests that change something are refused when
  the browser says they come from another site. CSP and the usual security headers on every
  response.

## Database

Postgres, reached through `DATABASE_URL`. The app creates its four tables itself on every start
when they are missing (`lib/db.js`). There are no migrations to run.

| Table            | What is in it                                                               |
| ---------------- | --------------------------------------------------------------------------- |
| `monitors`       | The monitors, with Kuma's retry counter and whether alerta knows them down. |
| `heartbeats`     | One row per check. Kept for 30 days, older ones are deleted once an hour.   |
| `sessions`       | SHA-256 of each session token and when it expires.                          |
| `login_failures` | Failed sign-ins and bans per IP (IPv6: per /64).                            |

> [!CAUTION]
> Every running instance checks all active monitors in its database. Two instances on the same
> database (say a dev server on your laptop and production) check everything twice and send every
> alert twice. Give development a database of its own:
>
> ```bash
> createdb uptime_dev
> ```

After a reboot pm2 can start the app before Postgres takes connections. The app then waits up to
two minutes for the database instead of crashing, so pm2 doesn't give up after ten quick restarts.
A wrong password or database name stops it right away.

Back it up like any other Postgres database, e.g. `pg_dump -Fc uptime > uptime.dump`.

## Running it on a server

With pm2:

```bash
yarn install --frozen-lockfile --production=false
yarn build
NODE_ENV=production pm2 start lib/server.js --name uptime --time
```

> [!NOTE]
> Don't drop `--production=false`. With `NODE_ENV=production` in the environment of the install,
> yarn skips the devDependencies and `yarn build` fails with `vite: not found`.

`--time` puts the timestamp in front of every log line; the app leaves it out in production. Logs
are one line each, with the level as an uppercase label:

```text
ERROR: Monitor 'API' is down: connect ECONNREFUSED
```

pm2-hawkeye reads the severity from that label, and you can change the log level at runtime from
pm2-hawkeye. `GET /health` answers `{"status":"ok"}` without a login, handy for a reverse proxy or
another monitor.

Ping needs the `ping` command on the host (iputils or busybox on Linux). Unprivileged ICMP is
allowed on most distributions; if not, look at `sysctl net.ipv4.ping_group_range`.

## Development

```bash
yarn run check     # lint + all tests
yarn test:server   # Vitest, lib/**/*.test.js
yarn test:client   # Vitest + jsdom, src/**/*.test.jsx
yarn lint:fix      # Biome
```

The server tests need no database server: `lib/test-db.js` gives every test a fresh copy of an
in-process Postgres (PGlite) with the schema in place. GitHub Actions runs lint, both test suites
and the build on every push to `master`.

Where things are:

| Path                              | What                                      |
| --------------------------------- | ----------------------------------------- |
| `lib/`                            | Backend: Fastify, `pg`, pino              |
| `src/`                            | UI: React, Vite, Tailwind                 |
| `lib/db.js`                       | Schema and connection pool                |
| `lib/monitors/status.js`          | Kuma's retry rules and when to alert      |
| `lib/monitors/runner.js`          | The check loop                            |
| `lib/monitors/checks.js`          | The HTTP(S), TCP and ping checks          |
| `lib/alerting/alerta.js`          | The alerta client                         |
| `lib/routes/auth.js`, `lib/auth/` | Login, sessions and the ban               |
