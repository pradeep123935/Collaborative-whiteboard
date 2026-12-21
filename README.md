# Paperroom collaborative whiteboard

Draw together in a shareable room. Participants sign up with first name, last name, email, and password. Signed-in participants can open a shared room link.

[![Paperroom CI](https://github.com/pradeep123935/Collaborative-whiteboard/actions/workflows/paperroom.yml/badge.svg?branch=master)](https://github.com/pradeep123935/Collaborative-whiteboard/actions/workflows/paperroom.yml)

[How collaboration works](docs/collaboration.md) · [Testing and CI](docs/testing.md)

## Screenshots

### Log in

![Paperroom login screen with email and password fields](docs/screenshots/login.jpg)

### Sign up

![Paperroom signup screen with first name, last name, email, and password fields](docs/screenshots/signup.jpg)

### Shared whiteboard

![Paperroom canvas with a participant avatar, drawing toolbar, and a Draft, Check, Publish flowchart](docs/screenshots/whiteboard.jpg)

## Run locally

Use Node.js 24 or newer. Run these commands from the repository root.

```sh
npm ci --legacy-peer-deps
npm run dev
```

Open http://localhost:3000, choose **New here? Sign up**, and create an account. Copy the room link from **Invite people**. Open it in a private window or another browser and create a second account. Separate browser profiles keep independent login cookies. Hover over a circular avatar to see its name. To test across devices, start with `npm run dev -- --hostname 0.0.0.0` and open the host computer’s LAN address on both devices. Use HTTPS when hosting beyond localhost.

## Edit a board

- Use the shape toolbar to create rectangles, diamonds, ellipses, text, arrows, lines, and freehand strokes. Drag arrows between shapes for connected diagrams.
- Select a shape to change its stroke, fill, line style, or text. Move and resize using its handles. Shift-select to edit multiple objects together.
- Use the editor menu to export a scene or image. The hand tool pans the canvas and zoom controls change the view. Use the editor’s shortcut help for platform-specific keys.
- Image uploads support PNG, JPEG, GIF, and WebP. A single sync request is limited to 12 MB and a saved room to 24 MB.
- Wait for changes to reach the other participant before closing the last tab. Reopen the same room link to continue working.

## Architecture and deployment

| Mode | Transport | Durable data | Presence |
| --- | --- | --- | --- |
| `npm start` or `npm run dev` | HTTP polling | SQLite and room JSON on one host | Process memory |
| `npm run start:cluster` | WebSocket edits and notifications with HTTP fallback | PostgreSQL, shared across instances | Redis |

[Run a two-instance demo](docs/cluster.md) with Docker Compose and Node.js 24. Cluster mode uses a separate data store. Switching modes does not migrate existing accounts or drawings.

### Local mode

Next.js App Router serves the join screen and the room endpoint. React mounts the Excalidraw editor in the browser. Clients send changed elements and new image files to `POST /api/rooms/[room]` about every 650 ms. The server merges each element by version, resolving equal versions by nonce. Deletion markers travel with the scene. Changes to different objects survive concurrent edits. For competing changes to the same object, a single version wins.

The server returns a snapshot when the revision changes and a participant list on each sync. Disconnected names expire after 15 seconds. Edits temporarily held in an open tab retry on reconnect. Every room read and write verifies an HS256 JWT in an HTTP-only, SameSite cookie and checks its server-side session. Sessions expire after 24 hours. Logging out revokes that session. Passwords use salted scrypt hashes. The signing key, accounts, and sessions are stored in accounts.sqlite under the private data directory. Use HTTPS and set BOARD_SECURE_COOKIE=true behind a TLS proxy. Treat backups as sensitive. Signed-in users with the invite link can edit.

```sh
npm run build
npm start
```

Run one Node server process with a writable persistent disk. Rooms are saved by atomic rename under `.boards/`; set `BOARD_DATA_DIR` to select another directory. Back up that directory to retain rooms. For multiple instances use cluster mode with a common PostgreSQL database and Redis service. A static-only host such as GitHub Pages cannot run the room API.

## Automated checks

With Node.js 24 and Google Chrome installed, run the following after installing dependencies.

```sh
npm run lint
npm run build
npm test
```

GitHub Actions also runs a two-instance cluster test against PostgreSQL and Redis. It runs the checks on pushes and pull requests. The tests start a private production server, verify room behavior and restart persistence, then open two independent Chrome sessions. See the [test guide](docs/testing.md) for coverage and troubleshooting.

## Two-person acceptance check

1. Join the same room using separate browser profiles and two accounts. Try matching initials to verify their avatar colors differ.
2. Draw a rectangle in one window and an ellipse in the other. Both should appear in each window.
3. Add a connector, move a shape, edit text, and delete an object. Verify each change in the other window.
4. Reload a window, sign in if prompted, and verify the saved drawing. Open the homepage separately to create an independent room.
