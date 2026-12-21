import * as cluster from "./cluster.mjs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const derive = promisify(scrypt);
export type Person = { id:string; firstName:string; lastName:string };
type Account = Person & { salt:string; digest:string };
let connection:DatabaseSync;
function db() {
  if (connection) return connection;
  const dir = process.env.BOARD_DATA_DIR || join(process.cwd(), ".boards");
  mkdirSync(dir,{recursive:true});
  const sql = new DatabaseSync(join(dir,"accounts.sqlite"));
  sql.exec(`CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, firstName TEXT NOT NULL, lastName TEXT NOT NULL, salt TEXT NOT NULL, digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS signing (id INTEGER PRIMARY KEY, secret BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, userId TEXT NOT NULL, expires INTEGER NOT NULL);`);
  sql.prepare("INSERT OR IGNORE INTO signing VALUES (1,?)").run(randomBytes(32));
  connection=sql;
  return sql;
}
function secret() {return (db().prepare("SELECT secret FROM signing WHERE id=1").get() as {secret:Uint8Array}).secret;}
export async function register(email:string,password:string,firstName:string,lastName:string) {
  const salt=randomBytes(16).toString("hex");
  const digest=(await derive(password,salt,64) as Buffer).toString("hex");
  const id=randomUUID();
  if (cluster.distributed()) {
    const sql = cluster.db();
    const rows = await sql`INSERT INTO board_accounts(id,email,first_name,last_name,salt,digest)
      VALUES (${id},${email},${firstName},${lastName},${salt},${digest}) ON CONFLICT DO NOTHING RETURNING id`;
    return rows.length ? {id,firstName,lastName} : null;
  }
  const result=db().prepare("INSERT OR IGNORE INTO accounts VALUES (?,?,?,?,?,?)").run(id,email,firstName,lastName,salt,digest);
  return result.changes ? {id,firstName,lastName} : null;
}
export async function authenticate(email:string,password:string) {
  const account = (cluster.distributed()
    ? (await cluster.db()`SELECT id,first_name AS "firstName",last_name AS "lastName",salt,digest
          FROM board_accounts WHERE email=${email}`)[0]
    : db().prepare("SELECT * FROM accounts WHERE email=?").get(email)) as Account|undefined;
  const computed=await derive(password,account?.salt || "unregistered-account",64) as Buffer;
  if (!timingSafeEqual(computed,account ? Buffer.from(account.digest,"hex") : Buffer.alloc(64)) || !account) return null;
  return {id:account.id,firstName:account.firstName,lastName:account.lastName};
}
const cookieName="paperroom-session";
const age=60*60*24;
export async function issue(user:Person,secure:boolean) {
  const now=Math.floor(Date.now()/1000);
  const id=randomUUID();
  const jwt=await new SignJWT({}).setProtectedHeader({alg:"HS256"}).setIssuer("paperroom").setAudience("whiteboard").setSubject(user.id).setJti(id).setIssuedAt().setExpirationTime(now+age).sign(cluster.distributed() ? await cluster.secret() : secret());
  if (cluster.distributed()) {
    const sql = cluster.db();
    await sql`DELETE FROM board_sessions WHERE expires<=${now}`;
    await sql`INSERT INTO board_sessions VALUES (${id},${user.id},${now+age})`;
  } else {
    db().prepare("DELETE FROM sessions WHERE expires<=?").run(now);
    db().prepare("INSERT INTO sessions VALUES (?,?,?)").run(id,user.id,now+age);
  }
  (await cookies()).set(cookieName,jwt,{httpOnly:true,secure,sameSite:"lax",path:"/",maxAge:age});
}
export async function session(): Promise<{user:Person;id:string}|null> {
  const token=(await cookies()).get(cookieName)?.value;
  if (!token) return null;
  if (cluster.distributed()) return await cluster.verify(token) as {user:Person;id:string}|null;
  try {
    const {payload}=await jwtVerify(token,secret(),{algorithms:["HS256"],issuer:"paperroom",audience:"whiteboard"});
    if (!payload.sub || !payload.jti) return null;
    const user=db().prepare("SELECT a.id,a.firstName,a.lastName FROM sessions s JOIN accounts a ON a.id=s.userId WHERE s.id=? AND a.id=? AND s.expires>?").get(payload.jti,payload.sub,Math.floor(Date.now()/1000)) as Person|undefined;
    return user ? {user,id:payload.jti} : null;
  } catch {return null;}
}
export async function logout() {
  const current=await session();
  if(current && cluster.distributed()) await cluster.db()`DELETE FROM board_sessions WHERE id=${current.id}`;
  else if(current) db().prepare("DELETE FROM sessions WHERE id=?").run(current.id);
  (await cookies()).delete(cookieName);
}
