// Offline Pure-JS QR Code Generator (ISO/IEC 18004 Byte Mode, Versions 1-20, ECC L/M)
(function (root) {
  "use strict";

  // Galois Field GF(256) with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // Version tables for ECC Level M (index 1..20): [totalCodewords, ecPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2]
  // Using official ISO/IEC 18004 Table 9 for Level M (robust balance of density & error correction)
  const TABLE_M = [
    null,
    [26, 10, 1, 16, 0, 0],
    [44, 16, 1, 28, 0, 0],
    [70, 26, 1, 44, 0, 0],
    [100, 18, 2, 32, 0, 0],
    [134, 24, 2, 43, 0, 0],
    [172, 16, 4, 27, 0, 0],
    [196, 18, 4, 31, 0, 0],
    [242, 22, 2, 38, 2, 39],
    [292, 22, 3, 36, 2, 37],
    [346, 26, 4, 43, 1, 44],
    [404, 30, 1, 50, 4, 51],
    [466, 22, 6, 36, 2, 37],
    [532, 22, 8, 37, 1, 38],
    [581, 24, 4, 40, 5, 41],
    [655, 24, 5, 41, 5, 42],
    [733, 28, 7, 45, 3, 46],
    [815, 28, 10, 46, 1, 47],
    [901, 26, 9, 43, 4, 44],
    [991, 26, 3, 44, 11, 45],
    [1085, 26, 3, 41, 13, 42]
  ];

  // Alignment pattern center positions per version (versions 1..20)
  const ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74],
    [6, 30, 54, 78],
    [6, 30, 56, 82],
    [6, 30, 58, 86],
    [6, 34, 62, 90]
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v < TABLE_M.length; v++) {
      const [, , g1c, g1d, g2c, g2d] = TABLE_M[v];
      const totalDataBytes = g1c * g1d + g2c * g2d;
      const headerBits = 4 + (v <= 9 ? 8 : 16);
      const maxBytes = Math.floor((totalDataBytes * 8 - headerBits) / 8);
      if (byteLen <= maxBytes) return v;
    }
    throw new Error("QR payload too long: " + byteLen + " bytes");
  }

  function buildDataCodewords(bytes, version) {
    const [, ecPerBlock, g1c, g1d, g2c, g2d] = TABLE_M[version];
    const totalDataBytes = g1c * g1d + g2c * g2d;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Mode 0100 = Byte
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator up to 4 zeros
    const capacityBits = totalDataBytes * 8;
    const termLen = Math.min(4, capacityBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let val = 0;
      for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
      codewords.push(val);
    }
    let padIdx = 0;
    while (codewords.length < totalDataBytes) {
      codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx++;
    }

    // Split into blocks and compute RS error correction
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1c; i++) {
      const blk = codewords.slice(offset, offset + g1d);
      offset += g1d;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsComputeRemainder(blk, ecPerBlock)));
    }
    for (let i = 0; i < g2c; i++) {
      const blk = codewords.slice(offset, offset + g2d);
      offset += g2d;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsComputeRemainder(blk, ecPerBlock)));
    }

    // Interleave data codewords, then EC codewords
    const finalBytes = [];
    const maxDataLen = Math.max(g1d, g2d);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) finalBytes.push(blk[i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const ec of ecBlocks) {
        finalBytes.push(ec[i]);
      }
    }
    return finalBytes;
  }

  function createMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

    function setFn(r, c, dark) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = dark ? 1 : 0;
        isFunction[r][c] = 1;
      }
    }

    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const dark = dist !== 2 && dist !== 4;
          setFn(r, c, dark);
        }
      }
    }

    function drawAlignment(cr, cc) {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setFn(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }

    // Finders
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const pos = ALIGN_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const r = pos[i];
        const c = pos[j];
        if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) continue;
        drawAlignment(r, c);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFn(6, i, i % 2 === 0);
      setFn(i, 6, i % 2 === 0);
    }

    // Dark module + reserve format areas
    setFn(size - 8, 8, true);
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        isFunction[8][i] = 1;
        isFunction[i][8] = 1;
      }
      if (i < 8) {
        isFunction[8][size - 1 - i] = 1;
        isFunction[size - 1 - i][8] = 1;
      }
    }

    // Version info (>= 7)
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const dark = ((bits >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFn(a, b, dark);
        setFn(b, a, dark);
      }
    }

    return { size, modules, isFunction };
  }

  function placeCodewords(matrix, codewords) {
    const { size, modules, isFunction } = matrix;
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunction[r][c]) {
            let dark = false;
            if (bitIndex < totalBits) {
              dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
              bitIndex++;
            }
            modules[r][c] = dark ? 1 : 0;
          }
        }
      }
    }
  }

  function applyMask(modules, isFunction, maskPattern) {
    const size = modules.length;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (isFunction[r][c]) continue;
        let invert = false;
        switch (maskPattern) {
          case 0: invert = (r + c) % 2 === 0; break;
          case 1: invert = r % 2 === 0; break;
          case 2: invert = c % 3 === 0; break;
          case 3: invert = (r + c) % 3 === 0; break;
          case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: invert = ((r * c) % 2 + (r * c) % 3) === 0; break;
          case 6: invert = (((r * c) % 2 + (r * c) % 3) % 2) === 0; break;
          case 7: invert = (((r + c) % 2 + (r * c) % 3) % 2) === 0; break;
        }
        if (invert) modules[r][c] ^= 1;
      }
    }
  }

  function writeFormatBits(modules, maskPattern) {
    const size = modules.length;
    // ECC Level M = 00 -> data = (0b00 << 3) | maskPattern
    const data = maskPattern & 7;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;

    // First copy (around top-left finder): bits 14 down to 0
    for (let i = 0; i < 15; i++) {
      const bit = (bits >>> (14 - i)) & 1;
      if (i < 6) modules[8][i] = bit;
      else if (i === 6) modules[8][7] = bit;
      else if (i === 7) modules[8][8] = bit;
      else if (i === 8) modules[7][8] = bit;
      else modules[14 - i][8] = bit;
    }

    // Second copy (bottom-left col 8 & top-right row 8): bits 14 down to 0
    for (let i = 0; i < 15; i++) {
      const bit = (bits >>> (14 - i)) & 1;
      if (i < 7) modules[size - 1 - i][8] = bit;
      else modules[8][size - 15 + i] = bit;
    }
  }

  function penaltyScore(modules) {
    const size = modules.length;
    let score = 0;

    // Rule 1: 5+ consecutive same-color modules in row/col
    for (let r = 0; r < size; r++) {
      let runColor = -1, runLen = 0;
      for (let c = 0; c < size; c++) {
        if (modules[r][c] === runColor) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runColor = modules[r][c];
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runColor = -1, runLen = 0;
      for (let r = 0; r < size; r++) {
        if (modules[r][c] === runColor) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runColor = modules[r][c];
          runLen = 1;
        }
      }
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          score += 3;
        }
      }
    }

    // Rule 3: Finder-like 1:1:3:1:1 patterns
    const checkFinderSeq = (arr) => {
      let pen = 0;
      for (let i = 0; i <= arr.length - 11; i++) {
        const p1 = arr[i]===1 && arr[i+1]===0 && arr[i+2]===1 && arr[i+3]===1 && arr[i+4]===1 && arr[i+5]===0 && arr[i+6]===1 && arr[i+7]===0 && arr[i+8]===0 && arr[i+9]===0 && arr[i+10]===0;
        const p2 = arr[i]===0 && arr[i+1]===0 && arr[i+2]===0 && arr[i+3]===0 && arr[i+4]===1 && arr[i+5]===0 && arr[i+6]===1 && arr[i+7]===1 && arr[i+8]===1 && arr[i+9]===0 && arr[i+10]===1;
        if (p1 || p2) pen += 40;
      }
      return pen;
    };
    for (let r = 0; r < size; r++) score += checkFinderSeq(modules[r]);
    for (let c = 0; c < size; c++) {
      const col = new Uint8Array(size);
      for (let r = 0; r < size; r++) col[r] = modules[r][c];
      score += checkFinderSeq(col);
    }

    // Rule 4: Dark balance
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) darkCount += modules[r][c];
    }
    const percent = (darkCount * 100) / (size * size);
    const k = Math.floor(Math.abs(percent - 50) / 5);
    score += k * 10;
    return score;
  }

  function encodeQR(text) {
    const bytes = toUtf8Bytes(String(text));
    const version = pickVersion(bytes.length);
    const codewords = buildDataCodewords(bytes, version);
    const base = createMatrix(version);
    placeCodewords(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestModules = null;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = base.modules.map((row) => new Uint8Array(row));
      applyMask(candidate, base.isFunction, mask);
      writeFormatBits(candidate, mask);
      const s = penaltyScore(candidate);
      if (s < bestScore) {
        bestScore = s;
        bestMask = mask;
        bestModules = candidate;
      }
    }

    return {
      version,
      size: base.size,
      mask: bestMask,
      modules: bestModules
    };
  }

  function renderQRToCanvas(canvas, text, opts) {
    const options = opts || {};
    const margin = typeof options.margin === "number" ? options.margin : 4;
    const targetPx = typeof options.size === "number" ? options.size : 220;
    const darkColor = options.dark || "#0f172a";
    const lightColor = options.light || "#ffffff";

    const qr = encodeQR(text);
    const totalModules = qr.size + margin * 2;
    const scale = Math.max(2, Math.floor(targetPx / totalModules));
    const dim = totalModules * scale;

    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = lightColor;
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = darkColor;
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
    }
    return qr;
  }

  function renderQRToSVG(text, opts) {
    const options = opts || {};
    const margin = typeof options.margin === "number" ? options.margin : 4;
    const darkColor = options.dark || "#0f172a";
    const lightColor = options.light || "#ffffff";
    const qr = encodeQR(text);
    const total = qr.size + margin * 2;
    const rects = [];
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          rects.push(`<rect x="${c + margin}" y="${r + margin}" width="1" height="1" fill="${darkColor}"/>`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${lightColor}"/>${rects.join("")}</svg>`;
  }

  const API = { encodeQR, renderQRToCanvas, renderQRToSVG };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  root.CET6_QR = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
