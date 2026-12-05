// Persistent KV store using Upstash Redis REST API (free on Vercel Marketplace),
// with automatic in-memory fallback for local testing.

const _memStore = new Map();

export function hasPersistentStore(env = process.env) {
  return Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
}

export async function kvGetJson(key, env = process.env) {
  if (hasPersistentStore(env)) {
    const base = env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, "");
    const res = await fetch(`${base}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.result) return null;
    try {
      return typeof data.result === "string" ? JSON.parse(data.result) : data.result;
    } catch {
      return null;
    }
  }
  return _memStore.get(key) ?? null;
}

export async function kvSetJson(key, value, ttlSec = null, env = process.env) {
  if (hasPersistentStore(env)) {
    const base = env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, "");
    const cmd = ttlSec
      ? ["SET", key, JSON.stringify(value), "EX", String(ttlSec)]
      : ["SET", key, JSON.stringify(value)];
    await fetch(base, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(cmd),
    });
    return;
  }
  _memStore.set(key, value);
}
