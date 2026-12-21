import { db, distributed, presence, redis, channel } from "./cluster.mjs";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Item = { id: string; version: number; versionNonce: number; type: string };
type Asset = { id: string; dataURL: string; mimeType: string };
type Scene = { revision: number; elements: Item[]; files: Record<string, Asset> };
type Member = { id:string; name:string; initials:string; hue:number; seen:number };
const participants = new Map<string, Map<string,Member>>();
function memberColor(id:string,initials:string,group:Map<string,Member>) {
  const hues=[...group.values()].filter(m=>m.initials===initials).map(m=>m.hue).sort((a,b)=>a-b);
  if(!hues.length) return parseInt(id.slice(0,6),16)%360;
  // Pick the middle of the largest remaining gap on the color wheel.
  let largest=0;
  let hue=0;
  for(let i=0;i<hues.length;i++){
    const next=i+1<hues.length ? hues[i+1] : hues[0]+360;
    const gap=next-hues[i];
    if(gap>largest){largest=gap;hue=(hues[i]+gap/2)%360;}
  }
  return hue;
}
const types = new Set(["rectangle","diamond","ellipse","text","line","arrow","freedraw","image","frame","magicframe","embeddable","iframe"]);
const safeId = (s:unknown) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(s) && !["constructor","prototype","__proto__"].includes(s);
const fail = (message:string,status:number) => Response.json({message},{status});

type User = {id:string;firstName:string;lastName:string};
const empty = ():Scene => ({revision:0,elements:[],files:{}});
class Full extends Error {}

function merge(scene: Scene, updates: Item[], uploads: Asset[]) {
  const elements = new Map(scene.elements.map(e=>[e.id,e]));
  let changed = false;
  for (const item of updates) {
    const old = elements.get(item.id);
    if (!old || item.version > old.version || (item.version === old.version && item.versionNonce < old.versionNonce)) {
      elements.set(item.id,item); changed = true;
    }
  }
  for (const file of uploads) {
    if (!Object.hasOwn(scene.files,file.id)) {scene.files[file.id]=file; changed=true;}
  }
  if (changed) {
    scene.elements = [...elements.values()];
    scene.revision++;
    const contents = JSON.stringify(scene);
    if (Buffer.byteLength(contents)>24_000_000) throw new Full();
    return contents;
  }
  return null;
}

function local(room:string, updates: Item[], uploads: Asset[]) {
  const dir = process.env.BOARD_DATA_DIR || join(process.cwd(),".boards");
  const path = join(dir,room+".json");
  const scene: Scene = existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : empty();
  const contents = merge(scene, updates, uploads);
  if (contents) {
    mkdirSync(dir,{recursive:true});
    writeFileSync(path+".tmp",contents);
    renameSync(path+".tmp",path);
  }
  return {scene, changed:!!contents};
}

async function shared(room:string, revision:number, updates:Item[], uploads:Asset[]) {
  const sql = db();
  if (!updates.length && !uploads.length) {
    const [row] = await sql`SELECT revision, CASE WHEN revision <> ${revision}::bigint THEN snapshot END AS snapshot
      FROM board_rooms WHERE id=${room}`;
    const scene:Scene = row?.snapshot ? JSON.parse(row.snapshot) : {...empty(), revision:row?.revision ?? 0};
    return {scene, changed:false};
  }
  return sql.begin(async tx => {
    await tx`INSERT INTO board_rooms(id,snapshot) VALUES (${room},${JSON.stringify(empty())}) ON CONFLICT DO NOTHING`;
    const [row] = await tx`SELECT snapshot FROM board_rooms WHERE id=${room} FOR UPDATE`;
    const scene:Scene = JSON.parse(row.snapshot);
    const contents = merge(scene,updates,uploads);
    if (contents) await tx`UPDATE board_rooms SET revision=${scene.revision},snapshot=${contents} WHERE id=${room}`;
    return {scene, changed:!!contents};
  });
}

export async function synchronize(room:string, user:User, raw:string) {
  if (!/^[a-f0-9]{32}$/.test(room)) return fail("Invalid room link",400);
  if (Buffer.byteLength(raw) > 12_000_000) return fail("Update exceeds 12 MB",413);
  let body;
  try { body = JSON.parse(raw); } catch { return fail("Invalid update",400); }
  if (!body || !safeId(body.client) || !Array.isArray(body.elements) || !Array.isArray(body.files)) return fail("Invalid session or update",400);
  const updates: Item[] = body.elements;
  const uploads: Asset[] = body.files;
  if (updates.some(e=>!e || !safeId(e.id) || !types.has(e.type) || !Number.isSafeInteger(e.version) || e.version<0 || !Number.isSafeInteger(e.versionNonce))) return fail("Unsupported drawing element",400);
  if (uploads.some(f=>!f || !safeId(f.id) || typeof f.dataURL !== "string" || !/^data:image\/(png|jpeg|gif|webp);base64,/i.test(f.dataURL))) return fail("Use PNG, JPEG, GIF, or WebP images",400);
  const live = distributed();
  const revision = Number.isSafeInteger(body.revision) ? body.revision : -1;
  const initials=(Array.from(user.firstName)[0]+Array.from(user.lastName)[0]).toLocaleUpperCase();
  const member = {id:user.id,name:user.firstName+" "+user.lastName,initials};
  let result;
  try {
    result = live ? await shared(room,revision,updates,uploads) : local(room,updates,uploads);
  } catch (err) {
    if (err instanceof Full) return fail("Room storage limit reached",413);
    throw err;
  }
  const {scene,changed} = result;
  const now=Date.now();
  let members;
  if (live) {
    // A transient Redis outage must not turn an already committed edit into a failed save.
    let roster;
    try {
      roster = await presence(room,member);
      if (changed || roster.changed) await (await redis()).publish(channel,room);
    } catch {
      return Response.json({
        live, revision:scene.revision, members:[], presenceUnavailable:true,
        scene:revision===scene.revision && !updates.length && !uploads.length ? null : scene,
      },{headers:{"Cache-Control":"no-store"}});
    }
    const group = new Map<string,Member>();
    for (const m of roster.members) {
      group.set(m.id,{...m,seen:now,hue:memberColor(m.id,m.initials,group)});
    }
    members = [...group.values()];
  } else {
    for (const [key,group] of participants) {
      for (const [id,m] of group) if(now-m.seen>15000) group.delete(id);
      if(!group.size) participants.delete(key);
    }
    const group=participants.get(room) || new Map<string,Member>();
    const hue=group.get(user.id)?.hue ?? memberColor(user.id,initials,group);
    group.set(user.id,{...member,hue,seen:now});
    participants.set(room,group);
    members = [...group.values()];
  }
  return Response.json({
    live, revision:scene.revision,
    scene:revision===scene.revision && !updates.length && !uploads.length ? null : scene,
    members:members.map(({id,name,initials,hue})=>({id,name,initials,hue}))
  },{headers:{"Cache-Control":"no-store"}});
}
