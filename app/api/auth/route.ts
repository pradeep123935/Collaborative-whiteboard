import { attempt, distributed } from "@/lib/cluster.mjs";
import { sameOrigin } from "@/lib/origin";
import { authenticate, issue, logout, register, session } from "@/lib/auth";
export const runtime="nodejs";
const reply=(data:object,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET() {return reply({user:(await session())?.user || null});}
const attempts=new Map<string,{count:number;until:number}>();
export async function POST(req:Request) {
  const url=new URL(req.url);
  if(!sameOrigin(req)) return reply({message:"Invalid origin"},403);
  if(!req.headers.get("content-type")?.startsWith("application/json")) return reply({message:"JSON required"},415);
  const body=await req.json().catch(()=>null);
  if(body?.action==="logout"){await logout();return reply({ok:true});}
  const email=typeof body?.email==="string"?body.email.trim().toLowerCase():"";
  const password=body?.password;
  if (!["signup","login"].includes(body?.action) || !/^\S+@\S+\.\S+$/.test(email) || email.length>254 || typeof password!=="string" || !password.length || password.length>256) return reply({message:"Enter a valid email and password."},400);
  if (distributed()) {
    if (Number(await attempt(email)) > 12) return reply({message:"Too many attempts. Try again in ten minutes."},429);
  } else {
    const now=Date.now();
    for(const [key,value] of attempts) if(value.until<=now) attempts.delete(key);
    const counter=attempts.get(email) || {count:0,until:now+600000};
    if(counter.count>=12) return reply({message:"Too many attempts. Try again in ten minutes."},429);
    counter.count++; attempts.set(email,counter);
  }
  let user;
  if(body.action==="signup"){
    const firstName=typeof body.firstName==="string"?body.firstName.trim():"";
    const lastName=typeof body.lastName==="string"?body.lastName.trim():"";
    if(!firstName || !lastName || firstName.length>40 || lastName.length>40 || password.length<10) return reply({message:"Enter both names and a password of at least 10 characters."},400);
    user=await register(email,password,firstName,lastName);
    if(!user) return reply({message:"Unable to create this account. Try signing in."},409);
  } else {
    user=await authenticate(email,password);
    if(!user) return reply({message:"Email or password is incorrect."},401);
  }
  if (distributed()) await attempt(email,true);
  else attempts.delete(email);
  await issue(user,url.protocol==="https:" || process.env.BOARD_SECURE_COOKIE==="true");
  return reply({user},body.action==="signup"?201:200);
}
