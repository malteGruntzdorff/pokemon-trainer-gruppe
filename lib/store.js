// Speicher-Schicht: Upstash Redis (Vercel Marketplace) in Produktion,
// lokale JSON-Datei als Fallback für die Entwicklung.
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const PEOPLE = ['malte', 'basti', 'nille', 'henni'];
const key = (person) => `owned:${person}`;
const condKey = (person) => `cond:${person}`;
export const CONDITIONS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

let redis = null;
async function getRedis() {
  if (!url || !token) return null;
  if (!redis) {
    const { Redis } = await import('@upstash/redis');
    redis = new Redis({ url, token });
  }
  return redis;
}

// ---------- Datei-Fallback (nur lokal) ----------
const FILE = path.join(process.cwd(), '.data', 'collection.json');
async function readFile() {
  try {
    return JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch {
    return {};
  }
}
async function writeFile(data) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(data, null, 2));
}

function assertStorage() {
  if (process.env.VERCEL && (!url || !token)) {
    throw new Error(
      'Kein Speicher verbunden: Bitte in Vercel unter Storage eine Upstash-Redis-Datenbank mit dem Projekt verbinden.'
    );
  }
}

export async function getAll() {
  assertStorage();
  const r = await getRedis();
  const people = {};
  const conditions = {};
  if (r) {
    const p = r.pipeline();
    PEOPLE.forEach((person) => p.smembers(key(person)));
    PEOPLE.forEach((person) => p.hgetall(condKey(person)));
    const out = await p.exec();
    PEOPLE.forEach((person, i) => {
      people[person] = out[i] || [];
      conditions[person] = out[PEOPLE.length + i] || {};
    });
  } else {
    const data = await readFile();
    PEOPLE.forEach((person) => {
      people[person] = data[person] || [];
      conditions[person] = data.cond?.[person] || {};
    });
  }
  return { people, conditions };
}

export async function setCondition(person, cardId, condition) {
  assertStorage();
  const r = await getRedis();
  if (r) {
    if (condition) await r.hset(condKey(person), { [cardId]: condition });
    else await r.hdel(condKey(person), cardId);
    return;
  }
  const data = await readFile();
  data.cond = data.cond || {};
  data.cond[person] = data.cond[person] || {};
  if (condition) data.cond[person][cardId] = condition;
  else delete data.cond[person][cardId];
  await writeFile(data);
}

export async function setOwned(person, cardId, owned) {
  assertStorage();
  const r = await getRedis();
  if (r) {
    if (owned) await r.sadd(key(person), cardId);
    else await Promise.all([r.srem(key(person), cardId), r.hdel(condKey(person), cardId)]);
    return;
  }
  const data = await readFile();
  const set = new Set(data[person] || []);
  owned ? set.add(cardId) : set.delete(cardId);
  data[person] = [...set];
  if (!owned && data.cond?.[person]) delete data.cond[person][cardId];
  await writeFile(data);
}

// Einfaches Zeitfenster-Limit (true = erlaubt). Ohne Redis (lokal) immer erlaubt.
export async function rateLimit(name, limit, windowSec) {
  const r = await getRedis();
  if (!r) return true;
  const key = `rl:${name}`;
  const count = await r.incr(key);
  if (count === 1) await r.expire(key, windowSec);
  return count <= limit;
}

// Beliebige JSON-Daten (z. B. deutsche Preise vom Cronjob)
export async function getJSON(name) {
  const r = await getRedis();
  if (r) return (await r.get(`json:${name}`)) ?? null;
  const data = await readFile();
  return data.json?.[name] ?? null;
}

export async function setJSON(name, value) {
  const r = await getRedis();
  if (r) return r.set(`json:${name}`, value);
  const data = await readFile();
  data.json = data.json || {};
  data.json[name] = value;
  await writeFile(data);
}
