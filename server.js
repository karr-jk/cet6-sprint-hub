#!/usr/bin/env node
// Zero-dependency Node 18+ local & LAN server for CET-6 Sprint Hub
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const ROOMS_FILE = path.join(DATA_DIR, "rooms.json");

const VALID_ROOM = /^[a-zA-Z0-9_-]{6,80}$/;
const STATE_PRIORITY = { mastered: 3, weak: 2, none: 1 };

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

let roomsCache = {};
try {
  if (fs.existsSync(ROOMS_FILE)) {
    roomsCache = JSON.parse(fs.readFileSync(ROOMS_FILE, "utf8")) || {};
  }
} catch {
  roomsCache = {};
}

function saveRooms() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = ROOMS_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(roomsCache, null, 2), "utf8");
    fs.renameSync(tmp, ROOMS_FILE);
  } catch (err) {
    console.error("Failed to save rooms:", err.message);
  }
}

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

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

async function handleApiSync(req, res, reqUrl) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  if (req.method === "GET") {
    const room = (reqUrl.searchParams.get("room") || "").trim();
    if (!VALID_ROOM.test(room)) {
      return sendJSON(res, 400, { ok: false, error: "Invalid room id" });
    }
    const existing = roomsCache[room] || { wordLog: {}, customWords: [], updatedAt: 0 };
    return sendJSON(res, 200, {
      ok: true,
      room,
      updatedAt: existing.updatedAt || 0,
      wordLog: existing.wordLog || {},
      customWords: existing.customWords || []
    });
  }

  if (req.method === "POST") {
    let body;
    try {
      const raw = await readBody(req);
      body = JSON.parse(raw || "{}");
    } catch {
      return sendJSON(res, 400, { ok: false, error: "Invalid JSON body" });
    }
    const room = (body && typeof body.room === "string" ? body.room : "").trim();
    if (!VALID_ROOM.test(room)) {
      return sendJSON(res, 400, { ok: false, error: "Invalid room id" });
    }
    const existing = roomsCache[room] || { wordLog: {}, customWords: [], updatedAt: 0 };
    const mergedLog = mergeWordLogs(existing.wordLog, body.wordLog);
    const mergedCustom = mergeCustomWords(existing.customWords, body.customWords);
    const updatedAt = Math.max(Date.now(), Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0);
    roomsCache[room] = { room, updatedAt, wordLog: mergedLog, customWords: mergedCustom };
    saveRooms();
    return sendJSON(res, 200, { ok: true, ...roomsCache[room] });
  }

  return sendJSON(res, 405, { ok: false, error: "Method not allowed" });
}

function serveStatic(res, pathname) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    res.writeHead(400);
    return res.end("Bad Request");
  }
  const safePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.stat(safePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not Found");
    }
    const ext = path.extname(safePath).toLowerCase();
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" || ext === ".js" ? "no-cache" : "public, max-age=3600"
    };
    res.writeHead(200, headers);
    fs.createReadStream(safePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (reqUrl.pathname === "/api/sync") {
    return handleApiSync(req, res, reqUrl);
  }
  return serveStatic(res, reqUrl.pathname);
});

server.listen(PORT, HOST, () => {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) ips.push(net.address);
    }
  }
  console.log(`CET-6 Sprint Hub listening on http://localhost:${PORT}`);
  if (ips.length) {
    console.log(`LAN URL(s): ${ips.map((ip) => `http://${ip}:${PORT}`).join(", ")}`);
  }
});
