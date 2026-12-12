# uptime

A small uptime monitor in the spirit of Uptime Kuma, cut down to what matters: HTTP(S), TCP port
and ping checks, Kuma's retry rules, one password, and alerts through
alerta (the push relay) when a monitor goes down and when it is back. Dark mode only. Runs as a plain
Node process (pm2), no container.

## How a check works

Every active monitor runs in its own loop, with the same rules as Uptime Kuma:

| Check result | Retries left | Status    | Next check after |
| ------------ | ------------ | --------- | ---------------- |
| passed       | (reset to 0) | `up`      | check interval   |
| failed       | yes          | `pending` | retry interval   |
| failed       | no           | `down`    | check interval   |

- **HTTP(S)**: `GET`, redirects followed, the status code must be in the accepted list
  (default `200-299`, ranges and lists like `200-299, 301` work). Response time is the time to the
  response headers.
- **TCP port**: a connection is opened and closed again.
- **Ping**: one ICMP echo request through the system's `ping` command.

## Alerts

Only through alerta (`POST /api/notify`), and only on a change that matters:

- A monitor goes `down`: one push. Nothing more while it stays down.
- It comes back `up`: one push ("up again", with the downtime). From then on the next outage is
  reported again.
- `pending` and a pending that recovers send nothing, neither does a monitor that is up from its
  first check.

If alerta cannot be reached or rejects the push, the next check tries again, so an alert is not
lost. The state survives restarts (it is in Postgres). Both pushes of a monitor share a tag, so on
the phone "up again" replaces "down".

## Security

- **One password, no username.** Stored in `.env` only as a scrypt hash (`yarn hash-password`).
- **Three wrong passwords ban the IP for 48 hours**, kept in the table `login_failures`,
  so a restart lifts nothing. IPv6 clients are banned by their /64. A banned IP gets nothing from
  the API, a valid session cookie included. `yarn unban <ip>` (or `yarn unban --all`) lifts it.
- Each wrong guess also waits a second. Every attempt is counted in one statement before the
  password is checked, so parallel requests cannot get more than three guesses in.
- Session cookie: random token, only its SHA-256 in the database, `HttpOnly`,
  `SameSite=Strict`, `Secure` as soon as the request came in over https.
- JSON bodies only, unknown fields rejected, requests that change something are refused when the
  browser says they come from another site. CSP and the usual security headers on every response.

## Setup

Needs Node 24, yarn (classic) and an empty Postgres database (see [Database](#database)).

```bash
createdb uptime
nvm use
yarn install
cp .env.example .env
yarn -s hash-password
```

Paste the `AUTH_PASSWORD_HASH=...` line into `.env`, then fill in the rest:

| Key                  | What it is                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `HOST`, `PORT`       | Where the server listens. Default `127.0.0.1:3040`.                                        |
| `LOG_LEVEL`          | `info` shows monitors going down and up, alerta pushes, logins, bans. `debug` every check. |
| `TRUST_PROXY`        | `false` without a reverse proxy. Behind one: `loopback` or its IP/CIDR. See below.         |
| `DATABASE_URL`       | Postgres, e.g. `postgres://user:password@127.0.0.1:5432/uptime`. No password: `~/.pgpass`. |
| `AUTH_PASSWORD_HASH` | Output of `yarn hash-password`. The server refuses to start without a valid hash.          |
| `SESSION_TTL_HOURS`  | How long a login lasts.                                                                    |
| `ALERTA_URL`         | Base URL of alerta, e.g. `https://alerta.example.com`. Empty: no alerts at all.            |
| `ALERTA_API_KEY`     | Your alerta API key (sent as `Authorization: Bearer`).                                     |
| `ALERTA_ENDPOINTS`   | Comma-separated names of your alerta endpoints, e.g. `homeassistant_zu_hause`.             |
| `ALERTA_TOPIC`       | alerta topic (inbox entry), default `uptime`.                                              |

`TRUST_PROXY` matters for the ban: the IP of a failed login is what gets banned. Without a proxy
leave it `false`. Behind a proxy on the same host set `HOST=127.0.0.1` and `TRUST_PROXY=loopback`,
otherwise every visitor looks like 127.0.0.1 and one attacker bans everybody. Never set `true` on a
port the internet reaches directly, anyone could then choose their IP with `X-Forwarded-For`.

## Database

Postgres, reached through `DATABASE_URL`. The app creates its four tables itself on every start
when they are missing (`lib/db.js`), there are no migrations to run.

| Table            | What is in it                                                               |
| ---------------- | --------------------------------------------------------------------------- |
| `monitors`       | The monitors, with Kuma's retry counter and whether alerta knows them down. |
| `heartbeats`     | One row per check. Kept for 30 days, older ones are deleted once an hour.   |
| `sessions`       | SHA-256 of each session token and when it expires.                          |
| `login_failures` | Failed sign-ins and bans per IP (IPv6: per /64).                            |

Every running instance checks all active monitors in its database. Two instances on the same
database, say a dev server on your laptop and production, check everything twice and send every
alert twice. Give development a database of its own:

```bash
createdb uptime_dev
```

After a reboot pm2 can start the app before Postgres takes connections. The app then waits up to
two minutes for the database instead of crashing, so pm2 does not give up after ten quick
restarts. A wrong password or database name stops it right away.

Back up the database like any other, e.g. `pg_dump -Fc uptime > uptime.dump`.

## Running

The backend is started from the IDE (or `yarn start`) and uses the database in `.env`, the
frontend dev server with:

```bash
yarn dev
```

Vite serves the UI on `http://localhost:5173` and proxies `/api` to the backend. In production the
backend serves the built UI itself.

### On the server (pm2)

```bash
yarn install --frozen-lockfile --production=false
yarn build
NODE_ENV=production pm2 start lib/server.js --name uptime --time
```

`--production=false` matters: with `NODE_ENV=production` in the environment of the install, yarn
skips devDependencies and `yarn build` fails with `vite: not found`. `--time` puts the timestamp
in front of every log line; the app itself leaves it out in production.

Logs are one line each, with the level as an uppercase label (`WARN: Monitor 'API' is down:
connect ECONNREFUSED`), which is what pm2-hawkeye reads the severity from. The log level can be
changed at runtime from pm2-hawkeye.

Ping needs the `ping` command on the host (iputils or busybox on Linux). Unprivileged ICMP is
allowed on most distributions; if not, check `sysctl net.ipv4.ping_group_range`.

## Development

```bash
yarn run check     # lint + all tests
yarn test:server   # Vitest, lib/**/*.test.js
yarn test:client   # Vitest + jsdom, src/**/*.test.jsx
yarn lint:fix      # Biome
```

Code layout: `lib/` is the backend (Fastify, `pg`, pino), `src/` the UI (React, Vite,
Tailwind). The schema and connection pool are in `lib/db.js`, the retry rules in
`lib/monitors/status.js`, the loop in `lib/monitors/runner.js`, the checks in
`lib/monitors/checks.js`, the alerta client in `lib/alerting/alerta.js`, login and ban in
`lib/routes/auth.js` and `lib/auth/`.

The server tests need no database server: `lib/test-db.js` gives every test a fresh copy of an
in-process Postgres (PGlite) with the schema in place.
