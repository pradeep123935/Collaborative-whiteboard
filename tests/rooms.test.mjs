import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

test("room edits merge by element and stale updates cannot revive a deletion", async () => {
  const origin = process.env.BOARD_TEST_URL || "http://localhost:3000";
  const room = randomBytes(16).toString("hex");
  async function sync(client, elements = [], roomId = room) {
    const response = await fetch(new URL("/api/rooms/" + roomId, origin), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client, name: client, revision: -1, elements, files: [] }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const shape = { id: "first", type: "rectangle", version: 1, versionNonce: 11 };
  const other = { ...shape, id: "second", type: "ellipse" };
  await Promise.all([sync("Alex", [shape]), sync("Blair", [other])]);
  const merged = await sync("Alex");
  assert.deepEqual(merged.scene.elements.map(e => e.id).sort(), ["first", "second"]);
  assert.deepEqual(merged.members.sort(), ["Alex", "Blair"]);
  await sync("Blair", [{ ...shape, version: 2, isDeleted: true }]);
  const retry = await sync("Alex", [shape]);
  assert.equal(retry.scene.elements.find(e => e.id === "first").isDeleted, true);
  assert.equal((await sync("Alex", [], randomBytes(16).toString("hex"))).scene.elements.length, 0);
});
