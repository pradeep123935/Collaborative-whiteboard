import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

test("room edits merge by element and stale updates cannot revive a deletion", async () => {
  const origin = process.env.BOARD_TEST_URL || "http://localhost:3000";
  const room = randomBytes(16).toString("hex");
  const passwords = new Map();
  const sessions = new Map();
  for(const client of ["Alex","Blair"]){
    const email=room+"-"+client+"@example.test";
    const password=randomBytes(20).toString("hex");
    passwords.set(client,{email,password});
    const res=await fetch(new URL("/api/auth",origin),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"signup",firstName:client==="Alex"?"Alex":"Amy",lastName:"Lee",email,password})});
    assert.equal(res.status,201);
    sessions.set(client,res.headers.get("set-cookie").split(";")[0]);
  }
  const unauthorized=await fetch(new URL("/api/rooms/"+room,origin),{method:"POST"});
  assert.equal(unauthorized.status,401);
  async function sync(client, elements = [], roomId = room) {
    const response = await fetch(new URL("/api/rooms/" + roomId, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Cookie:sessions.get(client) },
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
  assert.deepEqual(merged.members.map(m=>m.name).sort(), ["Alex Lee","Amy Lee"]);
  assert.ok(merged.members.every(m=>m.initials==="AL"));
  assert.notEqual(merged.members[0].hue,merged.members[1].hue);
  await sync("Blair", [{ ...shape, version: 2, isDeleted: true }]);
  const retry = await sync("Alex", [shape]);
  assert.equal(retry.scene.elements.find(e => e.id === "first").isDeleted, true);
  assert.equal((await sync("Alex", [], randomBytes(16).toString("hex"))).scene.elements.length, 0);
  const auth=(body,cookie="")=>fetch(new URL("/api/auth",origin),{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify(body)});
  const oldCookie=sessions.get("Alex");
  assert.equal((await auth({action:"logout"},oldCookie)).status,200);
  const revoked=await fetch(new URL("/api/rooms/"+room,origin),{method:"POST",headers:{Cookie:oldCookie}});
  assert.equal(revoked.status,401);
  assert.equal((await auth({action:"login",...passwords.get("Alex")})).status,200);
});
