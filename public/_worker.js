// Cloudflare Pages Advanced Mode Worker (_worker.js)
// Bindings required in Cloudflare Pages Settings -> Functions -> KV namespace bindings:
// Variable name: CET6_SYNC_KV

const VALID_ROOM = /^[a-zA-Z0-9_-]{6,80}$/;
const STATE_PRIORITY = { mastered: 3, weak: 2, none: 1 };

function normalizeEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const s = entry.s === "mastered" || entry.s === "weak" || entry.s === "none" ? entry.s : "none";
  const ts = typeof entry.ts === "number" && Number.isFinite(entry.ts) && entry.ts >= 0 ? Math.floor(entry.ts) : 0;
  return { s, ts };
}

function mergeWordLogs(base, incoming) {
  const out = {};
  for (const src of [base, incoming]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, raw] of Object.entries(src)) {
      if (!k || k.length > 64) continue;
      const e = normalizeEntry(raw);
      if (!e) continue;
      const cur = out[k];
      if (!cur || e.ts > cur.ts || (e.ts === cur.ts && (STATE_PRIORITY[e.s] || 0) > (STATE_PRIORITY[cur.s] || 0))) {
        out[k] = e;
      }
    }
  }
  return out;
}

function mergeCustomWords(base, incoming) {
  const map = new Map();
  for (const arr of [base, incoming]) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      if (!item || typeof item !== "object" || typeof item.word !== "string") continue;
      const key = item.word.trim().toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      const itemTs = Number(item.ts) || 0;
      const prevTs = prev ? Number(prev.ts) || 0 : -1;
      if (!prev || itemTs >= prevTs) {
        map.set(key, item);
      }
    }
  }
  return Array.from(map.values()).slice(0, 300);
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type"
    }
  });
}

async function handleSync(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type"
      }
    });
  }

  const kv = env && env.CET6_SYNC_KV;
  if (!kv) {
    return jsonResp({ ok: false, error: "CET6_SYNC_KV binding not configured" }, 503);
  }

  const url = new URL(request.url);
  if (request.method === "GET") {
    const room = (url.searchParams.get("room") || "").trim();
    if (!VALID_ROOM.test(room)) {
      return jsonResp({ ok: false, error: "Invalid room id" }, 400);
    }
    const raw = await kv.get("room:" + room, "json");
    return jsonResp({
      ok: true,
      room,
      updatedAt: raw && raw.updatedAt ? raw.updatedAt : 0,
      wordLog: (raw && raw.wordLog) || {},
      customWords: (raw && raw.customWords) || []
    });
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResp({ ok: false, error: "Invalid JSON body" }, 400);
    }
    const room = (body && typeof body.room === "string" ? body.room : "").trim();
    if (!VALID_ROOM.test(room)) {
      return jsonResp({ ok: false, error: "Invalid room id" }, 400);
    }
    const existing = (await kv.get("room:" + room, "json")) || { wordLog: {}, customWords: [], updatedAt: 0 };
    const mergedLog = mergeWordLogs(existing.wordLog, body.wordLog);
    const mergedCustom = mergeCustomWords(existing.customWords, body.customWords);
    const updatedAt = Math.max(Date.now(), Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0);
    const nextState = { room, updatedAt, wordLog: mergedLog, customWords: mergedCustom };
    await kv.put("room:" + room, JSON.stringify(nextState), { expirationTtl: 60 * 60 * 24 * 60 });
    return jsonResp({ ok: true, ...nextState });
  }

  return jsonResp({ ok: false, error: "Method not allowed" }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/sync") {
      return handleSync(request, env);
    }
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  }
};
