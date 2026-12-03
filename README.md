# Paperroom collaborative whiteboard

Draw together in a shareable room. Each participant enters a display name. Anyone who has the room link can view and edit its contents.

## Run locally

Use Node.js 22 or newer. Run these commands from the repository root.

```sh
npm ci --legacy-peer-deps
npm run dev
```

Open http://localhost:3000, enter your name, and choose **Join whiteboard**. Open **Invite people**, copy the link, and paste it into a second browser window. Join under another name. Both names appear in the header. To test across devices, start with `npm run dev -- --hostname 0.0.0.0` and open the host computer’s LAN address on both devices. Use HTTPS when hosting beyond localhost.

## Edit a board

- Use the shape toolbar to create rectangles, diamonds, ellipses, text, arrows, lines, and freehand strokes. Drag arrows between shapes for connected diagrams.
- Select a shape to change its stroke, fill, line style, or text. Move and resize using its handles. Shift-select to edit multiple objects together.
- Use the editor menu to export a scene or image. The hand tool pans the canvas and zoom controls change the view. Use the editor’s shortcut help for platform-specific keys.
- Image uploads support PNG, JPEG, GIF, and WebP. A single sync request is limited to 12 MB and a saved room to 24 MB.
- Wait for changes to reach the other participant before closing the last tab. Reopen the same room link to continue working.

## Architecture and deployment

Next.js App Router serves the join screen and the room endpoint. React mounts the Excalidraw editor in the browser. Clients send changed elements and new image files to `POST /api/rooms/[room]` about every 650 ms. The server merges each element by version, resolving equal versions by nonce. Deletion markers travel with the scene. Changes to different objects survive concurrent edits. For competing changes to the same object, a single version wins.

The server returns a snapshot when the revision changes and a participant list on each sync. Disconnected names expire after 15 seconds. Edits temporarily held in an open tab retry on reconnect. Display names are labels, and possession of the room URL grants edit access.

```sh
npm run build
npm start
```

Run one Node server process with a writable persistent disk. Rooms are saved by atomic rename under `.boards/`; set `BOARD_DATA_DIR` to select another directory. Back up that directory to retain rooms. Multi-instance deployments need shared transactional storage and shared presence. A static-only host such as GitHub Pages cannot run the room API.

## Two-person acceptance check

1. Join the same room in two windows with different names.
2. Draw a rectangle in one window and an ellipse in the other. Both should appear in each window.
3. Add a connector, move a shape, edit text, and delete an object. Verify each change in the other window.
4. Reload a window, re-enter a name, and verify the saved drawing. Open the homepage separately to create an independent room.


With the app running, execute `node --test tests/rooms.test.mjs` to check concurrent edits, stale updates, presence, and room isolation. Set `BOARD_TEST_URL` to test a different port.
