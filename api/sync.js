// Vercel Serverless Function: api/sync.js
// Environment variables required: KV_REST_API_URL and KV_REST_API_TOKEN (Upstash / Vercel KV REST)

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

async function upstashGet(baseUrl, token, key) {
  const r = await fetch(`${baseUrl.replace(/\/$/, "")}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!r.ok) throw new Error(`Upstash GET failed: ${r.status}`);
  const data = await r.json();
  if (!data || !data.result) return null;
  return typeof data.result === "string" ? JSON.parse(data.result) : data.result;
}

async function upstashSet(baseUrl, token, key, valueObj) {
  const r = await fetch(`${baseUrl.replace(/\/$/, "")}/set/${encodeURIComponent(key)}?EX=5184000`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(JSON.stringify(valueObj))
  });
  if (!r.ok) throw new Error(`Upstash SET failed: ${r.status}`);
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const baseUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!baseUrl || !token) {
    return res.status(503).json({ ok: false, error: "Upstash KV_REST_API_URL / KV_REST_API_TOKEN not configured" });
  }

  try {
    if (req.method === "GET") {
      const room = String((req.query && req.query.room) || "").trim();
      if (!VALID_ROOM.test(room)) {
        return res.status(400).json({ ok: false, error: "Invalid room id" });
      }
      const existing = (await upstashGet(baseUrl, token, "room:" + room)) || {};
      return res.status(200).json({
        ok: true,
        room,
        updatedAt: existing.updatedAt || 0,
        wordLog: existing.wordLog || {},
        customWords: existing.customWords || []
      });
    }

    if (req.method === "POST") {
      let body = req.body;
      if (typeof body === "string") {
        body = JSON.parse(body);
      }
      const room = String((body && body.room) || "").trim();
      if (!VALID_ROOM.test(room)) {
        return res.status(400).json({ ok: false, error: "Invalid room id" });
      }
      const existing = (await upstashGet(baseUrl, token, "room:" + room)) || { wordLog: {}, customWords: [], updatedAt: 0 };
      const mergedLog = mergeWordLogs(existing.wordLog, body.wordLog);
      const mergedCustom = mergeCustomWords(existing.customWords, body.customWords);
      const updatedAt = Math.max(Date.now(), Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0);
      const nextState = { room, updatedAt, wordLog: mergedLog, customWords: mergedCustom };
      await upstashSet(baseUrl, token, "room:" + room, nextState);
      return res.status(200).json({ ok: true, ...nextState });
    }

    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err && err.message ? err.message : "Sync error" });
  }
};
