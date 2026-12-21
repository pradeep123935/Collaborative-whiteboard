import { createServer } from "node:http";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import { channel, initialize, redis, verify, closeCluster } from "./lib/cluster.mjs";
import { synchronize } from "./lib/rooms.mts";

process.env.BOARD_CLUSTER = "1";
const hostname = process.env.BOARD_HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const app = next({ dev:false, hostname, port });
await app.prepare();
await initialize();
const sub = (await redis()).duplicate();
sub.on("error", () => console.error("Room subscription interrupted"));
await sub.connect();
const rooms = new Map();
await sub.subscribe(channel, room => {
  for (const socket of rooms.get(room) || []) {
    if (socket.readyState === WebSocket.OPEN && !socket.bufferedAmount) socket.send('{"changed":true}');
  }
});

const http = createServer(app.getRequestHandler());
const live = new WebSocketServer({ noServer:true, maxPayload:12_000_000, perMessageDeflate:false });
http.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => socket.destroy());
  const match = /^\/live\/([a-f0-9]{32})$/.exec(req.url);
  const scheme = process.env.BOARD_SECURE_COOKIE === "true" ? "https" : "http";
  const reject = status => socket.end("HTTP/1.1 "+status+"\r\nConnection: close\r\n\r\n");
  if (!match || !req.headers.host || req.headers.origin !== scheme+"://"+req.headers.host.toLowerCase()) {
    return reject("403 Forbidden");
  }
  const token = /(?:^|;\s*)paperroom-session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
  try {
    if (!await verify(token)) return reject("401 Unauthorized");
    live.handleUpgrade(req,socket,head,ws => connect(ws,match[1],token));
  } catch { reject("503 Service Unavailable"); }
});

function connect(ws, room, token) {
  if (!rooms.has(room)) rooms.set(room,new Set());
  const group = rooms.get(room);
  group.add(ws);
  let busy = false;
  let last = Date.now();
  const timer = setInterval(() => {
    if (Date.now()-last > 30000) ws.terminate();
  },10000);
  ws.on("error", () => ws.terminate());
  ws.on("close", () => {
    clearInterval(timer);
    group.delete(ws);
    if (!group.size) rooms.delete(room);
  });
  ws.on("message", async (raw,binary) => {
    if (binary || busy || ws.bufferedAmount > 24_000_000) return ws.close(1008);
    busy = true;
    last = Date.now();
    try {
      const session = await verify(token);
      if (!session) return ws.close(4401,"Session expired");
      const result = await synchronize(room,session.user,raw.toString());
      const body = await result.json();
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({status:result.status,body}));
    } catch {
      ws.close(1011,"Sync unavailable");
    } finally {
      busy = false;
    }
  });
}

http.listen(port,hostname,() => console.log("Paperroom cluster listening on",port));
async function shutdown() {
  http.close();
  for (const ws of live.clients) ws.terminate();
  sub.destroy();
  await app.close();
  await closeCluster();
  process.exit(0);
}
process.once("SIGTERM",shutdown);
process.once("SIGINT",shutdown);
