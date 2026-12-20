import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

export const id = () => randomBytes(16).toString("hex");

export async function account(origin, firstName = "Alex") {
  const credentials = { email: id() + "@example.test", password: id() };
  const response = await fetch(origin + "/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "signup", firstName, lastName: "Lee", ...credentials }),
  });
  assert.equal(response.status, 201);
  return response.headers.get("set-cookie").split(";")[0];
}

export async function sync(origin, cookie, room, changes = {}, expected = 200) {
  const response = await fetch(origin + "/api/rooms/" + room, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ client: "test", revision: -1, elements: [], files: [], ...changes }),
  });
  assert.equal(response.status, expected);
  assert.match(response.headers.get("content-type"), /application\/json/);
  if (expected === 200) assert.match(response.headers.get("cache-control"), /no-store/);
  return response.json();
}

export const shape = { id: "box", type: "rectangle", version: 1, versionNonce: 42 };
