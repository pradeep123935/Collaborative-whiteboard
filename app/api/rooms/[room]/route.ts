import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const runtime = "nodejs";
type Item = { id: string; version: number; versionNonce: number; type: string };
type Asset = { id: string; dataURL: string; mimeType: string };
type Scene = { revision: number; elements: Item[]; files: Record<string, Asset> };
const participants = new Map<string, Map<string,{name:string; seen:number}>>();
const types = new Set(["rectangle","diamond","ellipse","text","line","arrow","freedraw","image","frame","magicframe","embeddable","iframe"]);
const safeId = (s:unknown) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(s) && !["constructor","prototype","__proto__"].includes(s);
const fail = (message:string,status:number) => Response.json({message},{status});

export async function POST(request:Request, context:{params:Promise<{room:string}>}) {
  const {room} = await context.params;
  if (!/^[a-f0-9]{32}$/.test(room)) return fail("Invalid room link",400);
  if (request.headers.get("origin") && new URL(request.headers.get("origin")!).host !== new URL(request.url).host) return fail("Origin mismatch",403);
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 12_000_000) return fail("Update exceeds 12 MB",413);
  let body;
  try { body = JSON.parse(raw); } catch { return fail("Invalid update",400); }
  if (!body || !safeId(body.client) || typeof body.name !== "string" || !body.name.trim() || body.name.length > 40 || !Array.isArray(body.elements) || !Array.isArray(body.files)) return fail("Invalid session or update",400);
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
  const group=participants.get(room) || new Map();
  group.set(body.client,{name:body.name.trim(),seen:now}); participants.set(room,group);
  return Response.json({revision:scene.revision, scene:body.revision===scene.revision && !updates.length && !uploads.length ? null : scene, members:[...group.values()].map(m=>m.name)}, {headers:{"Cache-Control":"no-store"}});
}
