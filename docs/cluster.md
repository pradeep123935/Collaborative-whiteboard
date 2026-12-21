# Paperroom with multiple app servers

Use this mode to serve a room from multiple Node processes. Both serve the same Next.js application and accept WebSocket upgrades on the same port as HTTP. No sticky sessions are needed. A connection stays on one process until it closes.

```mermaid
flowchart TD
    A[Browser A] -->|HTTPS and WSS| LB[Reverse proxy]
    B[Browser B] -->|HTTPS and WSS| LB
    LB --> N1[Paperroom 1]
    LB --> N2[Paperroom 2]
    N1 --> PG[(PostgreSQL)]
    N2 --> PG
    N1 <--> R[(Redis)]
    N2 <--> R
```

## Two-instance demo

Use Docker Compose v2, Node.js 24 and npm. Start in the repository root. The demo uses loopback ports 55433 for PostgreSQL and 56379 for Redis. The Compose password is for local development only.

```powershell
npm ci --legacy-peer-deps
npm run build
docker compose up -d --wait
```

Run the following in **each** of two PowerShell windows. Use port 3000 in the first and 3001 in the second.

```powershell
$env:BOARD_DATABASE_URL = "postgres://paperroom:paperroom_dev@127.0.0.1:55433/paperroom"
$env:BOARD_REDIS_URL = "redis://127.0.0.1:56379"
$env:PORT = "3000"
npm run start:cluster
```

Open [the first instance](http://127.0.0.1:3000) and sign up. Copy the invite into a separate browser profile and change only its port to 3001. Sign up with a different account. Verify **Connected · Live** in both windows. Draw a rectangle, stop the first server, draw on the second and restart the first. Check that the new shape arrives. This demo has no proxy, so reconnecting to a stopped port requires restarting that server or opening the other port.

Stop the servers with Ctrl+C and run `docker compose down` to keep the PostgreSQL volume. Local mode still uses the original files. This release does not import them into PostgreSQL. Avoid switching modes on the same hostname during an active session because the cookie name is shared.

## From edit to acknowledgement

1. The browser sends an initial HTTP sync. A cluster response enables a same-origin WebSocket at `/live/{room}`. The server checks the origin and validates the session at upgrade and on every sync.
2. The editor batches local changes for about 60 ms and keeps one sync in flight. Both transports share validation, deletion markers, version ordering and size limits.
3. PostgreSQL creates a missing row and locks the room with `SELECT FOR UPDATE` inside the write transaction. Independent rooms can be written concurrently. Replaying a committed batch is safe. A read at the current revision can skip loading the snapshot.
4. Redis maintains one presence entry per account and prunes entries after about 15 seconds. Each app subscribes to room changes. A notification carries only the room ID. The receiving client fetches the latest state over its authenticated socket. No board contents or session tokens are broadcast.
5. A five-second sync refreshes presence and repairs missed notifications. A disconnected socket falls back to HTTP and retries the upgrade. An expired session stops sync. Unsaved edits exist only in the open tab.

## Deployment boundaries

- Use the same two database URLs on every replica. The cluster entry point initializes its tables under a PostgreSQL advisory lock. Its database role needs schema creation privileges. The signing key, accounts, sessions and entire room snapshots are sensitive. Back up PostgreSQL and restrict database access.
- Set `BOARD_HOST` to the required private bind address. The default is loopback. Serve one public hostname through a trusted TLS proxy, preserve Host and scheme, forward WebSocket upgrade headers and set `BOARD_SECURE_COOKIE=true`. Keep Redis and PostgreSQL private. Use a dedicated Redis deployment per environment.
- Redis carries presence, rate limits and advisory notifications. A Redis restart loses that transient state. Once connected, existing sessions can keep saving during a Redis outage. The UI indicates unavailable presence. New sign-ins require Redis for rate limiting. A room write can commit before notification delivery. Heartbeats and revision comparisons repair missed updates. Never fall back to local files during an outage.
- Each replica stores its open sockets in memory. Large rooms still serialize writes and replace a full JSON snapshot. Adding replicas does not remove this per-room limit. The tests cover correctness, not a throughput or availability guarantee.
