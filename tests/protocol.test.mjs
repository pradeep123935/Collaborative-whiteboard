import assert from "node:assert/strict";
import test from "node:test";
import { account, id, shape, sync } from "./support.mjs";

const origin = process.env.BOARD_TEST_URL || "http://localhost:3000";

test("equal versions converge in either order and repeated writes do not advance the revision", async () => {
  const cookie = await account(origin);
  const winner = { ...shape, versionNonce: 3, x: 27 };
  for (const pair of [[winner, shape], [shape, winner]]) {
    const room = id();
    for (const element of pair) await sync(origin, cookie, room, { elements: [element] });
    const snapshot = await sync(origin, cookie, room);
    assert.deepEqual(snapshot.scene.elements, [winner]);
    const retry = await sync(origin, cookie, room, { elements: [winner], revision: snapshot.revision });
    assert.equal(retry.revision, snapshot.revision);
    assert.deepEqual(retry.scene, snapshot.scene);
    const poll = await sync(origin, cookie, room, { revision: snapshot.revision });
    assert.equal(poll.scene, null);
    assert.equal(poll.members.length, 1);
    const updated = { ...shape, version: 2, versionNonce: 100 };
    const next = await sync(origin, cookie, room, { elements: [updated] });
    assert.equal(next.revision, snapshot.revision + 1);
    assert.deepEqual(next.scene.elements, [updated]);
  }
});

test("batch validation is atomic and files with the same ID are stored once", async () => {
  const cookie = await account(origin);
  const room = id();
  const file = { id: "pixel", mimeType: "image/gif", dataURL: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" };
  await sync(origin, cookie, room, { elements: [shape], files: [{ ...file, dataURL: "data:text/plain;base64,QQ==" }] }, 400);
  await sync(origin, cookie, room, { elements: [shape, { ...shape, version: -1 }] }, 400);
  assert.equal((await sync(origin, cookie, room)).revision, 0);
  const written = await sync(origin, cookie, room, { elements: [shape], files: [file] });
  assert.equal(written.revision, 1);
  const replay = await sync(origin, cookie, room, { files: [{ ...file, dataURL: "data:image/gif;base64,QQ==" }] });
  assert.equal(replay.revision, 1);
  assert.deepEqual(replay.scene.files.pixel, file);
});

test("room links and account identity come from the server contract", async () => {
  const cookie = await account(origin, "Avery");
  await sync(origin, cookie, "invalid", {}, 400);
  const room = id();
  await sync(origin, cookie, room, { client: "tabA", name: "Alias" });
  const data = await sync(origin, cookie, room, { client: "tabB" });
  assert.deepEqual(data.members.map(member => member.name), ["Avery Lee"]);
  const response = await fetch(origin + "/api/auth", { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  const { user } = await response.json();
  assert.deepEqual(Object.keys(user).sort(), ["firstName", "id", "lastName"]);
});

test("browser origin must match the requested scheme, host and port", async () => {
  const cookie = await account(origin);
  const room = id();
  const base = new URL(origin);
  const otherScheme = base.protocol === "http:" ? "https:" : "http:";
  for (const source of ["https://other.example", base.protocol + "//" + base.hostname + (base.port === "9001" ? ":9002" : ":9001"), otherScheme + "//" + base.host, "null"]) {
    for (const path of ["/api/auth", "/api/rooms/" + room]) {
      const response = await fetch(origin + path, {
        method: "POST",
        headers: { Origin: source, Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify(path === "/api/auth" ? { action: "logout" } :
          { client: "tab", revision: -1, elements: [shape], files: [] }),
      });
      assert.equal(response.status, 403);
    }
  }
  assert.equal((await sync(origin, cookie, room)).revision, 0);
});
