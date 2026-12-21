import { randomBytes, createHash } from "node:crypto";
import { jwtVerify } from "jose";
import postgres from "postgres";
import { createClient } from "redis";

export const distributed = () => process.env.BOARD_CLUSTER === "1";
export const channel = "paperroom:v1:changed";
let pool, cache, ready, signingKey;

/** @returns {import("postgres").Sql} */
export function db() {
  if (!distributed() || !process.env.BOARD_DATABASE_URL) throw Error("Missing cluster database");
  return pool ??= postgres(process.env.BOARD_DATABASE_URL, {
    max: 8, connect_timeout: 5, idle_timeout: 30, onnotice: () => {},
  });
}

export async function redis() {
  if (!distributed() || !process.env.BOARD_REDIS_URL) throw Error("Missing cluster Redis");
  if (!cache) {
    cache = createClient({ url: process.env.BOARD_REDIS_URL, disableOfflineQueue: true,
      socket: { connectTimeout: 3000 } });
    cache.on("error", () => console.error("Paperroom Redis unavailable"));
    ready = cache.connect();
  }
  await ready;
  return cache;
}

export async function initialize() {
  const sql = db();
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(64192977)`;
    await tx`CREATE TABLE IF NOT EXISTS board_accounts (
      id uuid PRIMARY KEY, email text UNIQUE NOT NULL, first_name text NOT NULL,
      last_name text NOT NULL, salt text NOT NULL, digest text NOT NULL)`;
    await tx`CREATE TABLE IF NOT EXISTS board_sessions (
      id uuid PRIMARY KEY, user_id uuid REFERENCES board_accounts(id), expires bigint NOT NULL)`;
    await tx`CREATE INDEX IF NOT EXISTS board_expiry ON board_sessions(expires)`;
    await tx`CREATE TABLE IF NOT EXISTS board_signing (singleton boolean PRIMARY KEY CHECK(singleton), secret bytea NOT NULL)`;
    await tx`INSERT INTO board_signing VALUES (true, ${randomBytes(32)}) ON CONFLICT DO NOTHING`;
    await tx`CREATE TABLE IF NOT EXISTS board_rooms (
      id text PRIMARY KEY, revision integer NOT NULL DEFAULT 0, snapshot text NOT NULL)`;
  });
}

export async function secret() {
  const sql = db();
  return signingKey ??= (await sql`SELECT secret FROM board_signing WHERE singleton`)[0].secret;
}

export async function verify(token) {
  if (!token) return null;
  const key = await secret();
  let claims;
  try {
    claims = (await jwtVerify(token, key, {
      algorithms: ["HS256"], issuer: "paperroom", audience: "whiteboard",
    })).payload;
  } catch { return null; }
  if (!claims.sub || !claims.jti) return null;
  const sql = db();
  const [user] = await sql`SELECT a.id, a.first_name AS "firstName", a.last_name AS "lastName"
    FROM board_accounts a JOIN board_sessions s ON s.user_id=a.id
    WHERE s.id=${claims.jti} AND a.id=${claims.sub} AND s.expires>extract(epoch from now())`;
  return user ? { user, id: claims.jti } : null;
}

export async function attempt(email, reset = false) {
  const key = "paperroom:v1:login:" + createHash("sha256").update(email).digest("hex");
  if (reset) return (await redis()).del(key);
  return (await redis()).eval(`
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then redis.call('EXPIRE', KEYS[1], 600) end
    return count`, { keys: [key], arguments: [] });
}

// Only the presence list is ephemeral. Redis time avoids clock skew across app hosts.
export async function presence(room, member) {
  const prefix = "paperroom:v1:{" + room + "}";
  const [joined, ...members] = await (await redis()).eval(`
    local t = tonumber(redis.call('TIME')[1])
    local stale = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', t-15)
    for _,id in ipairs(stale) do redis.call('HDEL', KEYS[2], id) end
    redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', t-15)
    redis.call('ZADD', KEYS[1], t, ARGV[1])
    local joined = redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
    redis.call('EXPIRE', KEYS[1], 20)
    redis.call('EXPIRE', KEYS[2], 20)
    local result = redis.call('HVALS', KEYS[2])
    table.insert(result, 1, joined + #stale)
    return result`, {keys: [prefix+":seen",prefix+":members"], arguments: [member.id,JSON.stringify(member)]});
  return { changed: joined > 0, members: members.map(v => JSON.parse(v)).sort((a,b) => a.id.localeCompare(b.id)) };
}

export async function closeCluster() {
  if (cache?.isOpen) cache.destroy();
  if (pool) await pool.end({timeout: 3});
}
