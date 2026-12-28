# Operecs sync server

Stores Operecs sync data for your devices. Everything is encrypted on the devices before it is
sent (AES-256-GCM, with a key derived from the sync code that never leaves them), so this server
holds only unreadable records. It has no dependencies: one file, Node 22.5 or later.

## Run it on a VPS

1. Install Node 22 or later, and put this folder on the server, e.g. `/opt/operecs-sync`.
2. Create a user for it and the data folder:
   ```sh
   sudo useradd --system --home /opt/operecs-sync operecs-sync
   sudo mkdir -p /var/lib/operecs-sync && sudo chown operecs-sync /var/lib/operecs-sync
   ```
3. Install the service (`operecs-sync.service` here) and start it:
   ```sh
   sudo cp operecs-sync.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now operecs-sync
   curl http://127.0.0.1:8787/v1/health   # {"ok":true}
   ```
4. Put HTTPS in front of it. With [Caddy](https://caddyserver.com) and a domain pointing at the
   VPS (e.g. `sync.example.com`), the `Caddyfile` here is all it takes; Caddy gets the
   certificate by itself.
5. In Operecs: Settings → Sync → sync server `https://sync.example.com`.

The service listens on 127.0.0.1 only; Caddy is the only way in.

## Settings (environment)

| Variable | Default | |
| --- | --- | --- |
| `PORT` | 8787 | |
| `HOST` | 127.0.0.1 | |
| `DATA` | `./data` | Folder for `sync.sqlite` |
| `MAX_CHAINS` | 1000 | How many sync chains (people) the server accepts |

Limits per chain: 500,000 records, 512 MB, 240 requests a minute. A chain deleted from a device
stays deleted (its other devices are told to stop).

## Backups

Copy `sync.sqlite` (with the service stopped, or `sqlite3 sync.sqlite ".backup backup.sqlite"`).
A backup is as unreadable as the live data.

## Run it with Docker / Coolify (what browser.operecs.com uses)

`docker-compose.yml` and `Dockerfile` here: in Coolify, a Docker Compose application from this
repository with base directory `/sync-server`, and the `sync` service's domain set to
`https://browser.operecs.com:8787` (Coolify routes the domain to port 8787 and adds HTTPS).

The image also serves the Operecs website (the repository's `website/` folder) on every path outside
`/v1/`, so it is built from the repository root: compose uses `context: ..`, and
`Dockerfile.dockerignore` keeps everything but `server.js` and `website/` out of the build. Run
without `WEBSITE` set, the server only answers `/v1/`.

## Shared spaces

A shared space is a chain like any other: its key is in the link, so the server can't read it either.
Two addresses make it live, for whoever holds the chain's token:

| | |
| --- | --- |
| `GET /v1/chains/:chain/events?me=ID` | `text/event-stream`: `new` (records just stored, with `from` and `seq`), `msg` (a message from another device), `here` (who is listening), `gone` (the chain was deleted) |
| `POST /v1/chains/:chain/send?me=ID` | `{ "blob": … }` to everyone else listening; encrypted, up to 16 KB, never stored |

`ID` is a random name (16–64 hex digits) a device takes for itself. Per chain: 40 listeners, 3,000 messages a
minute. A browser that can't reach these asks for new records every 10 seconds instead.

## Phone remote

`/v1/remote/…` passes encrypted messages between a computer and a phone that share a room, live and
from memory; nothing is stored. The proxy in front must not buffer `text/event-stream` (shared spaces need that too).
