import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import { account, id, shape, sync } from "./support.mjs";
import { browserCheck } from "./browser.mjs";

const base = "http://127.0.0.1:";
const a = base + 35101, b = base + 35102;
const servers = new Map();
const sockets = new Set();
if (!process.env.BOARD_DATABASE_URL || !process.env.BOARD_REDIS_URL) {
  throw Error("Configure disposable PostgreSQL and Redis instances for the cluster test");
}
async function start(origin) {
  const port = new URL(origin).port;
  const proc = spawn(process.execPath, ["server.mjs"], {
    env:{...process.env, PORT:port, BOARD_HOST:"127.0.0.1", BOARD_SECURE_COOKIE:"false"},
    stdio:"inherit",
  });
  servers.set(origin,proc);
  for (let i=0;i<100;i++) {
    if (proc.exitCode!==null) throw Error("Cluster server exited");
    if ((await fetch(origin+"/api/auth",{signal:AbortSignal.timeout(2000)}).catch(()=>null))?.ok) return;
    await delay(200);
  }
  throw Error("Server startup timed out");
}
async function stop(origin) {
  const proc=servers.get(origin);
  if (!proc || proc.exitCode!==null || proc.signalCode) return;
  const done=once(proc,"exit");
  proc.kill();
  const timer=setTimeout(()=>proc.kill("SIGKILL"),6000);
  await done;
  clearTimeout(timer);
  servers.delete(origin);
}
async function socket(origin,cookie,room) {
  const ws=new WebSocket(origin.replace("http:","ws:")+"/live/"+room,{origin,headers:{Cookie:cookie},handshakeTimeout:5000});
  sockets.add(ws);
  await once(ws,"open");
  return ws;
}
function wait(ws,match) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{ ws.off("message",handler); reject(Error("No matching frame within 8 seconds")); },8000);
    function handler(raw) {
      const frame=JSON.parse(raw.toString());
      if (match(frame)) {
        ws.off("message",handler);
        clearTimeout(timer);
        resolve(frame);
      }
    }
    ws.on("message",handler);
  });
}
function send(ws,elements=[]) {
  ws.send(JSON.stringify({client:"test",revision:-1,elements,files:[]}));
}
try {
  await Promise.all([start(a),start(b)]);
  const cookie=await account(a);
  const other=await account(b,"Amy");
  const room=id();
  await Promise.all([sync(a,other,room,{elements:[shape]}),
    sync(b,cookie,room,{elements:[{...shape,id:"second"}]})]);
  const saved=await sync(a,cookie,room);
  assert.equal(saved.revision,2);
  assert.deepEqual(saved.scene.elements.map(x=>x.id).sort(),["box","second"]);
  assert.equal(new Set(saved.members.map(m=>m.hue)).size,2);
  console.log("PASS concurrent transactions, shared identities and Redis presence");
  for (const [origin,session,expected] of [[b,cookie,403],[a,"",401]]) {
    const rejected = new WebSocket(a.replace("http:","ws:")+"/live/"+room,
      {origin,headers:{Cookie:session},handshakeTimeout:5000});
    const [request,response]=await once(rejected,"unexpected-response",{signal:AbortSignal.timeout(6000)});
    assert.equal(response.statusCode,expected);
    response.resume();
    request.destroy();
  }
  console.log("PASS WebSocket origin and session checks");
  const left=await socket(a,cookie,room);
  const right=await socket(b,other,room);
  const isolated=await socket(b,other,id());
  let unrelatedChanges=0;
  isolated.on("message", raw => {
    if (JSON.parse(raw.toString()).changed) unrelatedChanges++;
  });
  const notice=wait(right,f=>f.changed);
  const ack=wait(left,f=>f.status===200);
  send(left,[{...shape,version:2,isDeleted:true}]);
  await Promise.all([notice,ack]);
  const snapshot=wait(right,f=>f.status===200);
  send(right,[shape]);
  assert.equal((await snapshot).body.scene.elements.find(e=>e.id==="box").isDeleted,true);
  assert.equal(unrelatedChanges,0);
  console.log("PASS room isolation, cross-server WebSocket invalidation and stale retry");
  const revoked=once(left,"close",{signal:AbortSignal.timeout(8000)});
  const logout=await fetch(b+"/api/auth",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},
    body:JSON.stringify({action:"logout"})});
  assert.equal(logout.status,200);
  send(left);
  assert.equal((await revoked)[0],4401);
  console.log("PASS session revoked on the other replica");
  await stop(a);
  const latest=await sync(b,other,room,{elements:[{...shape,id:"third"}]});
  await start(a);
  assert.deepEqual((await sync(a,other,room)).scene,latest.scene);
  console.log("PASS surviving server accepts writes and restarted server reads them");
  await browserCheck(a,b);
} finally {
  for (const ws of sockets) ws.terminate();
  await Promise.all([stop(a),stop(b)]);
}
