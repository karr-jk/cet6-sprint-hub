// CET-6 Sprint Hub — Core App & Cross-Device LWW Dual-Engine Sync
(function (root) {
  "use strict";

  const STORAGE_KEY = "cet6_sync_hub_state_v2";
  const EXAM_TARGET_MS = Date.parse("2026-12-12T15:00:00+08:00");
  const STATE_PRIORITY = { mastered: 3, weak: 2, none: 1 };
  const NTFY_BASE = "https://ntfy.sh";

  // -------------------------------------------------------------------
  // Pure-JS SHA-256 (works identically on http://LAN_IP, localhost, https)
  // -------------------------------------------------------------------
  function sha256HexSync(str) {
    const bytes = typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(str)
      : Array.from(unescape(encodeURIComponent(str))).map((c) => c.charCodeAt(0));

    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

    const bitLen = bytes.length * 8;
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const msg = new Uint8Array(paddedLen);
    msg.set(bytes);
    msg[bytes.length] = 0x80;
    const view = new DataView(msg.buffer);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);

    const w = new Uint32Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    for (let i = 0; i < paddedLen; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map((x) => x.toString(16).padStart(8, "0")).join("");
  }

  function deriveRoomId(passphrase) {
    const clean = String(passphrase || "").trim();
    if (!clean) return "";
    return "cet6_" + sha256HexSync("cet6-sync-v2:" + clean).slice(0, 24);
  }

  // -------------------------------------------------------------------
  // LWW Merge & Compact Codecs (for ntfy.sh + QR Snapshot)
  // -------------------------------------------------------------------
  function mergeWordLogs(base, incoming) {
    const out = {};
    let changed = false;
    for (const key of Object.keys(base || {})) {
      const e = base[key];
      if (e && (e.s === "mastered" || e.s === "weak" || e.s === "none")) {
        out[key] = { s: e.s, ts: Number(e.ts) || 0 };
      }
    }
    for (const [k, raw] of Object.entries(incoming || {})) {
      if (!raw || typeof raw !== "object") continue;
      const s = raw.s === "mastered" || raw.s === "weak" || raw.s === "none" ? raw.s : "none";
      const ts = Number(raw.ts) || 0;
      const cur = out[k];
      if (!cur || ts > cur.ts || (ts === cur.ts && (STATE_PRIORITY[s] || 0) > (STATE_PRIORITY[cur.s] || 0))) {
        if (!cur || cur.s !== s || cur.ts !== ts) changed = true;
        out[k] = { s, ts };
      }
    }
    return { merged: out, changed };
  }

  function mergeCustomWords(base, incoming) {
    const map = new Map();
    let changed = false;
    for (const item of base || []) {
      if (item && item.word) map.set(item.word.toLowerCase(), item);
    }
    for (const item of incoming || []) {
      if (!item || typeof item.word !== "string") continue;
      const key = item.word.trim().toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      if (!prev || (Number(item.ts) || 0) > (Number(prev.ts) || 0)) {
        if (!prev) changed = true;
        map.set(key, item);
      }
    }
    return { merged: Array.from(map.values()).slice(0, 300), changed };
  }

  function base64UrlEncodeBytes(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa === "function"
      ? btoa(bin)
      : Buffer.from(bytes).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlDecodeBytes(str) {
    let b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  }

  function encodeCompactV2(wordLog, customWords, baseWords) {
    const idxMap = new Map();
    (baseWords || []).forEach((item, i) => idxMap.set(item.word, i));
    const entries = [];
    const extraLog = {};
    for (const [w, e] of Object.entries(wordLog || {})) {
      if (!e || (e.s === "none" && !e.ts)) continue;
      const sChar = e.s === "mastered" ? "m" : e.s === "weak" ? "w" : "n";
      const tsSec = Math.max(0, Math.floor((Number(e.ts) || 0) / 1000));
      if (idxMap.has(w)) {
        entries.push(idxMap.get(w).toString(36) + sChar + tsSec.toString(36));
      } else {
        extraLog[w] = e;
      }
    }
    let payload = "v2|" + entries.join(".");
    if (Object.keys(extraLog).length > 0 || (customWords && customWords.length > 0)) {
      const jsonStr = JSON.stringify({ e: extraLog, c: customWords || [] });
      const bytes = typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(jsonStr)
        : Buffer.from(jsonStr, "utf8");
      payload += "|" + base64UrlEncodeBytes(bytes);
    }
    return payload;
  }

  function decodeCompactV2(rawStr, baseWords) {
    const str = String(rawStr || "").trim();
    if (!str) return null;
    if (str.startsWith("{")) {
      try {
        const obj = JSON.parse(str);
        return { wordLog: obj.wordLog || {}, customWords: obj.customWords || [] };
      } catch {
        return null;
      }
    }
    if (!str.startsWith("v2|")) return null;
    const parts = str.split("|");
    const entryPart = parts[1] || "";
    const wordLog = {};
    if (entryPart) {
      for (const tok of entryPart.split(".")) {
        const m = /^([0-9a-z]+)([mwn])([0-9a-z]+)$/.exec(tok);
        if (!m) continue;
        const idx = parseInt(m[1], 36);
        const item = (baseWords || [])[idx];
        if (!item) continue;
        const s = m[2] === "m" ? "mastered" : m[2] === "w" ? "weak" : "none";
        const ts = parseInt(m[3], 36) * 1000;
        wordLog[item.word] = { s, ts };
      }
    }
    let customWords = [];
    if (parts[2]) {
      try {
        const bytes = base64UrlDecodeBytes(parts[2]);
        const jsonStr = typeof TextDecoder !== "undefined"
          ? new TextDecoder().decode(bytes)
          : Buffer.from(bytes).toString("utf8");
        const extra = JSON.parse(jsonStr);
        if (extra && extra.e) {
          for (const [k, v] of Object.entries(extra.e)) wordLog[k] = v;
        }
        if (extra && Array.isArray(extra.c)) customWords = extra.c;
      } catch {
        // ignore corrupt extra block
      }
    }
    return { wordLog, customWords };
  }

  // Ultra-compact 2-bits-per-word QR snapshot (~82 chars for all 213 words!)
  function encodeQrSnapshot(wordLog, baseWords) {
    const list = baseWords || [];
    const byteLen = Math.ceil(list.length / 4);
    const bytes = new Uint8Array(byteLen);
    let maxTs = 0;
    let hasAny = false;
    for (let i = 0; i < list.length; i++) {
      const entry = wordLog && wordLog[list[i].word];
      if (!entry || entry.s === "none") continue;
      const code = entry.s === "weak" ? 1 : entry.s === "mastered" ? 2 : 0;
      if (code > 0) {
        hasAny = true;
        bytes[i >>> 2] |= code << ((i & 3) * 2);
      }
      if ((Number(entry.ts) || 0) > maxTs) maxTs = Number(entry.ts) || 0;
    }
    if (!hasAny) return "";
    const tsSec = Math.max(1, Math.floor((maxTs || Date.now()) / 1000));
    return tsSec.toString(36) + "." + base64UrlEncodeBytes(bytes);
  }

  function decodeQrSnapshot(snap, baseWords) {
    const parts = String(snap || "").split(".");
    if (parts.length !== 2) return null;
    const tsSec = parseInt(parts[0], 36);
    if (!Number.isFinite(tsSec) || tsSec <= 0) return null;
    const ts = tsSec * 1000;
    let bytes;
    try {
      bytes = base64UrlDecodeBytes(parts[1]);
    } catch {
      return null;
    }
    const wordLog = {};
    const list = baseWords || [];
    for (let i = 0; i < list.length; i++) {
      const byteIdx = i >>> 2;
      if (byteIdx >= bytes.length) break;
      const code = (bytes[byteIdx] >>> ((i & 3) * 2)) & 3;
      if (code === 1) wordLog[list[i].word] = { s: "weak", ts };
      else if (code === 2) wordLog[list[i].word] = { s: "mastered", ts };
    }
    return wordLog;
  }

  const CODEC = {
    sha256HexSync,
    deriveRoomId,
    mergeWordLogs,
    mergeCustomWords,
    encodeCompactV2,
    decodeCompactV2,
    encodeQrSnapshot,
    decodeQrSnapshot
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = CODEC;
  }
  root.CET6_SYNC_CODEC = CODEC;

  if (typeof document === "undefined") return;

  // -------------------------------------------------------------------
  // Browser App State
  // -------------------------------------------------------------------
  const BASE_DATA = root.CET6_DATA || { VOCAB_DATA: [], MY_VOCAB_STORIES: [], JUNE26_VOCAB_STORIES: [] };

  let state = {
    roomPassphrase: "",
    wordLog: {},
    customWords: [],
    theme: "dark",
    updatedAt: 0
  };

  let ui = {
    mode: "flashcard",
    catFilter: "all",
    statusFilter: "all",
    search: "",
    weakFirst: false,
    shuffledOrder: null,
    cardIndex: 0,
    flipped: false,
    expandAll: false,
    storySeries: "my",
    storyIndex: 0,
    quiz: null,
    deviceId: Math.random().toString(36).slice(2, 10)
  };

  const syncRuntime = {
    roomId: "",
    engineA: null, // null=unprobed, true=available, false=unavailable
    engineATimer: null,
    engineAPushTimer: null,
    sse: null,
    ntfyPollTimer: null,
    ntfyPushTimer: null,
    lastNtfyPollAt: 0,
    lastPushedSignature: "",
    connectedVia: "local"
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state.roomPassphrase = typeof parsed.roomPassphrase === "string" ? parsed.roomPassphrase : "";
          state.wordLog = parsed.wordLog && typeof parsed.wordLog === "object" ? parsed.wordLog : {};
          state.customWords = Array.isArray(parsed.customWords) ? parsed.customWords : [];
          state.theme = parsed.theme === "light" ? "light" : "dark";
          state.updatedAt = Number(parsed.updatedAt) || 0;
        }
      }
    } catch {
      // ignore storage failure
    }
  }

  function saveLocalState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota
    }
  }

  function getAllWords() {
    const combined = [...BASE_DATA.VOCAB_DATA];
    const seen = new Set(combined.map((x) => x.word.toLowerCase()));
    for (const cw of state.customWords || []) {
      if (cw && cw.word && !seen.has(cw.word.toLowerCase())) {
        seen.add(cw.word.toLowerCase());
        combined.push(cw);
      }
    }
    return combined;
  }

  function getWordStatus(word) {
    const e = state.wordLog[word];
    return e && (e.s === "mastered" || e.s === "weak") ? e.s : "none";
  }

  function setWordStatus(word, status) {
    const now = Date.now();
    const prev = state.wordLog[word];
    const nextTs = prev && prev.ts >= now ? prev.ts + 1 : now;
    state.wordLog[word] = { s: status, ts: nextTs };
    state.updatedAt = nextTs;
    saveLocalState();
    scheduleSyncPush();
    renderStatsAndCategories();
  }

  // -------------------------------------------------------------------
  // Countdown & Summary
  // -------------------------------------------------------------------
  function updateCountdown() {
    const el = $("countdownText");
    if (!el) return;
    const diff = EXAM_TARGET_MS - Date.now();
    if (diff <= 0) {
      el.textContent = "考试进行中 / 已开考 · 加油冲刺！";
      return;
    }
    const days = Math.floor(diff / 86400000);
    const hrs = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    el.textContent = `距 12/12 15:00 · ${days}天 ${hrs}时 ${mins}分`;
  }

  function renderStatsAndCategories() {
    const all = getAllWords();
    let mastered = 0;
    let weak = 0;
    const catCounts = {
      "我的生词本": 0,
      "26年6月真题": 0,
      "逻辑与态度": 0,
      "学术与社会": 0,
      "熟词僻义": 0,
      "写译升级": 0
    };
    for (const item of all) {
      const s = getWordStatus(item.word);
      if (s === "mastered") mastered++;
      else if (s === "weak") weak++;
      if (catCounts[item.cat] !== undefined) catCounts[item.cat]++;
      else catCounts[item.cat] = 1;
    }
    $("progressSummary").textContent = `总词数 ${all.length} · 已掌握 ${mastered} · 生疏 ${weak}`;

    const sel = $("catFilter");
    const prevVal = sel.value || ui.catFilter;
    const cats = [
      ["all", `全部词库 (${all.length})`],
      ["我的生词本", `我的生词本 (${catCounts["我的生词本"]})`],
      ["26年6月真题", `26年6月真题 (${catCounts["26年6月真题"]})`],
      ["逻辑与态度", `逻辑与态度 (${catCounts["逻辑与态度"]})`],
      ["学术与社会", `学术与社会 (${catCounts["学术与社会"]})`],
      ["熟词僻义", `熟词僻义 (${catCounts["熟词僻义"]})`],
      ["写译升级", `写译升级 (${catCounts["写译升级"]})`]
    ];
    sel.innerHTML = cats.map(([val, label]) => `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`).join("");
    sel.value = cats.some(([v]) => v === prevVal) ? prevVal : "all";
  }

  // -------------------------------------------------------------------
  // Filtered Deck
  // -------------------------------------------------------------------
  function getFilteredWords() {
    const all = getAllWords();
    const q = ui.search.trim().toLowerCase();
    let list = all.filter((item) => {
      if (ui.catFilter !== "all" && item.cat !== ui.catFilter) return false;
      const st = getWordStatus(item.word);
      if (ui.statusFilter === "mastered" && st !== "mastered") return false;
      if (ui.statusFilter === "weak" && st !== "weak") return false;
      if (ui.statusFilter === "none" && st !== "none") return false;
      if (ui.statusFilter === "unmastered" && st === "mastered") return false;
      if (q) {
        const hay = `${item.word} ${item.mean} ${item.tip} ${item.root} ${item.syn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (ui.shuffledOrder && ui.shuffledOrder.length) {
      const rank = new Map(ui.shuffledOrder.map((w, i) => [w, i]));
      list.sort((a, b) => (rank.get(a.word) ?? 9999) - (rank.get(b.word) ?? 9999));
    }

    if (ui.weakFirst) {
      const weight = (w) => {
        const s = getWordStatus(w);
        return s === "weak" ? 0 : s === "none" ? 1 : 2;
      };
      list = [...list].sort((a, b) => weight(a.word) - weight(b.word));
    }
    return list;
  }

  // -------------------------------------------------------------------
  // Speech Synthesis
  // -------------------------------------------------------------------
  function speakText(text) {
    if (!text) return;
    if (typeof window.speechSynthesis === "undefined") {
      showToast("当前浏览器不支持语音朗读");
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.94;
      window.speechSynthesis.speak(u);
    } catch {
      showToast("语音朗读初始化失败");
    }
  }

  // -------------------------------------------------------------------
  // Render Flashcard
  // -------------------------------------------------------------------
  function renderFlashcard() {
    const list = getFilteredWords();
    if (list.length === 0) {
      $("deckCounter").textContent = "0 / 0";
      $("cardProgressFill").style.width = "0%";
      $("fcWord").textContent = "当前筛选无匹配单词";
      $("fcIpa").textContent = "请切换筛选条件或清空搜索";
      $("fcPos").textContent = "—";
      $("fcCat").textContent = "—";
      $("fcStateBadge").textContent = "—";
      $("fcStateBadge").className = "state-badge";
      $("fcFrontPrompt").classList.add("hidden");
      $("fcDetails").classList.add("hidden");
      return;
    }
    if (ui.cardIndex >= list.length) ui.cardIndex = 0;
    if (ui.cardIndex < 0) ui.cardIndex = list.length - 1;
    const item = list[ui.cardIndex];
    const st = getWordStatus(item.word);

    $("deckCounter").textContent = `${ui.cardIndex + 1} / ${list.length}`;
    $("cardProgressFill").style.width = `${Math.round(((ui.cardIndex + 1) / list.length) * 100)}%`;

    $("fcWord").textContent = item.word;
    $("fcIpa").textContent = item.ipa;
    $("fcPos").textContent = item.pos;
    $("fcCat").textContent = item.cat;

    const badge = $("fcStateBadge");
    badge.className = "state-badge" + (st === "mastered" ? " is-mastered" : st === "weak" ? " is-weak" : "");
    badge.textContent = st === "mastered" ? "✓ 已掌握" : st === "weak" ? "⚠ 生疏" : "未标记";

    if (ui.flipped) {
      $("fcFrontPrompt").classList.add("hidden");
      $("fcDetails").classList.remove("hidden");
      $("fcMean").textContent = item.mean;
      $("fcTip").textContent = "考点提示：" + item.tip;
      $("fcHook").textContent = item.hook;
      $("fcScene").textContent = item.scene;
      $("fcRoot").textContent = item.root;
      $("fcSyn").textContent = item.syn;
      $("fcConfuse").textContent = item.confuse;
      $("fcEx").textContent = item.ex;
      $("fcCn").textContent = item.cn;
    } else {
      $("fcFrontPrompt").classList.remove("hidden");
      $("fcDetails").classList.add("hidden");
    }
  }

  // -------------------------------------------------------------------
  // Render Word List
  // -------------------------------------------------------------------
  function renderWordList() {
    const list = getFilteredWords();
    $("listCountText").textContent = `共匹配 ${list.length} 词`;
    const box = $("wordListContainer");
    if (list.length === 0) {
      box.innerHTML = `<div class="word-row"><p class="muted-text">没有匹配的词汇，请调整筛选条件。</p></div>`;
      return;
    }
    box.innerHTML = list.map((item) => {
      const st = getWordStatus(item.word);
      const stBadge = st === "mastered"
        ? `<span class="state-badge is-mastered">✓ 已掌握</span>`
        : st === "weak"
          ? `<span class="state-badge is-weak">⚠ 生疏</span>`
          : `<span class="state-badge">未标记</span>`;
      return `
        <article class="word-row" data-word="${escapeHtml(item.word)}">
          <div class="word-row-top">
            <div class="word-row-main" data-action="toggle-extra">
              <div class="word-row-title">
                <strong>${escapeHtml(item.word)}</strong>
                <span class="muted-text">${escapeHtml(item.ipa)}</span>
                <span class="pos-badge">${escapeHtml(item.pos)}</span>
                <span class="cat-badge">${escapeHtml(item.cat)}</span>
                ${stBadge}
              </div>
              <p class="word-row-mean">${escapeHtml(item.mean)}</p>
            </div>
            <div class="word-row-actions">
              <button type="button" class="btn-mini" data-action="speak" title="朗读">🔊</button>
              <button type="button" class="btn-mini btn-weak" data-action="weak">生疏</button>
              <button type="button" class="btn-mini btn-mastered" data-action="mastered">掌握</button>
            </div>
          </div>
          <div class="word-row-extra ${ui.expandAll ? "" : "hidden"}">
            <div><strong>考点：</strong>${escapeHtml(item.tip)}</div>
            <div><strong>助记：</strong>${escapeHtml(item.hook)} · ${escapeHtml(item.scene)}</div>
            <div><strong>词根：</strong>${escapeHtml(item.root)}</div>
            <div><strong>近义 / 易混：</strong>${escapeHtml(item.syn)} ｜ ${escapeHtml(item.confuse)}</div>
            <div><strong>例句：</strong>${escapeHtml(item.ex)}<br/><span class="muted-text">${escapeHtml(item.cn)}</span></div>
          </div>
        </article>
      `;
    }).join("");
  }

  // -------------------------------------------------------------------
  // Quiz Mode (POS-aware distractor matching)
  // -------------------------------------------------------------------
  function primaryPos(posStr) {
    const m = /\b(n|v|adj|adv|conj|prep)\./.exec(String(posStr || ""));
    return m ? m[1] + "." : String(posStr || "").trim();
  }

  function shuffleArr(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function startQuiz() {
    const scope = $("quizScopeSelect").value;
    const dir = $("quizDirSelect").value;
    const count = Number($("quizLenSelect").value) || 10;
    const all = getAllWords();

    let pool = scope === "all" ? all : getFilteredWords();
    if (scope === "weak") {
      pool = all.filter((w) => getWordStatus(w.word) !== "mastered");
      if (pool.length < 4) pool = all;
    }
    if (pool.length < 4) pool = all;

    const chosen = shuffleArr(pool).slice(0, Math.min(count, pool.length));
    const questions = chosen.map((target) => {
      const targetPos = primaryPos(target.pos);
      const samePosPool = all.filter((x) => x.word !== target.word && primaryPos(x.pos) === targetPos);
      const otherPool = all.filter((x) => x.word !== target.word && primaryPos(x.pos) !== targetPos);
      const distractors = [...shuffleArr(samePosPool), ...shuffleArr(otherPool)].slice(0, 3);
      const qDir = dir === "mixed" ? (Math.random() < 0.5 ? "en2cn" : "cn2en") : dir;
      const options = shuffleArr([target, ...distractors]);
      return { target, options, qDir, answered: null };
    });

    ui.quiz = { questions, index: 0, correct: 0 };
    renderQuiz();
  }

  function renderQuiz() {
    const qz = ui.quiz;
    const area = $("quizQuestionArea");
    if (!qz) {
      $("quizIndexText").textContent = "准备就绪";
      $("quizScoreText").textContent = "得分 0 / 0";
      return;
    }

    if (qz.index >= qz.questions.length) {
      const pct = Math.round((qz.correct / qz.questions.length) * 100);
      $("quizIndexText").textContent = `已完成 ${qz.questions.length} 题`;
      $("quizScoreText").textContent = `得分 ${qz.correct} / ${qz.questions.length} (${pct}%)`;
      area.innerHTML = `
        <div class="quiz-stem">测验完成 · 正确率 ${pct}%</div>
        <p class="muted-text">错题已自动标记为「生疏」并同步；建议切换到闪卡的「仅生疏」筛选再过一遍！</p>
        <div style="margin-top:12px;">
          <button id="quizRetryBtn" type="button" class="btn btn-primary">再来一轮</button>
        </div>
      `;
      $("quizRetryBtn").onclick = startQuiz;
      return;
    }

    const q = qz.questions[qz.index];
    $("quizIndexText").textContent = `第 ${qz.index + 1} / ${qz.questions.length} 题`;
    $("quizScoreText").textContent = `得分 ${qz.correct} / ${qz.questions.length}`;

    const stemText = q.qDir === "en2cn" ? q.target.word : q.target.mean;
    const subText = q.qDir === "en2cn"
      ? `${q.target.ipa} · ${q.target.pos} · ${q.target.cat}`
      : `选出对应英文单词 (${q.target.pos})`;

    area.innerHTML = `
      <div class="quiz-stem">${escapeHtml(stemText)}</div>
      <div class="muted-text">${escapeHtml(subText)}</div>
      <div class="quiz-options">
        ${q.options.map((opt, idx) => {
          let cls = "quiz-opt-btn";
          if (q.answered !== null) {
            if (opt.word === q.target.word) cls += " opt-correct";
            else if (idx === q.answered) cls += " opt-wrong";
          }
          const label = q.qDir === "en2cn" ? opt.mean : `${opt.word} ${opt.ipa}`;
          return `<button type="button" class="${cls}" data-qopt="${idx}" ${q.answered !== null ? "disabled" : ""}>${escapeHtml(label)}</button>`;
        }).join("")}
      </div>
      ${q.answered !== null ? `
        <div class="quiz-feedback">
          <div><strong>${q.options[q.answered].word === q.target.word ? "✓ 回答正确！" : "✕ 已自动标记为生疏"}</strong> · ${escapeHtml(q.target.word)} ${escapeHtml(q.target.mean)}</div>
          <div class="muted-text" style="margin-top:4px;">考点：${escapeHtml(q.target.tip)} ｜ 易混：${escapeHtml(q.target.confuse)}</div>
          <div style="margin-top:10px;">
            <button id="quizNextBtn" type="button" class="btn btn-primary">${qz.index + 1 >= qz.questions.length ? "查看结果" : "下一题 →"}</button>
          </div>
        </div>
      ` : ""}
    `;

    area.querySelectorAll("[data-qopt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (q.answered !== null) return;
        const idx = Number(btn.getAttribute("data-qopt"));
        q.answered = idx;
        const isCorrect = q.options[idx].word === q.target.word;
        if (isCorrect) {
          qz.correct++;
          if ($("quizAutoMaster").checked) {
            setWordStatus(q.target.word, "mastered");
          }
        } else {
          setWordStatus(q.target.word, "weak");
        }
        renderQuiz();
      });
    });

    const nextBtn = $("quizNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        qz.index++;
        renderQuiz();
      });
    }
  }

  // -------------------------------------------------------------------
  // Story Theater
  // -------------------------------------------------------------------
  function renderStoryTheater() {
    const stories = ui.storySeries === "my" ? BASE_DATA.MY_VOCAB_STORIES : BASE_DATA.JUNE26_VOCAB_STORIES;
    $("seriesMyBtn").classList.toggle("active", ui.storySeries === "my");
    $("seriesJuneBtn").classList.toggle("active", ui.storySeries === "june26");

    if (!stories || stories.length === 0) return;
    if (ui.storyIndex >= stories.length) ui.storyIndex = 0;

    $("storyChapterStrip").innerHTML = stories.map((st, idx) =>
      `<button type="button" class="chap-btn ${idx === ui.storyIndex ? "active" : ""}" data-chap="${idx}">${idx + 1}. ${escapeHtml(st.theme)}</button>`
    ).join("");

    $("storyChapterStrip").querySelectorAll("[data-chap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.storyIndex = Number(btn.getAttribute("data-chap"));
        $("storyInspector").classList.add("hidden");
        renderStoryTheater();
      });
    });

    const st = stories[ui.storyIndex];
    $("storyTitle").textContent = st.title;
    $("storyTheme").textContent = st.theme;

    const masteredCount = st.words.filter((w) => getWordStatus(w) === "mastered").length;
    $("storyStat").textContent = `${masteredCount}/${st.words.length} 已掌握`;

    const rendered = escapeHtml(st.text).replace(/\{\{([a-zA-Z-]+)\}\}/g, (_, word) => {
      const status = getWordStatus(word);
      const cls = status === "mastered" ? "chip-mastered" : status === "weak" ? "chip-weak" : "";
      return `<button type="button" class="story-word-chip ${cls}" data-story-word="${escapeHtml(word)}">${escapeHtml(word)}</button>`;
    });
    $("storyBody").innerHTML = rendered;

    $("storyBody").querySelectorAll("[data-story-word]").forEach((chip) => {
      chip.addEventListener("click", () => openStoryInspector(chip.getAttribute("data-story-word")));
    });
  }

  function openStoryInspector(word) {
    const item = getAllWords().find((x) => x.word.toLowerCase() === String(word).toLowerCase());
    if (!item) return;
    const insp = $("storyInspector");
    insp.classList.remove("hidden");
    $("inspWord").textContent = item.word;
    $("inspIpa").textContent = item.ipa;
    $("inspPos").textContent = item.pos;
    $("inspMean").textContent = item.mean;
    $("inspTip").textContent = "考点：" + item.tip;
    $("inspHook").textContent = "助记：" + item.hook + " · " + item.scene;
    $("inspEx").textContent = item.ex;
    $("inspCn").textContent = item.cn;

    $("inspSpeakBtn").onclick = () => speakText(item.word);
    $("inspWeakBtn").onclick = () => {
      setWordStatus(item.word, "weak");
      renderStoryTheater();
      showToast(`已标记 ${item.word} 为生疏`);
    };
    $("inspMasterBtn").onclick = () => {
      setWordStatus(item.word, "mastered");
      renderStoryTheater();
      showToast(`已标记 ${item.word} 为掌握`);
    };
  }

  // -------------------------------------------------------------------
  // View Switch & Active Refresh
  // -------------------------------------------------------------------
  function renderActiveView() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const m = btn.getAttribute("data-mode");
      const active = m === ui.mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".view-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `view-${ui.mode}`);
    });

    $("filterBar").classList.toggle("hidden", ui.mode === "story");

    if (ui.mode === "flashcard") renderFlashcard();
    else if (ui.mode === "list") renderWordList();
    else if (ui.mode === "quiz") renderQuiz();
    else if (ui.mode === "story") renderStoryTheater();
  }

  // -------------------------------------------------------------------
  // Dual-Engine LWW Sync Engine (Engine A: /api/sync + Engine B: ntfy.sh)
  // -------------------------------------------------------------------
  function applyRemoteState(incomingLog, incomingCustom) {
    const r1 = mergeWordLogs(state.wordLog, incomingLog || {});
    const r2 = mergeCustomWords(state.customWords, incomingCustom || []);
    if (r1.changed || r2.changed) {
      state.wordLog = r1.merged;
      state.customWords = r2.merged;
      state.updatedAt = Date.now();
      saveLocalState();
      renderStatsAndCategories();
      renderActiveView();
      updateSyncUi();
      return true;
    }
    return false;
  }

  function currentPayloadSignature() {
    return encodeCompactV2(state.wordLog, state.customWords, BASE_DATA.VOCAB_DATA);
  }

  function updateSyncUi() {
    const dot = $("syncDot");
    const btnLabel = $("syncBtnLabel");
    const banner = $("syncBanner");
    const bannerText = $("syncBannerText");
    const modalStatus = $("modalSyncEngineStatus");
    const modalHint = $("modalRoomIdHint");
    const qrSec = $("qrSection");

    if (!syncRuntime.roomId) {
      dot.className = "status-dot dot-local";
      btnLabel.textContent = "📱 手机扫码同步";
      banner.classList.add("hidden");
      modalStatus.textContent = "未连接房间（仅本机存储）";
      modalHint.textContent = "";
      qrSec.classList.add("hidden");
      return;
    }

    const modeDesc = syncRuntime.engineA === true
      ? "实时双端互联（同域 /api/sync + ntfy 备用）"
      : syncRuntime.connectedVia === "sse"
        ? "实时双端互联（ntfy.sh SSE 直连）"
        : "双端互联已就绪（ntfy.sh 轮询通道）";

    dot.className = syncRuntime.connectedVia === "sse" || syncRuntime.engineA === true
      ? "status-dot dot-live"
      : "status-dot dot-connecting";
    btnLabel.textContent = "已互联 · 扫码";
    banner.classList.remove("hidden");
    bannerText.textContent = `🔗 同步房间 [${state.roomPassphrase}] · ${modeDesc}`;
    modalStatus.textContent = modeDesc;
    modalHint.textContent = `房间 ID: ${syncRuntime.roomId}`;
    qrSec.classList.remove("hidden");
    renderQrCanvas();
  }

  function buildShareUrl() {
    const base = window.location.href.split("#")[0];
    const snap = encodeQrSnapshot(state.wordLog, BASE_DATA.VOCAB_DATA);
    let hash = `#sync=${encodeURIComponent(state.roomPassphrase)}`;
    if (snap) hash += `&d=${encodeURIComponent(snap)}`;
    return base + hash;
  }

  function renderQrCanvas() {
    const canvas = $("qrCanvas");
    if (!canvas || !root.CET6_QR || !state.roomPassphrase) return;
    try {
      root.CET6_QR.renderQRToCanvas(canvas, buildShareUrl(), { size: 220, margin: 4 });
    } catch {
      // Fallback without snapshot if passphrase is unusually long
      root.CET6_QR.renderQRToCanvas(
        canvas,
        window.location.href.split("#")[0] + `#sync=${encodeURIComponent(state.roomPassphrase)}`,
        { size: 220, margin: 4 }
      );
    }
  }

  async function pullEngineA() {
    if (!syncRuntime.roomId || syncRuntime.engineA === false) return false;
    try {
      const url = new URL(`api/sync?room=${encodeURIComponent(syncRuntime.roomId)}`, window.location.href);
      const res = await fetch(url.toString(), { cache: "no-store" });
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !ct.includes("application/json")) {
        syncRuntime.engineA = false;
        return false;
      }
      const data = await res.json();
      if (!data || !data.ok) {
        if (res.status === 503 || res.status === 404) syncRuntime.engineA = false;
        return false;
      }
      syncRuntime.engineA = true;
      applyRemoteState(data.wordLog, data.customWords);
      return true;
    } catch {
      if (syncRuntime.engineA === null) syncRuntime.engineA = false;
      return false;
    }
  }

  async function pushEngineA() {
    if (!syncRuntime.roomId || syncRuntime.engineA !== true) return;
    try {
      const url = new URL("api/sync", window.location.href);
      const res = await fetch(url.toString(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          room: syncRuntime.roomId,
          updatedAt: state.updatedAt || Date.now(),
          wordLog: state.wordLog,
          customWords: state.customWords
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) applyRemoteState(data.wordLog, data.customWords);
      }
    } catch {
      // ignore transient error
    }
  }

  async function pullNtfy(force) {
    if (!syncRuntime.roomId) return;
    const now = Date.now();
    if (!force && now - syncRuntime.lastNtfyPollAt < 18000) return;
    syncRuntime.lastNtfyPollAt = now;
    try {
      const res = await fetch(`${NTFY_BASE}/${syncRuntime.roomId}/json?poll=1&since=all`, { cache: "no-store" });
      if (!res.ok) return;
      const text = await res.text();
      if (!text) return;
      let mergedAny = false;
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
          const evt = JSON.parse(line);
          if (evt && evt.event === "message" && evt.message) {
            const decoded = decodeCompactV2(evt.message, BASE_DATA.VOCAB_DATA);
            if (decoded && applyRemoteState(decoded.wordLog, decoded.customWords)) {
              mergedAny = true;
            }
          }
        } catch {
          // ignore malformed line
        }
      }
      if (mergedAny) updateSyncUi();
    } catch {
      // ignore offline
    }
  }

  async function pushNtfy() {
    if (!syncRuntime.roomId) return;
    const sig = currentPayloadSignature();
    if (sig === syncRuntime.lastPushedSignature) return;
    try {
      const res = await fetch(`${NTFY_BASE}/${syncRuntime.roomId}`, {
        method: "POST",
        body: sig
      });
      if (res.ok) {
        syncRuntime.lastPushedSignature = sig;
      }
    } catch {
      // ignore offline
    }
  }

  function scheduleSyncPush() {
    if (!syncRuntime.roomId) return;
    if (!$("syncModal").classList.contains("hidden")) {
      renderQrCanvas();
    }
    if (syncRuntime.engineA === true) {
      clearTimeout(syncRuntime.engineAPushTimer);
      syncRuntime.engineAPushTimer = setTimeout(pushEngineA, 120);
    }
    clearTimeout(syncRuntime.ntfyPushTimer);
    const ntfyDelay = syncRuntime.engineA === true ? 1500 : 850;
    syncRuntime.ntfyPushTimer = setTimeout(pushNtfy, ntfyDelay);
  }

  function disconnectSync() {
    clearInterval(syncRuntime.engineATimer);
    clearInterval(syncRuntime.ntfyPollTimer);
    clearTimeout(syncRuntime.engineAPushTimer);
    clearTimeout(syncRuntime.ntfyPushTimer);
    if (syncRuntime.sse) {
      try { syncRuntime.sse.close(); } catch {}
      syncRuntime.sse = null;
    }
    syncRuntime.roomId = "";
    syncRuntime.engineA = null;
    syncRuntime.connectedVia = "local";
    syncRuntime.lastPushedSignature = "";
  }

  async function startSyncForPassphrase(passphrase, hasNewerSnapshot) {
    const clean = String(passphrase || "").trim();
    if (!clean) return;
    disconnectSync();
    state.roomPassphrase = clean;
    saveLocalState();

    const roomId = deriveRoomId(clean);
    syncRuntime.roomId = roomId;
    syncRuntime.connectedVia = "ntfy-poll";
    updateSyncUi();

    // Probe Engine A (/api/sync) if on http/https
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      const okA = await pullEngineA();
      if (okA) {
        syncRuntime.engineATimer = setInterval(pullEngineA, 2200);
        if (Object.keys(state.wordLog).length > 0 || hasNewerSnapshot) {
          pushEngineA();
        }
      }
    }

    // Connect Engine B (ntfy.sh SSE + smart catch-up poll)
    await pullNtfy(true);
    if (typeof EventSource !== "undefined") {
      try {
        const es = new EventSource(`${NTFY_BASE}/${roomId}/sse`);
        syncRuntime.sse = es;
        es.onopen = () => {
          syncRuntime.connectedVia = "sse";
          updateSyncUi();
        };
        es.onmessage = (msgEvent) => {
          try {
            const evt = JSON.parse(msgEvent.data);
            if (evt && evt.event === "message" && evt.message) {
              const decoded = decodeCompactV2(evt.message, BASE_DATA.VOCAB_DATA);
              if (decoded) applyRemoteState(decoded.wordLog, decoded.customWords);
            }
          } catch {
            // ignore keepalive
          }
        };
        es.onerror = () => {
          if (syncRuntime.connectedVia === "sse") {
            syncRuntime.connectedVia = "ntfy-poll";
            updateSyncUi();
          }
        };
      } catch {
        // SSE unsupported
      }
    }

    // Fallback poll every 35s only when SSE isn't active & Engine A isn't active
    syncRuntime.ntfyPollTimer = setInterval(() => {
      if (syncRuntime.engineA !== true && syncRuntime.connectedVia !== "sse") {
        pullNtfy(false);
      }
    }, 35000);

    // Push local progress if we have studied words or arrived with a QR snapshot
    if (Object.keys(state.wordLog).length > 0 || state.customWords.length > 0 || hasNewerSnapshot) {
      await pushNtfy();
    }
    updateSyncUi();
  }

  async function manualForceSync() {
    if (!syncRuntime.roomId) return;
    showToast("正在双向同步...");
    if (syncRuntime.engineA === true) {
      await pullEngineA();
      await pushEngineA();
    }
    await pullNtfy(true);
    syncRuntime.lastPushedSignature = "";
    await pushNtfy();
    showToast("已完成双向同步");
  }

  function applyHashSyncParams() {
    const rawHash = window.location.hash || "";
    if (!rawHash.includes("sync=")) return;
    const params = new URLSearchParams(rawHash.slice(1));
    const pass = params.get("sync");
    const snap = params.get("d");
    let snapApplied = false;
    if (snap) {
      const decodedSnap = decodeQrSnapshot(snap, BASE_DATA.VOCAB_DATA);
      if (decodedSnap) {
        snapApplied = applyRemoteState(decodedSnap, []);
      }
    }
    if (pass && pass.trim()) {
      $("roomPassInput").value = pass.trim();
      startSyncForPassphrase(pass.trim(), snapApplied);
      showToast(snapApplied ? "已扫码导入进度并开启双端同步" : `已加入同步房间：${pass.trim()}`);
      try {
        history.replaceState(null, "", window.location.pathname + window.location.search + `#sync=${encodeURIComponent(pass.trim())}`);
      } catch {
        // ignore
      }
    }
  }

  // -------------------------------------------------------------------
  // Theme, Backup, Add Custom Word
  // -------------------------------------------------------------------
  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", state.theme === "light" ? "#f6f3ec" : "#0e1116");
    saveLocalState();
  }

  function exportJson() {
    const payload = {
      app: "cet6-sprint-hub",
      exportedAt: new Date().toISOString(),
      roomPassphrase: state.roomPassphrase,
      wordLog: state.wordLog,
      customWords: state.customWords
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `cet6-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast("已导出进度 JSON");
  }

  function handleImportJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const changed = applyRemoteState(parsed.wordLog || {}, parsed.customWords || []);
        if (parsed.roomPassphrase && !state.roomPassphrase) {
          startSyncForPassphrase(parsed.roomPassphrase, changed);
        } else if (changed) {
          scheduleSyncPush();
        }
        showToast("已合并导入 JSON 进度与词库");
      } catch {
        showToast("JSON 格式无效，导入失败");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function handleAddWord(e) {
    e.preventDefault();
    const word = $("nwWord").value.trim().replace(/'/g, "’");
    const ipa = ($("nwIpa").value.trim() || "/—/").replace(/'/g, "’");
    const pos = $("nwPos").value;
    const rawMean = $("nwMean").value.trim().replace(/'/g, "’");
    const mean = /^(n|v|adj|adv)\./.test(rawMean) ? rawMean : `${pos} ${rawMean}`;
    const tip = ($("nwTip").value.trim() || "个人追加六级冲刺生词").replace(/'/g, "’");
    const ex = ($("nwEx").value.trim() || `Keep reviewing ${word} before the exam.`).replace(/'/g, "’");
    const cn = ($("nwCn").value.trim() || `考前坚持复习 ${word}。`).replace(/'/g, "’");

    if (!word || !rawMean) return;
    const exists = getAllWords().some((x) => x.word.toLowerCase() === word.toLowerCase());
    if (exists) {
      $("addWordMsg").textContent = `“${word}”已在词库中，无需重复添加`;
      return;
    }

    const newItem = {
      word,
      ipa,
      pos,
      cat: "我的生词本",
      mean,
      tip,
      syn: `${pos} —`,
      hook: "个人手录记忆词",
      scene: "考前重点补漏卡片",
      root: `${pos} ${word}`,
      confuse: `${pos} —`,
      ex,
      cn,
      ts: Date.now()
    };
    state.customWords.push(newItem);
    state.updatedAt = Date.now();
    saveLocalState();
    scheduleSyncPush();
    renderStatsAndCategories();
    renderActiveView();
    $("addWordForm").reset();
    $("addWordMsg").textContent = `已查重并追加「${word}」到我的生词本！`;
    showToast(`已添加新词 ${word}`);
  }

  // -------------------------------------------------------------------
  // Events & Boot
  // -------------------------------------------------------------------
  function bindEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.mode = btn.getAttribute("data-mode");
        renderActiveView();
      });
    });

    // Filters
    $("catFilter").addEventListener("change", (e) => {
      ui.catFilter = e.target.value;
      ui.cardIndex = 0;
      ui.flipped = false;
      renderActiveView();
    });
    $("statusFilter").addEventListener("change", (e) => {
      ui.statusFilter = e.target.value;
      ui.cardIndex = 0;
      ui.flipped = false;
      renderActiveView();
    });
    $("searchInput").addEventListener("input", (e) => {
      ui.search = e.target.value;
      ui.cardIndex = 0;
      ui.flipped = false;
      renderActiveView();
    });
    $("weakFirstBtn").addEventListener("click", () => {
      ui.weakFirst = !ui.weakFirst;
      $("weakFirstBtn").classList.toggle("active", ui.weakFirst);
      ui.cardIndex = 0;
      renderActiveView();
    });
    $("shuffleBtn").addEventListener("click", () => {
      if (ui.shuffledOrder) {
        ui.shuffledOrder = null;
        $("shuffleBtn").classList.remove("active");
      } else {
        ui.shuffledOrder = shuffleArr(getAllWords().map((w) => w.word));
        $("shuffleBtn").classList.add("active");
      }
      ui.cardIndex = 0;
      ui.flipped = false;
      renderActiveView();
    });

    // Flashcard
    $("flashcardBox").addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      ui.flipped = !ui.flipped;
      renderFlashcard();
    });
    $("fcSpeakBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const list = getFilteredWords();
      if (list[ui.cardIndex]) speakText(list[ui.cardIndex].word);
    });
    $("fcSpeakExBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const list = getFilteredWords();
      if (list[ui.cardIndex]) speakText(list[ui.cardIndex].ex);
    });
    $("prevCardBtn").addEventListener("click", () => {
      ui.cardIndex--;
      ui.flipped = false;
      renderFlashcard();
    });
    $("nextCardBtn").addEventListener("click", () => {
      ui.cardIndex++;
      ui.flipped = false;
      renderFlashcard();
    });
    $("markWeakBtn").addEventListener("click", () => {
      const list = getFilteredWords();
      if (!list[ui.cardIndex]) return;
      const w = list[ui.cardIndex].word;
      setWordStatus(w, "weak");
      ui.cardIndex++;
      ui.flipped = false;
      renderFlashcard();
    });
    $("markMasteredBtn").addEventListener("click", () => {
      const list = getFilteredWords();
      if (!list[ui.cardIndex]) return;
      const w = list[ui.cardIndex].word;
      setWordStatus(w, "mastered");
      ui.cardIndex++;
      ui.flipped = false;
      renderFlashcard();
    });

    // Keyboard shortcuts on Flashcard
    document.addEventListener("keydown", (e) => {
      if (ui.mode !== "flashcard") return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      if (!$("syncModal").classList.contains("hidden") || !$("dataModal").classList.contains("hidden")) return;
      if (e.code === "Space") {
        e.preventDefault();
        ui.flipped = !ui.flipped;
        renderFlashcard();
      } else if (e.key === "1") {
        $("markWeakBtn").click();
      } else if (e.key === "2") {
        $("markMasteredBtn").click();
      } else if (e.key === "ArrowLeft") {
        $("prevCardBtn").click();
      } else if (e.key === "ArrowRight") {
        $("nextCardBtn").click();
      }
    });

    // Word list delegation
    $("expandAllBtn").addEventListener("click", () => {
      ui.expandAll = !ui.expandAll;
      renderWordList();
    });
    $("wordListContainer").addEventListener("click", (e) => {
      const row = e.target.closest(".word-row");
      if (!row) return;
      const word = row.getAttribute("data-word");
      const actEl = e.target.closest("[data-action]");
      if (!actEl) return;
      const action = actEl.getAttribute("data-action");
      if (action === "toggle-extra") {
        row.querySelector(".word-row-extra").classList.toggle("hidden");
      } else if (action === "speak") {
        speakText(word);
      } else if (action === "weak") {
        setWordStatus(word, "weak");
        renderWordList();
      } else if (action === "mastered") {
        setWordStatus(word, "mastered");
        renderWordList();
      }
    });

    // Quiz
    $("startQuizBtn").addEventListener("click", startQuiz);

    // Stories
    $("seriesMyBtn").addEventListener("click", () => {
      ui.storySeries = "my";
      ui.storyIndex = 0;
      $("storyInspector").classList.add("hidden");
      renderStoryTheater();
    });
    $("seriesJuneBtn").addEventListener("click", () => {
      ui.storySeries = "june26";
      ui.storyIndex = 0;
      $("storyInspector").classList.add("hidden");
      renderStoryTheater();
    });
    $("inspCloseBtn").addEventListener("click", () => $("storyInspector").classList.add("hidden"));

    // Theme
    $("themeBtn").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    // Sync Modal
    $("syncBtn").addEventListener("click", () => {
      $("roomPassInput").value = state.roomPassphrase || "";
      updateSyncUi();
      $("syncModal").classList.remove("hidden");
    });
    $("closeSyncModal").addEventListener("click", () => $("syncModal").classList.add("hidden"));
    $("syncModal").addEventListener("click", (e) => {
      if (e.target === $("syncModal")) $("syncModal").classList.add("hidden");
    });
    $("genPassBtn").addEventListener("click", () => {
      const code = "cet6-" + Math.random().toString(36).slice(2, 7);
      $("roomPassInput").value = code;
    });
    $("joinRoomBtn").addEventListener("click", () => {
      const pass = $("roomPassInput").value.trim();
      if (!pass || pass.length < 3) {
        showToast("请输入至少 3 个字符的口令");
        return;
      }
      startSyncForPassphrase(pass, false);
      showToast(`已进入双端同步房间：${pass}`);
    });
    $("copySyncLinkBtn").addEventListener("click", async () => {
      const url = buildShareUrl();
      try {
        await navigator.clipboard.writeText(url);
        showToast("已复制直达同步链接（含最新进度）");
      } catch {
        prompt("请复制以下同步链接：", url);
      }
    });
    $("manualSyncNowBtn").addEventListener("click", manualForceSync);
    $("forceSyncBtn").addEventListener("click", manualForceSync);
    $("leaveRoomBtn").addEventListener("click", () => {
      disconnectSync();
      state.roomPassphrase = "";
      saveLocalState();
      updateSyncUi();
      showToast("已断开同步房间");
    });

    // Data Modal
    $("dataBtn").addEventListener("click", () => $("dataModal").classList.remove("hidden"));
    $("closeDataModal").addEventListener("click", () => $("dataModal").classList.add("hidden"));
    $("dataModal").addEventListener("click", (e) => {
      if (e.target === $("dataModal")) $("dataModal").classList.add("hidden");
    });
    $("exportJsonBtn").addEventListener("click", exportJson);
    $("importJsonInput").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) handleImportJson(e.target.files[0]);
      e.target.value = "";
    });
    $("resetProgressBtn").addEventListener("click", () => {
      const now = Date.now();
      for (const item of getAllWords()) {
        if (state.wordLog[item.word] && state.wordLog[item.word].s !== "none") {
          state.wordLog[item.word] = { s: "none", ts: now };
        }
      }
      state.updatedAt = now;
      saveLocalState();
      scheduleSyncPush();
      renderStatsAndCategories();
      renderActiveView();
      showToast("已重置全部掌握标记");
    });
    $("addWordForm").addEventListener("submit", handleAddWord);

    // Hash change & page visibility catch-up
    window.addEventListener("hashchange", applyHashSyncParams);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && syncRuntime.roomId) {
        if (syncRuntime.engineA === true) pullEngineA();
        pullNtfy(false);
      }
    });
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  function init() {
    loadLocalState();
    applyTheme(state.theme);
    renderStatsAndCategories();
    bindEvents();
    updateCountdown();
    setInterval(updateCountdown, 30000);
    renderActiveView();
    registerServiceWorker();

    if (window.location.hash.includes("sync=")) {
      applyHashSyncParams();
    } else if (state.roomPassphrase) {
      startSyncForPassphrase(state.roomPassphrase, false);
    } else {
      updateSyncUi();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
