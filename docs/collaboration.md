# How Paperroom synchronizes a room

The [join screen](../components/JoinRoom.tsx) keeps a valid invite in the URL during sign-up. Joining without a room creates a random 32-character lowercase hexadecimal ID. The room link grants edit access to any signed-in user who knows it. Share it only with intended collaborators.

## Local mode round trip

For WebSockets and horizontal scaling, see [cluster mode](cluster.md). Both modes call the [same merge function](../lib/rooms.mts).

```mermaid
sequenceDiagram
    participant A as Alex
    participant S as Room API
    participant D as Room file
    participant B as Amy
    A->>S: Send changed rectangle
    S->>D: Merge, increment revision and rename
    S-->>A: Scene and participants
    B->>S: Poll with older revision
    S-->>B: Updated scene and participants
    B->>S: Poll with current revision
    S-->>B: Null scene and participants
```

[CanvasBoard](../components/CanvasBoard.tsx) sends a POST to `/api/rooms/{room}` and schedules its next poll about 650 ms after the request finishes. This prevents overlapping saves from the same tab. A new connection starts at revision -1. The request includes a client ID, last known revision, changed elements including deletions, and new files. The [room handler](../app/api/rooms/%5Broom%5D/route.ts) derives participant names from the signed-in account.

| Situation | Server behavior |
| --- | --- |
| Different element IDs | Keep both edits |
| Same ID, different versions | Keep the larger version |
| Same ID and version | Keep the smaller versionNonce |
| Deleted element | Keep the deletion marker so older versions cannot resurrect it |
| Repeated file ID | Keep the first stored file |
| Multiple changes in one accepted batch | Increment the room revision once |
| Empty poll at current revision | Return a null scene and refresh presence |
| Replayed stale change | Return the authoritative snapshot without advancing the revision |

A same-object conflict selects one entire element. It does not combine independent property edits on that element. The client reconciles snapshots with edits made while a request was in flight. Unsaved edits live in that tab. Keep it open during a temporary outage.

## Local storage and recovery

Use one Node process per data directory. The synchronous merge and rename protect the read-modify-write sequence only inside that process. Each accepted change rewrites the entire room file. Polling also reads the file, so large rooms and many participants increase disk work.

- `BOARD_DATA_DIR` defaults to `.boards` under the project root. Keep it private and on persistent storage.
- Room JSON files contain drawings and embedded images. SQLite holds accounts, sessions and signing material. Stop the server before copying the complete directory for a consistent offline backup. Restore into a private directory and start one server pointing to it.
- Presence lives in memory. A subsequent sync clears participants last seen more than 15 seconds ago. Multiple tabs for the same account share one presence entry.
- Behind a TLS proxy set `BOARD_SECURE_COOKIE=true` and preserve the external Host header and scheme. Verify sign-up and a room update from the actual public URL.
- For multiple replicas, use cluster mode. Never share the local data directory between processes.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| Session expired | Sign back in and reopen the same invite. Unsynced edits may be lost on reload. |
| Offline and retrying | Keep the tab open, restore connectivity and wait for Connected |
| Update or room too large | Reduce uploaded images. Request and stored JSON limits are 12,000,000 and 24,000,000 bytes, including base64 overhead. |
| Room missing after redeploy | Check the data directory mount and permissions |
| Participants see different boards | Compare room IDs and make sure both browsers reach the same local process or the same cluster |
