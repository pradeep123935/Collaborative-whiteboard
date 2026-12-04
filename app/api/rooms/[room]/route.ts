import { session } from "@/lib/auth";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const runtime = "nodejs";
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

export async function POST(request:Request, context:{params:Promise<{room:string}>}) {
  const current=await session();
  if(!current) return fail("Please log in to join the whiteboard.",401);
  const {user}=current;
  const {room} = await context.params;
  if (!/^[a-f0-9]{32}$/.test(room)) return fail("Invalid room link",400);
  if (request.headers.get("origin") && new URL(request.headers.get("origin")!).host !== new URL(request.url).host) return fail("Origin mismatch",403);
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 12_000_000) return fail("Update exceeds 12 MB",413);
  let body;
  try { body = JSON.parse(raw); } catch { return fail("Invalid update",400); }
  if (!body || !safeId(body.client) || !Array.isArray(body.elements) || !Array.isArray(body.files)) return fail("Invalid session or update",400);
  const updates: Item[] = body.elements;
  const uploads: Asset[] = body.files;
  if (updates.some(e=>!e || !safeId(e.id) || !types.has(e.type) || !Number.isSafeInteger(e.version) || e.version<0 || !Number.isSafeInteger(e.versionNonce))) return fail("Unsupported drawing element",400);
  if (uploads.some(f=>!f || !safeId(f.id) || typeof f.dataURL !== "string" || !/^data:image\/(png|jpeg|gif|webp);base64,/i.test(f.dataURL))) return fail("Use PNG, JPEG, GIF, or WebP images",400);
  const dir = process.env.BOARD_DATA_DIR || join(process.cwd(),".boards");
  const path = join(dir,room+".json");
  // The synchronous read/merge/rename is serialized within this single Node process.
  const scene: Scene = existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : {revision:0,elements:[],files:{}};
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
    if (Buffer.byteLength(contents)>24_000_000) return fail("Room storage limit reached",413);
    mkdirSync(dir,{recursive:true});
    writeFileSync(path+".tmp",contents);
    renameSync(path+".tmp",path);
  }
  const now=Date.now();
  for (const [key,group] of participants) {
    for (const [id,member] of group) if(now-member.seen>15000) group.delete(id);
    if(!group.size) participants.delete(key);
  }
  const group=participants.get(room) || new Map<string,Member>();
  const initials=(Array.from(user.firstName)[0]+Array.from(user.lastName)[0]).toLocaleUpperCase();
  const hue=group.get(user.id)?.hue ?? memberColor(user.id,initials,group);
  group.set(user.id,{id:user.id,name:user.firstName+" "+user.lastName,initials,hue,seen:now});
  participants.set(room,group);
  return Response.json({revision:scene.revision, scene:body.revision===scene.revision && !updates.length && !uploads.length ? null : scene, members:[...group.values()].map(({id,name,initials,hue})=>({id,name,initials,hue}))}, {headers:{"Cache-Control":"no-store"}});
}
