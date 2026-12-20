import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { account, id, shape, sync } from "./support.mjs";
import { browserCheck } from "./browser.mjs";

const host = "127.0.0.1";
const socket = createServer();
socket.listen(0, host);
await once(socket, "listening");
const { port } = socket.address();
await new Promise(resolve => socket.close(resolve));
const origin = "http://" + host + ":" + port;
const dir = await mkdtemp(join(tmpdir(), "paperroom-test-"));
const env = { ...process.env, BOARD_DATA_DIR: dir, BOARD_TEST_URL: origin, BOARD_SECURE_COOKIE: "false" };
let server;

async function start() {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(port)],
    { env, stdio: "inherit" });
  for (let n = 0; n < 100; n++) {
    if (server.exitCode !== null || server.signalCode) throw Error("Next.js exited before readiness");
    const response = await fetch(origin + "/api/auth", { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (response?.ok && (await response.json()).user === null) return;
    await delay(200);
  }
  throw Error("Timed out waiting for Next.js");
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode) return;
  const exit = once(server, "exit");
  const timer = setTimeout(() => server.kill("SIGKILL"), 6000);
  server.kill();
  try { await exit; } finally { clearTimeout(timer); }
}

try {
  await start();
  const suite = spawn(process.execPath, ["--test", "--test-timeout=30000", "tests/rooms.test.mjs", "tests/protocol.test.mjs"],
    { env, stdio: "inherit" });
  const [code] = await once(suite, "exit");
  assert.equal(code, 0, "API tests failed");

  const cookie = await account(origin);
  const room = id();
  const saved = await sync(origin, cookie, room, { elements: [shape] });
  await stop();
  await start();
  const reopened = await sync(origin, cookie, room);
  assert.deepEqual(reopened.scene, saved.scene);
  assert.equal(reopened.revision, saved.revision);
  console.log("PASS session and scene survive a production server restart");
  await browserCheck(origin);
  await browserCheck("http://localhost:" + port);
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
