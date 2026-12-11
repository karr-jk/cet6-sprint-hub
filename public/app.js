(() => {
  const { VOCAB_BANK, MY_VOCAB_STORIES, JUNE26_VOCAB_STORIES, ROOT_FAMILIES = [] } = window.CET6_DATA || {};
  if (!Array.isArray(VOCAB_BANK)) {
    throw new Error('CET6_DATA failed to load');
  }

  const STORAGE_KEY = 'cet6_sprint_hub_state_v3';
  const OLD_STORAGE_KEY = 'cet6_sprint_state_v1';
  const THEME_STORAGE_KEY = 'cet6_sprint_hub_theme_v3';
  const NTFY_BASE = 'https://ntfy.sh';
  const VALID_CATS = ['全部词库', '错词本'];
  const STATUS_RANK = { mastered: 3, weak: 2, none: 1 };

  // Pure-JS SHA-256 so passphrase room hashing works identically across HTTPS, localhost, and plain HTTP LAN
  function sha256Hex(ascii) {
    const utf8 = unescape(encodeURIComponent(ascii));
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    const words = [];
    const asciiBitLength = utf8.length * 8;
    const hash = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    for (let i = 0; i < utf8.length; i++) {
      const code = utf8.charCodeAt(i);
      words[i >> 2] = (words[i >> 2] || 0) | (code << (((3 - i) % 4) * 8));
    }
    words[utf8.length >> 2] = (words[utf8.length >> 2] || 0) | (0x80 << (((3 - (utf8.length % 4)) * 8)));
    while ((words.length % 16) !== 14) words.push(0);
    words.push(Math.floor(asciiBitLength / maxWord));
    words.push(asciiBitLength | 0);

    for (let j = 0; j < words.length; j += 16) {
      const w = words.slice(j, j + 16);
      const oldHash = hash.slice(0);
      for (let i = 16; i < 64; i++) {
        const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = hash;
      for (let i = 0; i < 64; i++) {
        const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + k[i] + w[i]) | 0;
        const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      const next = [a, b, c, d, e, f, g, h];
      for (let i = 0; i < 8; i++) hash[i] = (oldHash[i] + next[i]) | 0;
    }

    return hash.map(x => ('00000000' + (x >>> 0).toString(16)).slice(-8)).join('');
  }

  function deriveRoomId(passphrase) {
    const clean = String(passphrase || '').trim();
    if (clean.length < 4) return '';
    return 'cet6_' + sha256Hex('cet6-sprint-sync-v1:' + clean).slice(0, 40);
  }

  const memStore = {};
  function isPlainObject(val) {
    return !!val && typeof val === 'object' && !Array.isArray(val);
  }
  function loadStore(key, fallback) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return fallback;
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return isPlainObject(parsed) ? parsed : fallback;
    } catch {
      return isPlainObject(memStore[key]) ? memStore[key] : fallback;
    }
  }
  function saveStore(key, val) {
    memStore[key] = val;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch {}
  }

  const VALID_WORDS = new Set(VOCAB_BANK.map(w => w.word));
  const VOCAB_BY_WORD = new Map(VOCAB_BANK.map(w => [w.word, w]));

  function sanitizeWordLog(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const [w, entry] of Object.entries(raw)) {
      if (!VALID_WORDS.has(w) || !isPlainObject(entry)) continue;
      const s = entry.s === 'mastered' || entry.s === 'weak' || entry.s === 'none' ? entry.s : 'none';
      const ts = Number(entry.ts);
      if (!Number.isFinite(ts) || ts < 0) continue;
      out[w] = { s, ts: Math.floor(ts) };
    }
    return out;
  }

  function deriveStatusMaps(wordLog) {
    const masteredVocab = {};
    const weakVocab = {};
    for (const [w, entry] of Object.entries(wordLog || {})) {
      if (entry.s === 'mastered') masteredVocab[w] = true;
      else if (entry.s === 'weak') weakVocab[w] = true;
    }
    return { masteredVocab, weakVocab };
  }

  const DEFAULT_STATE = {
    vocabCategory: '全部词库',
    vocabMode: 'flashcard',
    rootFilter: 'multi',
    weakOnly: false,
    searchQuery: '',
    wordLog: {},
    masteredVocab: {},
    weakVocab: {},
    cardIndex: 0,
    showCardBack: false,
    showStoryPanel: false,
    hideStoryHints: false,
    hideTransEn: false,
    activeStoryIdx: 0,
    syncPassphrase: '',
    lastClockTs: 0
  };

  function normalizeState(raw) {
    const baseRaw = isPlainObject(raw) ? raw : loadStore(OLD_STORAGE_KEY, DEFAULT_STATE);
    const s = isPlainObject(baseRaw) ? Object.assign({}, DEFAULT_STATE, baseRaw) : Object.assign({}, DEFAULT_STATE);
    const isWeakTab = s.vocabCategory === '错词本' || s.weakOnly === true;
    s.vocabCategory = isWeakTab ? '错词本' : '全部词库';
    if (!['flashcard', 'quiz', 'list', 'roots'].includes(s.vocabMode)) s.vocabMode = 'flashcard';
    if (!['multi', 'single', 'etym', 'all'].includes(s.rootFilter)) s.rootFilter = 'multi';
    s.weakOnly = isWeakTab;
    s.searchQuery = typeof s.searchQuery === 'string' ? s.searchQuery : '';
    s.wordLog = sanitizeWordLog(s.wordLog);

    // Migrate legacy masteredVocab / weakVocab into wordLog if needed
    if (isPlainObject(s.masteredVocab)) {
      for (const [w, flag] of Object.entries(s.masteredVocab)) {
        if (flag && VALID_WORDS.has(w) && !s.wordLog[w]) {
          s.wordLog[w] = { s: 'mastered', ts: 1 };
        }
      }
    }
    if (isPlainObject(s.weakVocab)) {
      for (const [w, flag] of Object.entries(s.weakVocab)) {
        if (flag && VALID_WORDS.has(w) && !s.wordLog[w]) {
          s.wordLog[w] = { s: 'weak', ts: 1 };
        }
      }
    }

    const derived = deriveStatusMaps(s.wordLog);
    s.masteredVocab = derived.masteredVocab;
    s.weakVocab = derived.weakVocab;

    const idx = Number(s.cardIndex);
    s.cardIndex = Number.isInteger(idx) && idx >= 0 ? idx : 0;
    s.showCardBack = !!s.showCardBack;
    s.showStoryPanel = s.showStoryPanel === true;
    s.hideStoryHints = !!s.hideStoryHints;
    s.hideTransEn = !!s.hideTransEn;
    const stIdx = Number(s.activeStoryIdx);
    s.activeStoryIdx = Number.isInteger(stIdx) && stIdx >= 0 ? stIdx : 0;
    s.syncPassphrase = typeof s.syncPassphrase === 'string' ? s.syncPassphrase.trim() : '';
    s.lastClockTs = Number.isFinite(Number(s.lastClockTs)) ? Math.max(0, Math.floor(Number(s.lastClockTs))) : 0;
    return s;
  }

  let state = normalizeState(loadStore(STORAGE_KEY, null));

  function persist() {
    saveStore(STORAGE_KEY, state);
  }

  function monotonicTs() {
    const now = Date.now();
    const next = now > state.lastClockTs ? now : state.lastClockTs + 1;
    state.lastClockTs = next;
    return next;
  }

  function mergeWordLogs(localLog, remoteLog) {
    const merged = { ...sanitizeWordLog(localLog) };
    const cleanRemote = sanitizeWordLog(remoteLog);
    let localAhead = false;
    let remoteChangedLocal = false;

    for (const [w, rEntry] of Object.entries(cleanRemote)) {
      const lEntry = merged[w];
      if (!lEntry) {
        merged[w] = rEntry;
        remoteChangedLocal = true;
      } else if (rEntry.ts > lEntry.ts || (rEntry.ts === lEntry.ts && STATUS_RANK[rEntry.s] > STATUS_RANK[lEntry.s])) {
        merged[w] = rEntry;
        if (lEntry.s !== rEntry.s || lEntry.ts !== rEntry.ts) remoteChangedLocal = true;
      } else if (lEntry.ts > rEntry.ts || (lEntry.ts === rEntry.ts && STATUS_RANK[lEntry.s] > STATUS_RANK[rEntry.s])) {
        localAhead = true;
      }
    }

    for (const w of Object.keys(merged)) {
      if (!cleanRemote[w]) localAhead = true;
    }

    return { merged, localAhead, remoteChangedLocal };
  }

  const VOCAB_INDEX_MAP = new Map(VOCAB_BANK.map((w, i) => [w.word, i]));

  function base64UrlEncodeBytes(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlDecodeBytes(str) {
    let b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function encodeWordLogV2(wordLog) {
    const valid = [];
    for (const [w, entry] of Object.entries(wordLog || {})) {
      if (!entry || !VOCAB_INDEX_MAP.has(w)) continue;
      const ts = Math.floor(Number(entry.ts) || 0);
      if (ts <= 0) continue;
      const idx = VOCAB_INDEX_MAP.get(w);
      const sChar = entry.s === 'mastered' ? 'M' : entry.s === 'weak' ? 'W' : 'N';
      valid.push({ idx, sChar, ts });
    }
    const v2Str = 'v2|' + valid.map((e) => e.idx.toString(36) + e.sChar + e.ts.toString(36)).join('.');
    if (v2Str.length <= 3600) return v2Str;

    let minTs = valid[0].ts;
    for (let i = 1; i < valid.length; i++) {
      if (valid[i].ts < minTs) minTs = valid[i].ts;
    }
    const v3Str =
      'v3|' +
      minTs.toString(36) +
      '|' +
      valid.map((e) => e.idx.toString(36) + e.sChar + (e.ts - minTs).toString(36)).join('.');
    if (v3Str.length <= 3400) return v3Str;

    let minSec = Math.max(1, Math.floor(minTs / 1000));
    const secs = valid.map((e) => {
      const sec = Math.max(1, Math.floor(e.ts / 1000));
      if (sec < minSec) minSec = sec;
      return sec;
    });
    return (
      'v3s|' +
      minSec.toString(36) +
      '|' +
      valid.map((e, i) => e.idx.toString(36) + e.sChar + (secs[i] - minSec).toString(36)).join('.')
    );
  }

  function encodeWordLogChunks(wordLog, maxBytes = 3500) {
    const entries = [];
    for (const [w, entry] of Object.entries(wordLog || {})) {
      if (!entry || !VOCAB_INDEX_MAP.has(w)) continue;
      const ts = Math.floor(Number(entry.ts) || 0);
      if (ts <= 0) continue;
      entries.push([w, { s: entry.s === 'mastered' ? 'mastered' : entry.s === 'weak' ? 'weak' : 'none', ts }]);
    }
    if (!entries.length) return ['v2|'];
    entries.sort((a, b) => VOCAB_INDEX_MAP.get(a[0]) - VOCAB_INDEX_MAP.get(b[0]));

    const single = encodeWordLogV2(Object.fromEntries(entries));
    if (single.length <= maxBytes) return [single];

    const chunks = [];
    let pos = 0;
    while (pos < entries.length) {
      let take = Math.min(240, entries.length - pos);
      let payload = '';
      while (take > 1) {
        const subObj = Object.fromEntries(entries.slice(pos, pos + take));
        payload = encodeWordLogV2(subObj);
        if (payload.length <= maxBytes) break;
        take = Math.max(1, Math.floor(take / 2));
      }
      if (!payload) {
        payload = encodeWordLogV2(Object.fromEntries(entries.slice(pos, pos + take)));
      }
      chunks.push(payload);
      pos += take;
    }
    return chunks;
  }

  function decodeWordLogV2(rawStr) {
    const str = String(rawStr || '').trim();
    if (!str) return null;
    if (str.startsWith('{')) {
      try {
        const obj = JSON.parse(str);
        return isPlainObject(obj) && isPlainObject(obj.wordLog) ? sanitizeWordLog(obj.wordLog) : null;
      } catch {
        return null;
      }
    }

    let mode = '';
    let baseVal = 0;
    let body = '';
    if (str.startsWith('v2|')) {
      mode = 'v2';
      body = str.slice(3);
    } else if (str.startsWith('v3|') || str.startsWith('v3s|')) {
      mode = str.startsWith('v3s|') ? 'v3s' : 'v3';
      const prefixLen = mode === 'v3s' ? 4 : 3;
      const rest = str.slice(prefixLen);
      const sep = rest.indexOf('|');
      if (sep <= 0) return null;
      baseVal = parseInt(rest.slice(0, sep), 36);
      if (!Number.isFinite(baseVal) || baseVal < 0) return null;
      body = rest.slice(sep + 1);
    } else {
      return null;
    }

    const out = {};
    if (!body) return out;
    for (const tok of body.split('.')) {
      const m = /^([0-9a-z]+)([MWN])([0-9a-z]+)$/.exec(tok);
      if (!m) continue;
      const idx = parseInt(m[1], 36);
      const item = VOCAB_BANK[idx];
      if (!item) continue;
      const val = parseInt(m[3], 36);
      if (!Number.isFinite(val) || val < 0) continue;
      const ts = mode === 'v2' ? val : mode === 'v3' ? baseVal + val : (baseVal + val) * 1000;
      if (!Number.isFinite(ts) || ts <= 0) continue;
      const s = m[2] === 'M' ? 'mastered' : m[2] === 'W' ? 'weak' : 'none';
      out[item.word] = { s, ts };
    }
    return out;
  }

  function encodeUrlSnapshot(wordLog) {
    const byteLen = Math.ceil(VOCAB_BANK.length / 4);
    const bytes = new Uint8Array(byteLen);
    let maxTs = 0;
    let hasAny = false;
    for (let i = 0; i < VOCAB_BANK.length; i++) {
      const entry = wordLog && wordLog[VOCAB_BANK[i].word];
      if (!entry || entry.s === 'none') continue;
      const code = entry.s === 'weak' ? 1 : entry.s === 'mastered' ? 2 : 0;
      if (code > 0) {
        hasAny = true;
        bytes[i >>> 2] |= code << ((i & 3) * 2);
      }
      const ts = Number(entry.ts) || 0;
      if (ts > maxTs) maxTs = ts;
    }
    if (!hasAny) return '';
    const tsSec = Math.max(1, Math.floor((maxTs || Date.now()) / 1000));
    return tsSec.toString(36) + '.' + base64UrlEncodeBytes(bytes);
  }

  function decodeUrlSnapshot(snap) {
    const parts = String(snap || '').split('.');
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
    const out = {};
    for (let i = 0; i < VOCAB_BANK.length; i++) {
      const byteIdx = i >>> 2;
      if (byteIdx >= bytes.length) break;
      const code = (bytes[byteIdx] >>> ((i & 3) * 2)) & 3;
      if (code === 1) out[VOCAB_BANK[i].word] = { s: 'weak', ts };
      else if (code === 2) out[VOCAB_BANK[i].word] = { s: 'mastered', ts };
    }
    return out;
  }

  // Real-time cloud sync runtime
  const syncRuntime = {
    mode: 'idle', // idle | connecting | live | offline | unconfigured
    transport: 'none', // none | api | ntfy-sse | ntfy-poll
    apiAvailable: null, // null | true | false
    serverVersion: 0,
    lastSyncedAt: 0,
    dirty: false,
    inFlight: false,
    pollTimer: null,
    pushTimer: null,
    sse: null,
    lastPushedPayload: '',
    lastNtfyPullAt: 0,
    errorHint: ''
  };

  function isFileProtocol() {
    return typeof location !== 'undefined' && location.protocol === 'file:';
  }

  function maskPassphrase(code) {
    if (!code) return '';
    if (code.length <= 4) return code[0] + '***';
    return code.slice(0, 3) + '***' + code.slice(-2);
  }

  function renderSyncStatus() {
    const dot = document.getElementById('sync-dot');
    const summary = document.getElementById('sync-summary-text');
    const copyBtn = document.getElementById('copy-sync-link-btn');
    const nowBtn = document.getElementById('sync-now-btn');
    const toggleBtn = document.getElementById('toggle-sync-drawer-btn');
    const discBtn = document.getElementById('disconnect-sync-btn');
    const feedback = document.getElementById('sync-feedback');
    if (!dot || !summary) return;

    const connected = !!deriveRoomId(state.syncPassphrase);
    if (copyBtn) copyBtn.classList.toggle('hidden', !connected || isFileProtocol());
    if (nowBtn) nowBtn.classList.toggle('hidden', !connected);
    if (discBtn) discBtn.classList.toggle('hidden', !connected);
    if (toggleBtn) toggleBtn.textContent = connected ? '⚙️ 同步设置' : '☁️ 开启双端同步';

    dot.className = 'sync-dot ' + (
      syncRuntime.mode === 'live' ? 'sync-dot-live' :
      syncRuntime.mode === 'connecting' || syncRuntime.mode === 'offline' ? 'sync-dot-warn' :
      syncRuntime.mode === 'unconfigured' ? 'sync-dot-err' :
      'sync-dot-idle'
    );

    if (!connected) {
      summary.textContent = isFileProtocol()
        ? '当前为本地文件打开（未连接云服务，仅本地保存；部署后可开启双端同步）'
        : '未开启双端同步（当前仅本地保存）';
      return;
    }

    const mask = maskPassphrase(state.syncPassphrase);
    if (syncRuntime.mode === 'live') {
      const t = syncRuntime.lastSyncedAt ? new Date(syncRuntime.lastSyncedAt).toTimeString().slice(0, 8) : '刚刚';
      const channelLabel = syncRuntime.transport === 'api'
        ? '云端接口'
        : (syncRuntime.transport === 'ntfy-sse' ? 'SSE 实时通道' : '轮询通道');
      summary.textContent = `双端实时同步已开启（${channelLabel}）· 口令 ${mask} · 最近同步 ${t}`;
      if (feedback && (
        feedback.textContent.includes('正在与云端合并进度') ||
        feedback.textContent.includes('连上实时同步后') ||
        feedback.textContent.includes('连上云同步后')
      )) {
        feedback.textContent = `✓ 实时双端同步已开启（${channelLabel}），电脑与手机任一端标记后约 1 秒内自动同步；点击「📱 复制手机同步链接」可附带当前全部进度快照一键接入手机。`;
      }
    } else if (syncRuntime.mode === 'connecting') {
      summary.textContent = `正在同步口令 ${mask}…`;
    } else if (syncRuntime.mode === 'offline') {
      summary.textContent = `暂离线（口令 ${mask}）· 进度已安全暂存，联网自动恢复同步`;
    } else if (syncRuntime.mode === 'unconfigured') {
      summary.textContent = `未检测到云存储配置（${syncRuntime.errorHint || '请先绑定 KV / Redis'}）`;
      if (feedback && syncRuntime.errorHint) {
        feedback.textContent = '⚠️ ' + syncRuntime.errorHint;
      }
    }
  }

  function closeNtfySse() {
    if (syncRuntime.sse) {
      try { syncRuntime.sse.close(); } catch {}
      syncRuntime.sse = null;
    }
  }

  function openNtfySse(room) {
    if (typeof EventSource === 'undefined') return;
    closeNtfySse();
    try {
      const es = new EventSource(`${NTFY_BASE}/${encodeURIComponent(room)}/sse`);
      syncRuntime.sse = es;
      es.onopen = () => {
        if (syncRuntime.sse !== es) return;
        syncRuntime.transport = 'ntfy-sse';
        syncRuntime.mode = 'live';
        syncRuntime.lastSyncedAt = Date.now();
        syncRuntime.errorHint = '';
        renderSyncStatus();
      };
      es.onmessage = (msgEvent) => {
        if (syncRuntime.sse !== es) return;
        try {
          const evt = JSON.parse(msgEvent.data);
          if (evt && evt.event === 'message' && evt.message) {
            const decoded = decodeWordLogV2(evt.message);
            if (decoded) {
              const res = mergeWordLogs(state.wordLog, decoded);
              if (res.remoteChangedLocal) {
                applyMergedWordLog(res.merged, true);
              }
              syncRuntime.lastSyncedAt = Date.now();
              syncRuntime.mode = 'live';
              renderSyncStatus();
            }
          }
        } catch {
          // ignore keepalive lines
        }
      };
      es.onerror = () => {
        if (syncRuntime.sse !== es) return;
        if (syncRuntime.transport === 'ntfy-sse') {
          syncRuntime.transport = 'ntfy-poll';
        }
        syncRuntime.mode = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'live';
        renderSyncStatus();
      };
    } catch {
      // SSE unsupported
    }
  }

  async function pullNtfy(room) {
    const resp = await fetch(`${NTFY_BASE}/${encodeURIComponent(room)}/json?poll=1&since=all`, {
      cache: 'no-store'
    });
    if (!resp.ok) throw new Error(`ntfy pull ${resp.status}`);
    syncRuntime.lastNtfyPullAt = Date.now();
    const text = await resp.text();
    let remoteAggregate = {};
    if (text) {
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const evt = JSON.parse(line);
          if (evt && evt.event === 'message' && evt.message) {
            const decoded = decodeWordLogV2(evt.message);
            if (decoded) {
              remoteAggregate = mergeWordLogs(remoteAggregate, decoded).merged;
            }
          }
        } catch {
          // ignore malformed line
        }
      }
    }
    const res = mergeWordLogs(state.wordLog, remoteAggregate);
    if (res.remoteChangedLocal) {
      applyMergedWordLog(res.merged, true);
    }
    syncRuntime.lastSyncedAt = Date.now();
    syncRuntime.mode = 'live';
    if (syncRuntime.transport !== 'ntfy-sse') {
      syncRuntime.transport = 'ntfy-poll';
    }
    syncRuntime.errorHint = '';
    return { localAhead: res.localAhead };
  }

  async function pushNtfy(room, force = false, snapshotToken = state.lastClockTs) {
    const chunks = encodeWordLogChunks(state.wordLog, 3500);
    const fingerprint = chunks.join('\n');
    if (!force && fingerprint === syncRuntime.lastPushedPayload) {
      if (state.lastClockTs === snapshotToken) syncRuntime.dirty = false;
      syncRuntime.mode = 'live';
      return;
    }
    const endpoint = `${NTFY_BASE}/${encodeURIComponent(room)}`;
    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      const resp = await fetch(endpoint, {
        method: 'POST',
        body: chunks[i]
      });
      if (!resp.ok) throw new Error(`ntfy push ${resp.status}`);
    }
    syncRuntime.lastPushedPayload = fingerprint;
    syncRuntime.lastSyncedAt = Date.now();
    syncRuntime.mode = 'live';
    if (syncRuntime.transport !== 'ntfy-sse') {
      syncRuntime.transport = 'ntfy-poll';
    }
    syncRuntime.errorHint = '';
    if (state.lastClockTs === snapshotToken) {
      syncRuntime.dirty = false;
    }
  }

  async function tryApiSync(room, forcePush, snapshotToken) {
    try {
      if (forcePush || syncRuntime.dirty) {
        const resp = await fetch('api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ room, wordLog: state.wordLog })
        });
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (!resp.ok || !ct.includes('application/json')) {
          if (syncRuntime.apiAvailable === null || resp.status === 404 || resp.status === 503) {
            syncRuntime.apiAvailable = false;
            return false;
          }
          throw new Error(`api push ${resp.status}`);
        }
        const data = await resp.json().catch(() => null);
        if (!data || !isPlainObject(data) || !('wordLog' in data)) {
          syncRuntime.apiAvailable = false;
          return false;
        }
        syncRuntime.apiAvailable = true;
        syncRuntime.transport = 'api';
        const res = mergeWordLogs(state.wordLog, data.wordLog || {});
        applyMergedWordLog(res.merged, res.remoteChangedLocal);
        syncRuntime.serverVersion = Number(data.version) || 1;
        syncRuntime.lastSyncedAt = Date.now();
        syncRuntime.mode = 'live';
        syncRuntime.errorHint = '';
        if (state.lastClockTs === snapshotToken) {
          syncRuntime.dirty = false;
        }
        return true;
      }

      const since = syncRuntime.serverVersion || 0;
      const resp = await fetch(`api/sync?room=${encodeURIComponent(room)}&since=${since}`, { cache: 'no-store' });
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!resp.ok || !ct.includes('application/json')) {
        if (syncRuntime.apiAvailable === null || resp.status === 404 || resp.status === 503) {
          syncRuntime.apiAvailable = false;
          return false;
        }
        throw new Error(`api pull ${resp.status}`);
      }
      const data = await resp.json().catch(() => null);
      if (!data || !isPlainObject(data) || (!('wordLog' in data) && !('unchanged' in data))) {
        syncRuntime.apiAvailable = false;
        return false;
      }
      syncRuntime.apiAvailable = true;
      syncRuntime.transport = 'api';
      if (data.unchanged) {
        syncRuntime.mode = 'live';
        syncRuntime.lastSyncedAt = Date.now();
        return true;
      }
      const remoteVer = Number(data.version) || 0;
      const res = mergeWordLogs(state.wordLog, data.wordLog || {});
      applyMergedWordLog(res.merged, res.remoteChangedLocal);
      syncRuntime.serverVersion = remoteVer;
      syncRuntime.lastSyncedAt = Date.now();
      syncRuntime.mode = 'live';
      syncRuntime.errorHint = '';
      if (res.localAhead) {
        syncRuntime.dirty = true;
        setTimeout(() => syncWithServer({ forcePush: true }), 40);
      }
      return true;
    } catch {
      if (syncRuntime.apiAvailable === null) {
        syncRuntime.apiAvailable = false;
        return false;
      }
      throw new Error('api sync failed');
    }
  }

  async function syncWithServer({ forcePush = false, pull = false } = {}) {
    const room = deriveRoomId(state.syncPassphrase);
    if (!room || isFileProtocol()) return;
    if (syncRuntime.inFlight) return;

    syncRuntime.inFlight = true;
    const snapshotToken = state.lastClockTs;
    const isInitial = syncRuntime.mode === 'idle' || (syncRuntime.apiAvailable === null && syncRuntime.lastNtfyPullAt === 0 && syncRuntime.serverVersion === 0);
    if (isInitial) {
      syncRuntime.mode = 'connecting';
      renderSyncStatus();
    }

    try {
      if (syncRuntime.apiAvailable !== false) {
        const apiDone = await tryApiSync(room, forcePush, snapshotToken);
        if (apiDone) {
          renderSyncStatus();
          return;
        }
      }

      if ((!syncRuntime.sse || syncRuntime.sse.readyState === 2) && typeof EventSource !== 'undefined') {
        openNtfySse(room);
      }

      let localAhead = false;
      if (forcePush || pull || syncRuntime.transport !== 'ntfy-sse' || syncRuntime.lastNtfyPullAt === 0) {
        const pullRes = await pullNtfy(room);
        localAhead = !!pullRes.localAhead;
      }

      if (forcePush || syncRuntime.dirty || localAhead) {
        await pushNtfy(room, forcePush, snapshotToken);
      }

      renderSyncStatus();
    } catch {
      syncRuntime.mode = isFileProtocol() ? 'idle' : 'offline';
      renderSyncStatus();
    } finally {
      syncRuntime.inFlight = false;
      if (syncRuntime.dirty && !syncRuntime.pushTimer && syncRuntime.mode === 'live' && state.lastClockTs !== snapshotToken) {
        scheduleSyncPush(120);
      }
    }
  }

  function applyMergedWordLog(mergedLog, changed) {
    state.wordLog = mergedLog;
    const derived = deriveStatusMaps(mergedLog);
    state.masteredVocab = derived.masteredVocab;
    state.weakVocab = derived.weakVocab;
    let maxTs = state.lastClockTs;
    for (const entry of Object.values(mergedLog)) {
      if (entry.ts > maxTs) maxTs = entry.ts;
    }
    state.lastClockTs = maxTs;
    persist();
    if (changed) {
      renderVocab();
    } else {
      updateHeaderStats();
    }
  }

  function scheduleSyncPush(delayMs) {
    if (!deriveRoomId(state.syncPassphrase) || isFileProtocol()) return;
    const waitMs = typeof delayMs === 'number'
      ? delayMs
      : (syncRuntime.apiAvailable === true ? 120 : 500);
    syncRuntime.dirty = true;
    clearTimeout(syncRuntime.pushTimer);
    syncRuntime.pushTimer = setTimeout(() => {
      syncRuntime.pushTimer = null;
      syncWithServer({ forcePush: true });
    }, waitMs);
  }

  function schedulePollTick() {
    clearTimeout(syncRuntime.pollTimer);
    if (!deriveRoomId(state.syncPassphrase) || isFileProtocol()) return;
    const intervalMs = syncRuntime.apiAvailable === true ? 2200 : 15000;
    syncRuntime.pollTimer = setTimeout(async () => {
      if (document.visibilityState === 'visible') {
        if (syncRuntime.apiAvailable === true || syncRuntime.transport !== 'ntfy-sse' || syncRuntime.dirty) {
          await syncWithServer({ forcePush: syncRuntime.dirty });
        }
      }
      schedulePollTick();
    }, intervalMs);
  }

  function startSyncLoop() {
    stopSyncLoop();
    if (!deriveRoomId(state.syncPassphrase) || isFileProtocol()) {
      syncRuntime.mode = 'idle';
      renderSyncStatus();
      return;
    }
    syncWithServer({ forcePush: Object.keys(state.wordLog).length > 0 || syncRuntime.dirty })
      .finally(() => {
        if (deriveRoomId(state.syncPassphrase)) schedulePollTick();
      });
  }

  function stopSyncLoop() {
    clearTimeout(syncRuntime.pollTimer);
    clearTimeout(syncRuntime.pushTimer);
    syncRuntime.pollTimer = null;
    syncRuntime.pushTimer = null;
    closeNtfySse();
    syncRuntime.transport = 'none';
    syncRuntime.lastPushedPayload = '';
    syncRuntime.lastNtfyPullAt = 0;
  }

  function setWordStatus(word, status) {
    if (!VALID_WORDS.has(word)) return;
    const ts = monotonicTs();
    state.wordLog[word] = { s: status, ts };
    const derived = deriveStatusMaps(state.wordLog);
    state.masteredVocab = derived.masteredVocab;
    state.weakVocab = derived.weakVocab;
    persist();
    scheduleSyncPush();
  }

  // Countdown calculation (based on Dec 12, 2026 exam date)
  function updateCountdown() {
    const el = document.getElementById('countdown-days');
    if (!el) return;
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const examMidnight = new Date(2026, 11, 12);
    const days = Math.max(0, Math.round((examMidnight - todayMidnight) / (1000 * 60 * 60 * 24)));
    el.textContent = days;
  }

  function updateHeaderStats() {
    const total = VOCAB_BANK.length;
    const masteredCount = VOCAB_BANK.filter(item => state.masteredVocab[item.word]).length;
    const weakCount = VOCAB_BANK.filter(item => state.weakVocab[item.word]).length;
    const pct = total ? Math.round((masteredCount / total) * 100) : 0;

    const totalEl = document.getElementById('vocab-total-count');
    if (totalEl) totalEl.textContent = total;
    const masteredEl = document.getElementById('vocab-mastered-count');
    if (masteredEl) masteredEl.textContent = masteredCount;
    const headerWeakEl = document.getElementById('header-weak-count');
    if (headerWeakEl) headerWeakEl.textContent = weakCount;
    const weakBtnCountEl = document.getElementById('weak-count');
    if (weakBtnCountEl) weakBtnCountEl.textContent = weakCount;
    const barEl = document.getElementById('vocab-progress-bar');
    if (barEl) barEl.style.width = pct + '%';
  }

  // POS Metadata & Formatting
  const POS_META = {
    'v.': { zh: '动词', cls: 'pos-v' },
    'vt.': { zh: '及物动词', cls: 'pos-v' },
    'vi.': { zh: '不及物动词', cls: 'pos-v' },
    'v.-ing': { zh: '动词-ing', cls: 'pos-v' },
    'v.-ed': { zh: '过去分词', cls: 'pos-v' },
    'n.': { zh: '名词', cls: 'pos-n' },
    'n.(pl.)': { zh: '名词复数', cls: 'pos-n' },
    'adj.': { zh: '形容词', cls: 'pos-adj' },
    'adv.': { zh: '副词', cls: 'pos-adv' },
    'prep.': { zh: '介词', cls: 'pos-other' },
    'conj.': { zh: '连词', cls: 'pos-other' },
    'phr.': { zh: '短语', cls: 'pos-other' }
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizePosToken(tok) {
    const t = String(tok || '').trim();
    if (t === 'v-ing') return 'v.-ing';
    if (t === 'v-ed') return 'v.-ed';
    return t;
  }

  function renderPosBadges(posStr, withZh) {
    const parts = String(posStr || '').split('/').map(normalizePosToken).filter(Boolean);
    return parts.map(tok => {
      const meta = POS_META[tok] || { zh: '', cls: 'pos-other' };
      const label = withZh && meta.zh ? `${tok} ${meta.zh}` : tok;
      return `<span class="pos-badge ${meta.cls}">${escapeHtml(label)}</span>`;
    }).join('');
  }

  function getPrimaryPosKey(posStr) {
    const first = normalizePosToken(String(posStr || '').split('/')[0]);
    if (['v.', 'vt.', 'vi.', 'v.-ing', 'v.-ed'].includes(first)) return 'v';
    if (['n.', 'n.(pl.)'].includes(first)) return 'n';
    if (first === 'adj.') return 'adj';
    if (first === 'adv.') return 'adv';
    return 'other';
  }

  function formatPosText(text) {
    const safe = escapeHtml(text);
    const single = '(?:n\\.\\(pl\\.\\)|v\\.-ing|v\\.-ed|v-ing|v-ed|adj\\.|adv\\.|prep\\.|conj\\.|phr\\.|vt\\.|vi\\.|v\\.|n\\.)';
    const re = new RegExp(`(^|[^A-Za-z0-9-])(${single}(?:\\/${single})*)(?![A-Za-z])`, 'g');
    return safe.replace(re, (_, prefix, group) => {
      const badges = group.split('/').map(rawTok => {
        const norm = normalizePosToken(rawTok);
        const meta = POS_META[norm] || { cls: 'pos-other' };
        return `<span class="pos-inline ${meta.cls}">${norm}</span>`;
      }).join('<span class="text-muted">/</span>');
      return `${prefix}${badges}`;
    });
  }

  const revealedTransKeys = new Set();
  let lastRenderedTransWord = '';

  let returnContext = null;
  let ignoreNextPopstate = false;
  let returnHighlightTimer = null;

  function captureScrollY() {
    if (typeof window === 'undefined') return 0;
    return Number(window.scrollY || window.pageYOffset || 0) || 0;
  }

  function scrollFlashcardIntoView() {
    const fcView = document.getElementById('vocab-flashcard-view');
    if (fcView && typeof fcView.scrollIntoView === 'function') {
      fcView.scrollIntoView({ block: 'start', behavior: 'auto' });
    } else if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  }

  function setReturnContext(ctx) {
    ignoreNextPopstate = false;
    returnContext = { ...ctx, pushedHistory: false };
    try {
      if (!isFileProtocol() && typeof history !== 'undefined' && typeof history.pushState === 'function') {
        history.pushState({ cet6ReturnMarker: true }, '', window.location.href);
        returnContext.pushedHistory = true;
      }
    } catch {
      // ignore pushState failures
    }
  }

  function clearReturnContext() {
    returnContext = null;
  }

  function renderReturnBar() {
    const bar = document.getElementById('flashcard-return-bar');
    if (!bar) return;
    if (!returnContext || state.vocabMode !== 'flashcard') {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = `
      <button id="return-back-btn" type="button" class="btn btn-sm btn-primary-soft return-back-btn">${escapeHtml(returnContext.label)}</button>
      <span class="return-bar-hint">${escapeHtml(returnContext.hint || '')}</span>
    `;
    const backBtn = document.getElementById('return-back-btn');
    if (backBtn) {
      backBtn.onclick = () => performReturnBack(false);
    }
  }

  function performReturnBack(fromPopstate = false) {
    if (!returnContext) return;
    const ctx = returnContext;
    returnContext = null;

    state.vocabMode = ctx.vocabMode;
    state.vocabCategory = ctx.vocabCategory;
    state.weakOnly = ctx.weakOnly;
    if (ctx.rootFilter) state.rootFilter = ctx.rootFilter;
    state.searchQuery = typeof ctx.searchQuery === 'string' ? ctx.searchQuery : '';

    const searchInput = document.getElementById('vocab-search');
    if (searchInput) searchInput.value = state.searchQuery;

    if (ctx.source === 'story') {
      state.showStoryPanel = true;
      state.activeStoryIdx = ctx.activeStoryIdx;
      state.cardIndex = ctx.prevCardIndex;
      state.showCardBack = ctx.prevShowCardBack;
    }

    persist();
    renderVocab();

    const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0);
    schedule(() => {
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo(0, ctx.scrollY || 0);
      }
      let anchor = null;
      if (ctx.source === 'roots' && ctx.anchorFamilyId) {
        anchor = document.querySelector(`[data-root-family="${ctx.anchorFamilyId}"]`);
      } else if (ctx.source === 'list' && ctx.anchorWord) {
        anchor = document.querySelector(`[data-list-word="${ctx.anchorWord}"]`);
      } else if (ctx.source === 'story') {
        anchor = document.getElementById('vocab-story-panel');
      }
      if (anchor) {
        if (returnHighlightTimer) clearTimeout(returnHighlightTimer);
        if (anchor.classList) {
          anchor.classList.add('is-return-highlight');
          returnHighlightTimer = setTimeout(() => {
            if (anchor.classList) anchor.classList.remove('is-return-highlight');
          }, 1500);
        }
        let needCenter = (ctx.scrollY || 0) === 0;
        if (!needCenter && typeof anchor.getBoundingClientRect === 'function') {
          const rect = anchor.getBoundingClientRect();
          const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
          if (rect.bottom < 0 || rect.top > vh) needCenter = true;
        }
        if (needCenter && typeof anchor.scrollIntoView === 'function') {
          anchor.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      }
    });

    if (!fromPopstate && ctx.pushedHistory && typeof history !== 'undefined' && history.state && history.state.cet6ReturnMarker && typeof history.back === 'function') {
      ignoreNextPopstate = true;
      setTimeout(() => {
        ignoreNextPopstate = false;
      }, 250);
      history.back();
    }
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightTransEn(en, hl, fallbackWord) {
    const rawEn = String(en || '');
    const target = String(hl || fallbackWord || '').trim();
    if (!target) return escapeHtml(rawEn);

    const applyRegex = (re) => {
      let matched = false;
      let last = 0;
      let out = '';
      rawEn.replace(re, (m, _g1, offset) => {
        matched = true;
        out += escapeHtml(rawEn.slice(last, offset));
        out += `<mark class="trans-hl">${escapeHtml(m)}</mark>`;
        last = offset + m.length;
        return m;
      });
      if (!matched) return null;
      out += escapeHtml(rawEn.slice(last));
      return out;
    };

    const wordHit = applyRegex(new RegExp(`\\b(${escapeRegExp(target)})\\b`, 'gi'));
    if (wordHit !== null) return wordHit;
    const subHit = applyRegex(new RegExp(`(${escapeRegExp(target)})`, 'gi'));
    return subHit !== null ? subHit : escapeHtml(rawEn);
  }

  let workingDeck = [...VOCAB_BANK];
  function getFilteredVocab() {
    const q = (state.searchQuery || '').trim().toLowerCase();
    let list = workingDeck;
    if (state.vocabCategory === '错词本' || state.weakOnly) {
      list = list.filter(item => state.weakVocab[item.word]);
    }
    if (q) {
      list = list.filter(item =>
        item.word.toLowerCase().includes(q) ||
        (item.pos && item.pos.toLowerCase().includes(q)) ||
        (item.mean && item.mean.toLowerCase().includes(q)) ||
        (item.syn && item.syn.toLowerCase().includes(q)) ||
        (item.confuse && item.confuse.toLowerCase().includes(q)) ||
        (Array.isArray(item.trans) && item.trans.some(t =>
          (t.zh && t.zh.toLowerCase().includes(q)) ||
          (t.en && t.en.toLowerCase().includes(q))
        ))
      );
    }
    return list;
  }

  let currentQuiz = null;

  function buildQuizQuestion() {
    const pool = getFilteredVocab();
    if (!pool.length) {
      currentQuiz = null;
      return;
    }
    const target = pool[Math.floor(Math.random() * pool.length)];
    const validPool = VOCAB_BANK.filter(
      w => w.word !== target.word && w.mean !== target.mean && !w.word.startsWith(target.word) && !target.word.startsWith(w.word)
    );
    const targetPosKey = getPrimaryPosKey(target.pos);
    const samePos = validPool.filter(w => getPrimaryPosKey(w.pos) === targetPosKey).sort(() => Math.random() - 0.5);
    const diffPos = validPool.filter(w => getPrimaryPosKey(w.pos) !== targetPosKey).sort(() => Math.random() - 0.5);
    const distractors = [...samePos, ...diffPos].slice(0, 3);
    const options = [target, ...distractors].sort(() => Math.random() - 0.5);
    currentQuiz = { target, options, answered: null };
  }

  function renderVocabStory() {
    const panel = document.getElementById('vocab-story-panel');
    if (!panel) return;
    if (state.vocabCategory !== '全部词库' || state.vocabMode === 'roots') {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    const isOpen = !!state.showStoryPanel;
    const hideHints = !!state.hideStoryHints;
    const stories = [...MY_VOCAB_STORIES, ...JUNE26_VOCAB_STORIES];
    const storyHeading = `📖 全部剧情串记 · ${stories.length}幕荒诞/真题剧场`;

    const activeIdx = Math.min(Math.max(0, Number(state.activeStoryIdx) || 0), stories.length - 1);
    const activeStory = stories[activeIdx];
    const storyTotal = stories.length;

    const storyTabsHtml = stories.map((s, idx) => {
      const isActive = idx === activeIdx;
      return `<button type="button" data-story-idx="${idx}" class="btn btn-sm story-switch-btn ${isActive ? 'btn-primary-soft' : 'btn-ghost'}">${escapeHtml(s.title)}</button>`;
    }).join('');

    const storyHtml = activeStory.segments.map(seg => {
      if (seg.word) {
        const found = VOCAB_BANK.find(w => w.word === seg.word);
        const hintSpan = hideHints
          ? ''
          : `<span class="text-xs text-muted">(${found ? formatPosText(found.pos) + ' ' : ''}${escapeHtml(seg.hint)})</span> `;
        return `<button type="button" data-word="${escapeHtml(seg.word)}" class="story-word-btn">${escapeHtml(seg.word)}</button>${hintSpan}`;
      }
      return `<span>${escapeHtml(seg.text)}</span>`;
    }).join('');

    panel.innerHTML = `
      <div class="story-header">
        <div class="story-heading">
          ${storyHeading}<span class="story-subhint">（点击单词直达记忆卡）</span>
        </div>
        <div class="nav-group">
          ${isOpen ? `<button id="toggle-story-hints-btn" type="button" class="btn btn-sm btn-ghost">${hideHints ? '👀 显示中文' : '🙈 隐藏中文'}</button>` : ''}
          <button id="toggle-story-panel-btn" type="button" class="btn btn-sm ${isOpen ? 'btn-ghost' : 'btn-primary-soft'}">
            ${isOpen ? '收起故事' : `展开 ${storyTotal} 幕剧情`}
          </button>
        </div>
      </div>
      ${
        isOpen
          ? `<div class="story-body">
               <div class="story-tabs">${storyTabsHtml}</div>
               <div class="story-text">${storyHtml}</div>
             </div>`
          : ''
      }
    `;

    const togglePanelBtn = document.getElementById('toggle-story-panel-btn');
    if (togglePanelBtn) {
      togglePanelBtn.onclick = () => {
        state.showStoryPanel = !state.showStoryPanel;
        persist();
        renderVocabStory();
      };
    }
    const toggleHintsBtn = document.getElementById('toggle-story-hints-btn');
    if (toggleHintsBtn) {
      toggleHintsBtn.onclick = () => {
        state.hideStoryHints = !state.hideStoryHints;
        persist();
        renderVocabStory();
      };
    }
    panel.querySelectorAll('.story-switch-btn').forEach(btn => {
      btn.onclick = () => {
        state.activeStoryIdx = Number(btn.dataset.storyIdx) || 0;
        persist();
        renderVocabStory();
      };
    });
    panel.querySelectorAll('.story-word-btn').forEach(btn => {
      btn.onclick = () => {
        const targetWord = btn.dataset.word;
        setReturnContext({
          source: 'story',
          label: '← 返回剧情串记',
          hint: `回到「${activeStory.title}」（可按 Esc 或浏览器返回）`,
          vocabMode: state.vocabMode === 'flashcard' ? 'flashcard' : state.vocabMode,
          vocabCategory: state.vocabCategory,
          weakOnly: state.weakOnly,
          rootFilter: state.rootFilter,
          searchQuery: state.searchQuery,
          scrollY: captureScrollY(),
          showStoryPanel: true,
          activeStoryIdx: activeIdx,
          prevCardIndex: state.cardIndex,
          prevShowCardBack: state.showCardBack,
          anchorWord: targetWord
        });
        state.vocabCategory = '全部词库';
        state.weakOnly = false;
        state.searchQuery = '';
        const searchInput = document.getElementById('vocab-search');
        if (searchInput) searchInput.value = '';
        state.vocabMode = 'flashcard';
        const targetDeck = getFilteredVocab();
        const foundIdx = targetDeck.findIndex(w => w.word === targetWord);
        state.cardIndex = foundIdx >= 0 ? foundIdx : 0;
        state.showCardBack = true;
        persist();
        renderVocab();
        scrollFlashcardIntoView();
      };
    });
  }

  function renderVocab() {
    const totalCount = VOCAB_BANK.length;
    const weakCount = VOCAB_BANK.filter(w => state.weakVocab[w.word]).length;
    const filterEl = document.getElementById('vocab-cat-filters');
    if (!filterEl) return;

    filterEl.innerHTML = '';
    VALID_CATS.forEach(c => {
      const active = state.vocabCategory === c;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = active
        ? (c === '错词本' ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-primary')
        : 'btn btn-sm btn-ghost';
      btn.textContent = c === '全部词库' ? `全部词库 (${totalCount})` : `错词本 (${weakCount})`;
      btn.onclick = () => {
        state.vocabCategory = c;
        state.weakOnly = (c === '错词本');
        state.cardIndex = 0;
        state.showCardBack = false;
        state.activeStoryIdx = 0;
        persist();
        if (state.vocabMode === 'quiz') buildQuizQuestion();
        renderVocab();
      };
      filterEl.appendChild(btn);
    });

    const fcBtn = document.getElementById('mode-flashcard-btn');
    const qzBtn = document.getElementById('mode-quiz-btn');
    const lsBtn = document.getElementById('mode-list-btn');
    const rtBtn = document.getElementById('mode-roots-btn');
    if (fcBtn) fcBtn.className = `btn btn-sm ${state.vocabMode === 'flashcard' ? 'btn-primary' : 'btn-ghost'}`;
    if (qzBtn) qzBtn.className = `btn btn-sm ${state.vocabMode === 'quiz' ? 'btn-primary' : 'btn-ghost'}`;
    if (lsBtn) lsBtn.className = `btn btn-sm ${state.vocabMode === 'list' ? 'btn-primary' : 'btn-ghost'}`;
    if (rtBtn) rtBtn.className = `btn btn-sm ${state.vocabMode === 'roots' ? 'btn-primary' : 'btn-ghost'}`;

    const deck = getFilteredVocab();
    const masteredInDeck = deck.filter(w => state.masteredVocab[w.word]).length;
    const statusEl = document.getElementById('vocab-status-text');
    if (statusEl) {
      statusEl.textContent = `当前筛选：${deck.length} 词 · 本组已掌握 ${masteredInDeck} 词`;
    }

    renderVocabStory();
    renderReturnBar();

    const fcView = document.getElementById('vocab-flashcard-view');
    const qzView = document.getElementById('vocab-quiz-view');
    const lsView = document.getElementById('vocab-list-view');
    const rtView = document.getElementById('vocab-roots-view');
    if (!fcView || !qzView || !lsView || !rtView) return;

    if (state.vocabMode === 'roots') {
      fcView.classList.add('hidden');
      qzView.classList.add('hidden');
      lsView.classList.add('hidden');
      rtView.classList.remove('hidden');
      renderRootFamilies(rtView);
      updateHeaderStats();
      return;
    }

    rtView.classList.add('hidden');

    if (state.vocabMode === 'flashcard') {
      fcView.classList.remove('hidden');
      qzView.classList.add('hidden');
      lsView.classList.add('hidden');
      const box = document.getElementById('flashcard-box');
      const clearMarkBtn = document.getElementById('clear-mark-btn');
      if (!box) return;

      if (deck.length === 0) {
        if (clearMarkBtn) clearMarkBtn.classList.add('hidden');
        const hasQuery = !!(state.searchQuery && state.searchQuery.trim());
        const safeQ = escapeHtml(state.searchQuery.trim());
        box.innerHTML = hasQuery
          ? `<div class="empty-state">
               <div style="font-size:1rem;font-weight:600">未找到匹配单词 🔍</div>
               <div class="text-xs text-muted">当前搜索词 “${safeQ}” 在该分组下无匹配项</div>
               <button id="clear-search-btn" type="button" class="btn btn-sm btn-ghost">清空搜索</button>
             </div>`
          : `<div class="empty-state">
               <div style="font-size:1rem;font-weight:600">错词本目前为空 🎉</div>
               <div class="text-xs text-muted">点击上方「全部词库」返回背词，或将模糊/答错的词加入错词本</div>
               <button id="back-all-vocab-btn" type="button" class="btn btn-sm btn-primary-soft">返回全部词库</button>
             </div>`;
        const clearBtn = document.getElementById('clear-search-btn');
        if (clearBtn) {
          clearBtn.onclick = () => {
            state.searchQuery = '';
            const si = document.getElementById('vocab-search');
            if (si) si.value = '';
            state.cardIndex = 0;
            state.showCardBack = false;
            persist();
            renderVocab();
          };
        }
        const backAllBtn = document.getElementById('back-all-vocab-btn');
        if (backAllBtn) {
          backAllBtn.onclick = () => {
            state.vocabCategory = '全部词库';
            state.weakOnly = false;
            state.cardIndex = 0;
            state.showCardBack = false;
            persist();
            if (state.vocabMode === 'quiz') buildQuizQuestion();
            renderVocab();
          };
        }
        updateHeaderStats();
        return;
      }

      if (!Number.isInteger(state.cardIndex) || state.cardIndex < 0 || state.cardIndex >= deck.length) {
        state.cardIndex = 0;
      }
      const item = deck[state.cardIndex];
      if (item.word !== lastRenderedTransWord) {
        revealedTransKeys.clear();
        lastRenderedTransWord = item.word;
      }
      const isMastered = !!state.masteredVocab[item.word];
      const isWeak = !!state.weakVocab[item.word];
      if (clearMarkBtn) clearMarkBtn.classList.toggle('hidden', !isMastered && !isWeak);

      const transList = Array.isArray(item.trans) ? item.trans : [];
      const transHtml = transList.length
        ? `<div class="trans-section">
             <div class="trans-head">
               <div class="info-box-title text-primary">✍️ 六级汉译英实战（${transList.length}句）</div>
               <button id="toggle-trans-en-btn" type="button" class="btn trans-toggle-btn ${state.hideTransEn ? 'btn-primary-soft' : 'btn-ghost'}">
                 ${state.hideTransEn ? '👁 显示英文译文' : '🙈 遮住英文自测'}
               </button>
             </div>
             <div class="trans-list">
               ${transList.map((t, ti) => {
                 const tKey = `${item.word}#${ti}`;
                 const isMasked = state.hideTransEn && !revealedTransKeys.has(tKey);
                 return `<div class="trans-item">
                   <div class="trans-zh">
                     <span class="trans-num">${ti + 1}</span>
                     <span>${escapeHtml(t.zh)}</span>
                   </div>
                   ${
                     isMasked
                       ? `<button type="button" data-reveal-trans="${escapeHtml(tKey)}" class="trans-mask-btn">🧠 先自己试译，点击核对参考英文译文 →</button>`
                       : `<div class="trans-en">${highlightTransEn(t.en, t.hl, item.word)}</div>`
                   }
                 </div>`;
               }).join('')}
             </div>
           </div>`
        : '';

      box.innerHTML = `
        <div class="card-meta-row">
          <div class="tag-group">
            ${isMastered ? '<span class="tag tag-success">已掌握</span>' : ''}
            ${isWeak ? '<span class="tag tag-error">错词本</span>' : ''}
          </div>
          <span class="card-counter">${state.cardIndex + 1} / ${deck.length}</span>
        </div>

        <div id="card-front-tap" class="card-front" title="点击翻转卡片">
          <div class="word-head">${escapeHtml(item.word)}</div>
          <div class="word-sub">
            <span class="ipa">${escapeHtml(item.ipa)}</span>
            <span class="text-muted">·</span>
            <span class="pos-group">${renderPosBadges(item.pos, true)}</span>
          </div>
        </div>

        ${
          state.showCardBack
            ? `<div class="card-back">
                 <div class="mean-line">${formatPosText(item.mean)}</div>
                 <div class="tip-box">💡 ${formatPosText(item.tip)}</div>

                 <div class="mnemonic-section">
                   <div class="section-label">🧠 立体背诵三板斧</div>
                   <div class="hook-box">
                     <div class="info-box-title text-primary">⚡ 拆词 / 谐音秒记</div>
                     <div>${escapeHtml(item.hook)}</div>
                   </div>
                   <div class="two-col-grid">
                     <div class="info-box">
                       <div class="info-box-title text-success">🎬 画面故事联想</div>
                       <div>${escapeHtml(item.scene)}</div>
                     </div>
                     <div class="info-box">
                       <div class="info-box-title text-primary">🌳 词根族谱串记</div>
                       <div>${formatPosText(item.root)}</div>
                     </div>
                   </div>
                 </div>

                 <div class="two-col-grid">
                   <div class="info-box">
                     <div class="info-box-title text-primary">🔁 近义词 / 同义替换</div>
                     <div>${formatPosText(item.syn)}</div>
                   </div>
                   <div class="info-box">
                     <div class="info-box-title text-warning">⚠️ 形近词排雷对照</div>
                     <div>${formatPosText(item.confuse)}</div>
                   </div>
                 </div>

                 <div class="example-box">
                   <div class="info-box-title text-muted">📖 阅读例句</div>
                   <div>${escapeHtml(item.ex)}</div>
                   <div class="text-muted">${escapeHtml(item.cn)}</div>
                 </div>

                 ${transHtml}
               </div>`
            : `<div class="reveal-wrap">
                 <button id="reveal-card-btn" type="button" class="btn btn-md btn-secondary">
                   👀 翻开卡片：看秒记 · 词根 · 排雷 · 六级汉译英
                 </button>
               </div>`
        }
      `;

      const toggleTransBtn = document.getElementById('toggle-trans-en-btn');
      if (toggleTransBtn) {
        toggleTransBtn.onclick = () => {
          state.hideTransEn = !state.hideTransEn;
          revealedTransKeys.clear();
          persist();
          renderVocab();
        };
      }
      box.querySelectorAll('[data-reveal-trans]').forEach(btn => {
        btn.onclick = () => {
          revealedTransKeys.add(btn.dataset.revealTrans);
          renderVocab();
        };
      });

      const revBtn = document.getElementById('reveal-card-btn');
      if (revBtn) {
        revBtn.onclick = () => {
          state.showCardBack = true;
          persist();
          renderVocab();
        };
      }
      const frontTap = document.getElementById('card-front-tap');
      if (frontTap) {
        frontTap.onclick = () => {
          state.showCardBack = !state.showCardBack;
          persist();
          renderVocab();
        };
      }
    } else if (state.vocabMode === 'quiz') {
      fcView.classList.add('hidden');
      qzView.classList.remove('hidden');
      lsView.classList.add('hidden');
      const qbox = document.getElementById('quiz-box');
      if (!qbox) return;

      if (!(currentQuiz && currentQuiz.answered !== null) && deck.length === 0) {
        const hasQuery = !!(state.searchQuery && state.searchQuery.trim());
        const safeQ = escapeHtml(state.searchQuery.trim());
        qbox.innerHTML = hasQuery
          ? `<div class="empty-state">
               <div style="font-size:1rem;font-weight:600">未找到匹配单词 🔍</div>
               <div class="text-xs text-muted">当前搜索词 “${safeQ}” 在该分组下无匹配项</div>
               <button id="clear-search-btn" type="button" class="btn btn-sm btn-ghost">清空搜索</button>
             </div>`
          : `<div class="empty-state">
               <div style="font-size:1rem;font-weight:600">错词本目前为空 🎉</div>
               <div class="text-xs text-muted">点击上方「全部词库」返回背词，或将模糊/答错的词加入错词本</div>
               <button id="back-all-vocab-btn" type="button" class="btn btn-sm btn-primary-soft">返回全部词库</button>
             </div>`;
        const clearBtn = document.getElementById('clear-search-btn');
        if (clearBtn) {
          clearBtn.onclick = () => {
            state.searchQuery = '';
            const si = document.getElementById('vocab-search');
            if (si) si.value = '';
            buildQuizQuestion();
            persist();
            renderVocab();
          };
        }
        const backAllBtn = document.getElementById('back-all-vocab-btn');
        if (backAllBtn) {
          backAllBtn.onclick = () => {
            state.vocabCategory = '全部词库';
            state.weakOnly = false;
            state.cardIndex = 0;
            state.showCardBack = false;
            persist();
            if (state.vocabMode === 'quiz') buildQuizQuestion();
            renderVocab();
          };
        }
        updateHeaderStats();
        return;
      }

      if (!currentQuiz) buildQuizQuestion();
      const { target, options, answered } = currentQuiz;
      qbox.innerHTML = `
        <div class="quiz-prompt-head">
          <span>高频词义极速测试（答错自动加入错词本）</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;padding:4px 0">
          <div class="quiz-word">${escapeHtml(target.word)}</div>
          <div class="word-sub" style="justify-content:flex-start">
            <span class="ipa">${escapeHtml(target.ipa)}</span>
            <span class="text-muted">·</span>
            <span class="pos-group">${renderPosBadges(target.pos, true)}</span>
          </div>
        </div>
        <div class="quiz-options" id="quiz-options"></div>
        <div id="quiz-feedback" class="quiz-feedback hidden"></div>
      `;

      const optContainer = document.getElementById('quiz-options');
      options.forEach((opt, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        let cls = 'quiz-opt';
        if (answered !== null) {
          if (opt.word === target.word) cls += ' quiz-opt-correct';
          else if (i === answered) cls += ' quiz-opt-wrong';
          else cls += ' quiz-opt-dim';
        }
        btn.className = cls;
        btn.innerHTML = `${String.fromCharCode(65 + i)}. ${formatPosText(opt.mean)}`;
        btn.disabled = answered !== null;
        btn.onclick = () => {
          currentQuiz.answered = i;
          setWordStatus(target.word, opt.word === target.word ? 'mastered' : 'weak');
          renderVocab();
        };
        optContainer.appendChild(btn);
      });

      if (answered !== null) {
        const fb = document.getElementById('quiz-feedback');
        fb.classList.remove('hidden');
        const correct = options[answered].word === target.word;
        const qTrans = Array.isArray(target.trans) && target.trans[0] ? target.trans[0] : null;
        fb.innerHTML = `
          <div class="${correct ? 'text-success' : 'text-error'}" style="font-weight:600;font-size:0.875rem">
            ${correct ? '✓ 回答正确！已标为掌握（自动同步）' : '✗ 已自动加入错词本 · 重点提示：' + formatPosText(target.tip)}
          </div>
          <div class="two-col-grid">
            <div class="info-box"><span class="text-primary" style="font-weight:600">⚡ 秒记：</span>${escapeHtml(target.hook)}</div>
            <div class="info-box"><span class="text-success" style="font-weight:600">🎬 画面：</span>${escapeHtml(target.scene)}</div>
            <div class="info-box"><span class="text-primary" style="font-weight:600">🔁 近义：</span>${formatPosText(target.syn)}</div>
            <div class="info-box"><span class="text-warning" style="font-weight:600">⚠️ 形近：</span>${formatPosText(target.confuse)}</div>
          </div>
          <div class="text-xs text-muted">${escapeHtml(target.ex)} — ${escapeHtml(target.cn)}</div>
          ${
            qTrans
              ? `<div class="quiz-trans-box">
                   <div class="text-xs text-primary" style="font-weight:600">✍️ 六级汉译英示例</div>
                   <div class="text-xs">${escapeHtml(qTrans.zh)}</div>
                   <div class="text-xs text-muted">${highlightTransEn(qTrans.en, qTrans.hl, target.word)}</div>
                 </div>`
              : ''
          }
          <div>
            <button id="next-quiz-btn" type="button" class="btn btn-sm btn-primary">下一题 →</button>
          </div>
        `;
        const nextQBtn = document.getElementById('next-quiz-btn');
        if (nextQBtn) {
          nextQBtn.onclick = () => {
            buildQuizQuestion();
            renderVocab();
          };
        }
      }
    } else {
      fcView.classList.add('hidden');
      qzView.classList.add('hidden');
      lsView.classList.remove('hidden');

      if (deck.length === 0) {
        const hasQuery = !!(state.searchQuery && state.searchQuery.trim());
        const safeQ = escapeHtml(state.searchQuery.trim());
        lsView.innerHTML = hasQuery
          ? `<div class="list-row"><div class="empty-state">
               <div style="font-size:1rem;font-weight:600">未找到匹配单词 🔍</div>
               <div class="text-xs text-muted">当前搜索词 “${safeQ}” 在该分组下无匹配项</div>
               <button id="clear-search-btn" type="button" class="btn btn-sm btn-ghost">清空搜索</button>
             </div></div>`
          : `<div class="list-row"><div class="empty-state">
               <div style="font-size:1rem;font-weight:600">错词本目前为空 🎉</div>
               <div class="text-xs text-muted">点击上方「全部词库」返回背词，或将模糊/答错的词加入错词本</div>
               <button id="back-all-vocab-btn" type="button" class="btn btn-sm btn-primary-soft">返回全部词库</button>
             </div></div>`;
        const clearBtn = document.getElementById('clear-search-btn');
        if (clearBtn) {
          clearBtn.onclick = () => {
            state.searchQuery = '';
            const si = document.getElementById('vocab-search');
            if (si) si.value = '';
            persist();
            renderVocab();
          };
        }
        const backAllBtn = document.getElementById('back-all-vocab-btn');
        if (backAllBtn) {
          backAllBtn.onclick = () => {
            state.vocabCategory = '全部词库';
            state.weakOnly = false;
            state.cardIndex = 0;
            state.showCardBack = false;
            persist();
            if (state.vocabMode === 'quiz') buildQuizQuestion();
            renderVocab();
          };
        }
        updateHeaderStats();
        return;
      }

      lsView.innerHTML = '';
      deck.forEach((item, idx) => {
        const isMastered = !!state.masteredVocab[item.word];
        const isWeak = !!state.weakVocab[item.word];
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'list-row';
        row.setAttribute('data-list-word', item.word);
        row.dataset.listWord = item.word;
        row.innerHTML = `
          <div class="list-row-top">
            <div class="list-word-info">
              <span class="list-word">${escapeHtml(item.word)}</span>
              <span class="text-xs ipa text-muted">${escapeHtml(item.ipa)}</span>
              <span class="pos-group">${renderPosBadges(item.pos, false)}</span>
            </div>
            <div class="tag-group">
              ${isMastered ? '<span class="tag tag-success">已掌握</span>' : ''}
              ${isWeak ? '<span class="tag tag-error">错词本</span>' : ''}
            </div>
          </div>
          <div class="list-mean">${formatPosText(item.mean)}</div>
          <div class="text-xs">⚡ ${escapeHtml(item.hook)}</div>
          <div class="text-xs text-muted">⚠️ ${formatPosText(item.confuse)}</div>
        `;
        row.onclick = () => {
          setReturnContext({
            source: 'list',
            label: '← 返回词表总览',
            hint: `回到「${item.word}」所在列表位置（可按 Esc 或浏览器返回）`,
            vocabMode: 'list',
            vocabCategory: state.vocabCategory,
            weakOnly: state.weakOnly,
            rootFilter: state.rootFilter,
            searchQuery: state.searchQuery,
            scrollY: captureScrollY(),
            anchorWord: item.word
          });
          state.vocabMode = 'flashcard';
          state.cardIndex = idx;
          state.showCardBack = true;
          persist();
          renderVocab();
          scrollFlashcardIntoView();
        };
        lsView.appendChild(row);
      });
    }

    updateHeaderStats();
  }

  function shortChineseMean(meanStr) {
    let text = String(meanStr || '').trim();
    text = text.replace(/^(?:(?:n\.\(pl\.\)|v\.-ing|v\.-ed|v-ing|v-ed|adj\.|adv\.|prep\.|conj\.|phr\.|vt\.|vi\.|v\.|n\.)(?:\/(?:n\.\(pl\.\)|v\.-ing|v\.-ed|v-ing|v-ed|adj\.|adv\.|prep\.|conj\.|phr\.|vt\.|vi\.|v\.|n\.))*\s*)+/, '');
    text = text.split(/[；;]/)[0].replace(/⚠️\s*/g, '').replace(/（[^）]*）/g, '').trim();
    return text.length > 14 ? text.slice(0, 13) + '…' : text;
  }

  function renderRootFamilies(container) {
    if (!container) return;
    const isWeakScope = state.vocabCategory === '错词本' || state.weakOnly;
    const q = (state.searchQuery || '').trim().toLowerCase();

    const baseMatched = ROOT_FAMILIES.filter(fam => {
      if (isWeakScope && !fam.words.some(w => state.weakVocab[w])) return false;
      if (!q) return true;
      if (
        fam.root.toLowerCase().includes(q) ||
        fam.meaning.toLowerCase().includes(q) ||
        fam.summary.toLowerCase().includes(q)
      ) {
        return true;
      }
      return fam.words.some(w => {
        if (w.toLowerCase().includes(q)) return true;
        const item = VOCAB_BY_WORD.get(w);
        if (!item) return false;
        return (
          (item.mean && item.mean.toLowerCase().includes(q)) ||
          (item.root && item.root.toLowerCase().includes(q)) ||
          (item.hook && item.hook.toLowerCase().includes(q))
        );
      });
    });

    const multiMatched = baseMatched.filter(f => f.tier === 'multi').length;
    const singleMatched = baseMatched.filter(f => f.tier === 'single').length;
    const etymMatched = baseMatched.filter(f => f.tier === 'etym').length;
    const allMatched = baseMatched.length;
    const visibleFamilies = state.rootFilter === 'all'
      ? baseMatched
      : baseMatched.filter(f => f.tier === state.rootFilter);

    const uniqueWords = new Set();
    visibleFamilies.forEach(fam => fam.words.forEach(w => uniqueWords.add(w)));
    let masteredUnique = 0;
    uniqueWords.forEach(w => {
      if (state.masteredVocab[w]) masteredUnique++;
    });

    const statusEl = document.getElementById('vocab-status-text');
    if (statusEl) {
      statusEl.textContent = `当前显示：${visibleFamilies.length} 组词根家族 · 涉及 ${uniqueWords.size} 词（已掌握 ${masteredUnique} 词）`;
    }

    const toolbarHtml = `
      <div class="roots-toolbar">
        <div class="roots-filter-group">
          <button type="button" data-root-filter="multi" class="btn btn-sm ${state.rootFilter === 'multi' ? 'btn-primary' : 'btn-ghost'}">🔥 多词联动 (${multiMatched})</button>
          <button type="button" data-root-filter="single" class="btn btn-sm ${state.rootFilter === 'single' ? 'btn-primary' : 'btn-ghost'}">🌱 经典独根 (${singleMatched})</button>
          <button type="button" data-root-filter="etym" class="btn btn-sm ${state.rootFilter === 'etym' ? 'btn-primary' : 'btn-ghost'}">🧩 词源合成 (${etymMatched})</button>
          <button type="button" data-root-filter="all" class="btn btn-sm ${state.rootFilter === 'all' ? 'btn-primary' : 'btn-ghost'}">📚 全部${VOCAB_BANK.length}词 (${allMatched})</button>
        </div>
        <span class="text-xs text-muted">点击任意单词芯片直达完整记忆卡</span>
      </div>
    `;

    let bodyHtml = '';
    if (visibleFamilies.length === 0) {
      if (isWeakScope && allMatched === 0 && !q) {
        bodyHtml = `<div class="empty-state">
          <div style="font-size:1rem;font-weight:600">错词本目前为空 🎉</div>
          <div class="text-xs text-muted">点击上方「全部词库」返回背词，或将模糊/答错的词加入错词本</div>
          <button id="roots-back-all-btn" type="button" class="btn btn-sm btn-primary-soft">返回全部词库</button>
        </div>`;
      } else if (q && allMatched === 0) {
        bodyHtml = `<div class="empty-state">
          <div style="font-size:1rem;font-weight:600">未找到匹配词根或单词 🔍</div>
          <div class="text-xs text-muted">当前搜索词 “${escapeHtml(state.searchQuery.trim())}” 暂无匹配项</div>
          <button id="roots-clear-search-btn" type="button" class="btn btn-sm btn-ghost">清空搜索</button>
        </div>`;
      } else {
        bodyHtml = `<div class="empty-state">
          <div style="font-size:1rem;font-weight:600">当前子筛选下暂无匹配词根</div>
          <div class="text-xs text-muted">可切换查看全部词根分组（共 ${allMatched} 组匹配）</div>
          <button id="roots-show-all-btn" type="button" class="btn btn-sm btn-primary-soft">查看全部词根</button>
        </div>`;
      }
    } else {
      const cardsHtml = visibleFamilies.map(fam => {
        const orderedWords = isWeakScope
          ? [...fam.words].sort((a, b) => (state.weakVocab[b] ? 1 : 0) - (state.weakVocab[a] ? 1 : 0))
          : fam.words;
        const famMastered = fam.words.filter(w => state.masteredVocab[w]).length;
        const famWeak = fam.words.filter(w => state.weakVocab[w]).length;

        const famLabel = `${fam.root} · ${fam.meaning}`;
        const chipsHtml = orderedWords.map(w => {
          const item = VOCAB_BY_WORD.get(w);
          const isM = !!state.masteredVocab[w];
          const isW = !!state.weakVocab[w];
          const statusCls = isM ? ' is-mastered' : isW ? ' is-weak' : '';
          const icon = isM ? '✓ ' : isW ? '⚠ ' : '';
          const shortMean = item ? shortChineseMean(item.mean) : '';
          return `<button type="button" data-root-word="${escapeHtml(w)}" data-root-family="${escapeHtml(fam.id)}" data-root-label="${escapeHtml(famLabel)}" class="root-word-chip${statusCls}" title="点击查看 ${escapeHtml(w)} 完整记忆卡">
            <span class="root-chip-word">${icon}${escapeHtml(w)}</span>
            <span class="root-chip-mean">${escapeHtml(shortMean)}</span>
          </button>`;
        }).join('');

        let detailsHtml = '';
        if (fam.tier === 'multi') {
          const detailItems = orderedWords.map(w => {
            const item = VOCAB_BY_WORD.get(w);
            if (!item) return '';
            return `<div class="root-detail-item"><strong>${escapeHtml(w)}</strong>：${formatPosText(item.root)}<div class="text-xs text-muted" style="margin-top:3px">⚡ ${escapeHtml(item.hook)}</div></div>`;
          }).join('');
          detailsHtml = `<details class="root-details"><summary>展开原词逐条词根拆解（${orderedWords.length} 词）</summary><div class="root-detail-list">${detailItems}</div></details>`;
        }

        return `
          <article class="root-card" data-root-family="${escapeHtml(fam.id)}">
            <div class="root-card-head">
              <div class="root-title-group">
                <span class="root-badge">${escapeHtml(fam.root)}</span>
                <span class="root-meaning">${escapeHtml(fam.meaning)}</span>
              </div>
              <span class="root-progress">${famMastered} / ${fam.words.length} 已掌握${famWeak ? ` · 错词 ${famWeak}` : ''}</span>
            </div>
            <div class="root-word-chips">${chipsHtml}</div>
            <div class="root-summary">${formatPosText(fam.summary)}</div>
            ${detailsHtml}
          </article>
        `;
      }).join('');
      bodyHtml = `<div class="roots-grid">${cardsHtml}</div>`;
    }

    container.innerHTML = toolbarHtml + bodyHtml;

    container.querySelectorAll('[data-root-filter]').forEach(btn => {
      btn.onclick = () => {
        const nextFilter = btn.dataset.rootFilter;
        if (['multi', 'single', 'etym', 'all'].includes(nextFilter)) {
          state.rootFilter = nextFilter;
          persist();
          renderVocab();
        }
      };
    });

    container.querySelectorAll('[data-root-word]').forEach(btn => {
      btn.onclick = () => {
        const targetWord = btn.dataset.rootWord;
        if (!VOCAB_BY_WORD.has(targetWord)) return;
        setReturnContext({
          source: 'roots',
          label: '← 返回词根家族',
          hint: btn.dataset.rootLabel
            ? `回到「${btn.dataset.rootLabel}」原位置（可按 Esc 或浏览器返回）`
            : '回到词根家族原位置（可按 Esc 或浏览器返回）',
          vocabMode: 'roots',
          vocabCategory: state.vocabCategory,
          weakOnly: state.weakOnly,
          rootFilter: state.rootFilter,
          searchQuery: state.searchQuery,
          scrollY: captureScrollY(),
          anchorFamilyId: btn.dataset.rootFamily || '',
          anchorWord: targetWord
        });
        if ((state.vocabCategory === '错词本' || state.weakOnly) && !state.weakVocab[targetWord]) {
          state.vocabCategory = '全部词库';
          state.weakOnly = false;
        }
        state.searchQuery = '';
        const searchInput = document.getElementById('vocab-search');
        if (searchInput) searchInput.value = '';
        state.vocabMode = 'flashcard';
        const targetDeck = getFilteredVocab();
        const foundIdx = targetDeck.findIndex(w => w.word === targetWord);
        state.cardIndex = foundIdx >= 0 ? foundIdx : 0;
        state.showCardBack = true;
        persist();
        renderVocab();
        scrollFlashcardIntoView();
      };
    });

    const backAllBtn = document.getElementById('roots-back-all-btn');
    if (backAllBtn) {
      backAllBtn.onclick = () => {
        state.vocabCategory = '全部词库';
        state.weakOnly = false;
        state.cardIndex = 0;
        state.showCardBack = false;
        persist();
        renderVocab();
      };
    }

    const clearSearchBtn = document.getElementById('roots-clear-search-btn');
    if (clearSearchBtn) {
      clearSearchBtn.onclick = () => {
        state.searchQuery = '';
        const si = document.getElementById('vocab-search');
        if (si) si.value = '';
        persist();
        renderVocab();
      };
    }

    const showAllBtn = document.getElementById('roots-show-all-btn');
    if (showAllBtn) {
      showAllBtn.onclick = () => {
        state.rootFilter = 'all';
        persist();
        renderVocab();
      };
    }
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) btn.textContent = t === 'light' ? '☀️ 浅色' : '🌙 深色';
  }

  function bindClick(id, fn) {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  }

  function bindSyncControls() {
    const drawer = document.getElementById('sync-drawer');
    const passInput = document.getElementById('sync-passphrase-input');
    const feedback = document.getElementById('sync-feedback');
    const io = document.getElementById('sync-data-io');
    const backupMsg = document.getElementById('sync-backup-msg');

    if (passInput) passInput.value = state.syncPassphrase || '';

    bindClick('toggle-sync-drawer-btn', () => {
      if (drawer) drawer.classList.toggle('hidden');
    });

    bindClick('gen-passphrase-btn', () => {
      const words = ['cet6', 'spark', 'maple', 'ridge', 'pearl', 'atlas', 'swift', 'crest'];
      const pick = () => words[Math.floor(Math.random() * words.length)];
      const code = `${pick()}-${pick()}-${Math.floor(100 + Math.random() * 900)}`;
      if (passInput) passInput.value = code;
      if (feedback) feedback.textContent = `已生成随机口令「${code}」，点击「连接并同步」即可启用；然后点击「复制手机同步链接」发给手机端。`;
    });

    bindClick('connect-sync-btn', () => {
      const code = passInput ? passInput.value.trim() : '';
      if (code.length < 4) {
        if (feedback) feedback.textContent = '⚠️ 同步口令至少需要 4 个字符（建议使用字母+数字组合，如 cet6-2026）。';
        return;
      }
      state.syncPassphrase = code;
      syncRuntime.serverVersion = 0;
      persist();
      if (feedback) {
        feedback.textContent = `已绑定口令「${maskPassphrase(code)}」，正在与云端合并进度…`;
      }
      startSyncLoop();
    });

    bindClick('disconnect-sync-btn', () => {
      state.syncPassphrase = '';
      syncRuntime.serverVersion = 0;
      syncRuntime.dirty = false;
      stopSyncLoop();
      persist();
      if (passInput) passInput.value = '';
      if (feedback) feedback.textContent = '已断开云端同步，后续进度仅保存在本地浏览器。';
      renderSyncStatus();
    });

    bindClick('sync-now-btn', () => {
      syncWithServer({ forcePush: true });
    });

    bindClick('copy-sync-link-btn', async () => {
      if (!state.syncPassphrase) return;
      const snap = encodeUrlSnapshot(state.wordLog);
      let link = `${location.origin}${location.pathname}#sync=${encodeURIComponent(state.syncPassphrase)}`;
      if (snap) link += `&d=${encodeURIComponent(snap)}`;
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(link);
          copied = true;
        }
      } catch {}
      if (drawer && drawer.classList.contains('hidden')) drawer.classList.remove('hidden');
      if (feedback) {
        feedback.innerHTML = copied
          ? `✓ 已复制手机直连链接${snap ? '（已附带全部进度快照）' : ''}！直接发到手机微信/Safari 打开即可秒同步并加入实时通道：<br><code>${escapeHtml(link)}</code>`
          : `请手动复制下方链接到手机浏览器打开：<br><code>${escapeHtml(link)}</code>`;
      }
    });

    bindClick('export-progress-btn', async () => {
      if (!io) return;
      const payload = JSON.stringify({ v: 2, wordLog: state.wordLog });
      io.value = payload;
      io.focus();
      io.select();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(payload);
      } catch {}
      if (backupMsg) backupMsg.textContent = `✓ 已导出（共 ${Object.keys(state.wordLog).length} 条记录）`;
    });

    bindClick('import-progress-btn', () => {
      if (!io) return;
      try {
        const parsed = JSON.parse((io.value || '').trim());
        if (!isPlainObject(parsed)) throw new Error('Invalid');
        let incoming = {};
        if (isPlainObject(parsed.wordLog)) {
          incoming = sanitizeWordLog(parsed.wordLog);
        } else {
          const ts = monotonicTs();
          if (Array.isArray(parsed.m)) parsed.m.forEach(w => { if (VALID_WORDS.has(w)) incoming[w] = { s: 'mastered', ts }; });
          if (Array.isArray(parsed.w)) parsed.w.forEach(w => { if (VALID_WORDS.has(w) && !incoming[w]) incoming[w] = { s: 'weak', ts }; });
        }
        const res = mergeWordLogs(state.wordLog, incoming);
        applyMergedWordLog(res.merged, true);
        scheduleSyncPush(60);
        if (backupMsg) backupMsg.textContent = `✓ 已导入合并（当前已掌握 ${Object.keys(state.masteredVocab).length} 词）`;
      } catch {
        if (backupMsg) backupMsg.textContent = '✗ 备份 JSON 格式无效，请检查粘贴内容';
      }
    });
  }

  function applyHashRoomIfPresent() {
    const hash = window.location.hash || '';
    if (!hash || (!hash.includes('sync=') && !hash.includes('room='))) return;
    try {
      const params = new URLSearchParams(hash.slice(1));
      const rawCode = params.get('sync') || params.get('room') || '';
      const code = rawCode.trim();
      const snap = params.get('d');
      let changed = false;

      if (snap) {
        const decodedSnap = decodeUrlSnapshot(snap);
        if (decodedSnap) {
          const res = mergeWordLogs(state.wordLog, decodedSnap);
          if (res.remoteChangedLocal) {
            applyMergedWordLog(res.merged, true);
            syncRuntime.dirty = true;
            changed = true;
          }
        }
      }

      if (code.length >= 4 && code !== state.syncPassphrase) {
        state.syncPassphrase = code;
        syncRuntime.serverVersion = 0;
        persist();
        changed = true;
      }

      if (snap && code.length >= 4) {
        try {
          history.replaceState(null, '', `${location.pathname}${location.search}#sync=${encodeURIComponent(code)}`);
        } catch {}
      }

      if (changed) renderSyncStatus();
    } catch {}
  }

  function initApp() {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((reg) => reg.unregister());
      }).catch(() => {});
    }
    if (typeof caches !== 'undefined' && caches.keys) {
      caches.keys().then((keys) => {
        keys.forEach((k) => { if (k.startsWith('cet6')) caches.delete(k); });
      }).catch(() => {});
    }

    const savedTheme = (() => {
      try { return localStorage.getItem(THEME_STORAGE_KEY); } catch { return null; }
    })();
    applyTheme(savedTheme || 'light');

    bindClick('theme-toggle-btn', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      const next = cur === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch {}
    });

    applyHashRoomIfPresent();
    window.addEventListener('hashchange', () => {
      applyHashRoomIfPresent();
      const passInput = document.getElementById('sync-passphrase-input');
      if (passInput) passInput.value = state.syncPassphrase || '';
      startSyncLoop();
    });

    bindClick('mode-flashcard-btn', () => {
      clearReturnContext();
      state.vocabMode = 'flashcard';
      persist();
      renderVocab();
    });
    bindClick('mode-quiz-btn', () => {
      clearReturnContext();
      state.vocabMode = 'quiz';
      buildQuizQuestion();
      persist();
      renderVocab();
    });
    bindClick('mode-list-btn', () => {
      clearReturnContext();
      state.vocabMode = 'list';
      persist();
      renderVocab();
    });
    bindClick('mode-roots-btn', () => {
      clearReturnContext();
      state.vocabMode = 'roots';
      persist();
      renderVocab();
    });
    bindClick('shuffle-vocab-btn', () => {
      workingDeck = [...workingDeck].sort(() => Math.random() - 0.5);
      state.cardIndex = 0;
      state.showCardBack = false;
      if (state.vocabMode === 'quiz') buildQuizQuestion();
      renderVocab();
    });
    bindClick('prev-card-btn', () => {
      const len = getFilteredVocab().length;
      if (!len) return;
      state.cardIndex = (state.cardIndex - 1 + len) % len;
      state.showCardBack = false;
      persist();
      renderVocab();
    });
    bindClick('next-card-btn', () => {
      const len = getFilteredVocab().length;
      if (!len) return;
      state.cardIndex = (state.cardIndex + 1) % len;
      state.showCardBack = false;
      persist();
      renderVocab();
    });
    bindClick('clear-mark-btn', () => {
      const deck = getFilteredVocab();
      const idx = Math.min(state.cardIndex, Math.max(0, deck.length - 1));
      const item = deck[idx];
      if (!item) return;
      setWordStatus(item.word, 'none');
      const nextDeck = getFilteredVocab();
      state.cardIndex = nextDeck.length ? idx % nextDeck.length : 0;
      persist();
      renderVocab();
    });
    bindClick('mark-weak-btn', () => {
      const deck = getFilteredVocab();
      if (!deck.length) return;
      const idx = Math.min(state.cardIndex, deck.length - 1);
      const item = deck[idx];
      if (!item) return;
      setWordStatus(item.word, 'weak');
      state.cardIndex = (idx + 1) % deck.length;
      state.showCardBack = false;
      persist();
      renderVocab();
    });
    bindClick('mark-known-btn', () => {
      const deck = getFilteredVocab();
      if (!deck.length) return;
      const idx = Math.min(state.cardIndex, deck.length - 1);
      const item = deck[idx];
      if (!item) return;
      setWordStatus(item.word, 'mastered');
      const nextDeck = getFilteredVocab();
      state.cardIndex = nextDeck.length
        ? (state.weakOnly ? idx % nextDeck.length : (idx + 1) % nextDeck.length)
        : 0;
      state.showCardBack = false;
      persist();
      renderVocab();
    });

    const vocabSearchInput = document.getElementById('vocab-search');
    if (vocabSearchInput) {
      vocabSearchInput.value = state.searchQuery || '';
      vocabSearchInput.oninput = e => {
        state.searchQuery = e.target.value;
        state.cardIndex = 0;
        state.showCardBack = false;
        persist();
        if (state.vocabMode === 'quiz') buildQuizQuestion();
        renderVocab();
      };
    }

    document.addEventListener('keydown', e => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }
      if (state.vocabMode !== 'flashcard') return;
      if (e.key === 'Escape' && returnContext) {
        e.preventDefault();
        performReturnBack(false);
        return;
      }
      const deck = getFilteredVocab();
      if (!deck.length) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.cardIndex = (state.cardIndex - 1 + deck.length) % deck.length;
        state.showCardBack = false;
        persist();
        renderVocab();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.cardIndex = (state.cardIndex + 1) % deck.length;
        state.showCardBack = false;
        persist();
        renderVocab();
      } else if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        state.showCardBack = !state.showCardBack;
        persist();
        renderVocab();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncWithServer({ forcePush: syncRuntime.dirty, pull: true });
      }
    });
    window.addEventListener('online', () => {
      syncWithServer({ forcePush: syncRuntime.dirty, pull: true });
    });
    window.addEventListener('popstate', () => {
      if (ignoreNextPopstate) {
        ignoreNextPopstate = false;
        return;
      }
      if (returnContext && state.vocabMode === 'flashcard') {
        performReturnBack(true);
      }
    });

    bindSyncControls();
    updateCountdown();
    renderVocab();
    updateHeaderStats();
    startSyncLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();
