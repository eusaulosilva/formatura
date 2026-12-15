/**
 * Gerador de QR Code 100% local (ISO/IEC 18004, Modo Byte, Correção de Erro Nível M, Versões 1–10).
 * Sem dependências externas — funciona inclusive totalmente offline.
 */

// [versão, totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
const VERSION_SPECS_M = [
  [1, 26, 10, 1, 16, 0, 0],
  [2, 44, 16, 1, 28, 0, 0],
  [3, 70, 26, 1, 44, 0, 0],
  [4, 100, 18, 2, 32, 0, 0],
  [5, 134, 24, 2, 43, 0, 0],
  [6, 172, 16, 4, 27, 0, 0],
  [7, 196, 18, 4, 31, 0, 0],
  [8, 242, 22, 2, 38, 2, 39],
  [9, 292, 22, 3, 36, 2, 37],
  [10, 346, 26, 4, 43, 1, 44],
];

const ALIGNMENT_CENTERS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

// Tabelas GF(256) com polinômio primitivo 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisTables() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsEcc(dataBytes, ecCount) {
  const gen = buildRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < dataBytes.length; i += 1) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j += 1) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function computeFormatBitsM(mask) {
  // EC Level M = 00
  const data = (0 << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function encodeDataCodewords(utf8Bytes, spec) {
  const [version, , , g1Blocks, g1Data, g2Blocks, g2Data] = spec;
  const totalDataCodewords = g1Blocks * g1Data + g2Blocks * g2Data;
  const totalBits = totalDataCodewords * 8;
  const countBits = version >= 10 ? 16 : 8;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator: Byte = 0100
  pushBits(0b0100, 4);
  pushBits(utf8Bytes.length, countBits);
  for (let i = 0; i < utf8Bytes.length; i += 1) {
    pushBits(utf8Bytes[i], 8);
  }

  // Terminator (até 4 zeros)
  const termLen = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < termLen; i += 1) bits.push(0);

  // Alinhamento em múltiplo de 8 bits
  while (bits.length % 8 !== 0) bits.push(0);

  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    bytes.push(b);
  }

  // Pad bytes alternados 0xEC, 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bytes.length < totalDataCodewords) {
    bytes.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }
  return bytes;
}

function interleaveBlocks(dataBytes, spec) {
  const [, , ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = spec;
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1Blocks; i += 1) {
    const slice = dataBytes.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(slice);
    ecBlocks.push(computeRsEcc(slice, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i += 1) {
    const slice = dataBytes.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(slice);
    ecBlocks.push(computeRsEcc(slice, ecPerBlock));
  }

  const out = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < dataBlocks.length; b += 1) {
      if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (let b = 0; b < ecBlocks.length; b += 1) {
      out.push(ecBlocks[b][i]);
    }
  }
  return out;
}

function applyMaskCondition(mask, r, c) {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function buildBaseMatrix(version) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Padrões localizadores (finder patterns) + separadores
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inside &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] || [];
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const cr = centers[i];
      const cc = centers[j];
      // Pula os 3 cantos com finder patterns
      if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist === 2 || dist === 0);
        }
      }
    }
  }

  // Áreas reservadas de formato + módulo escuro obrigatório em (size - 8, 8)
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version information (versões >= 7)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, modules, isFunc };
}

function writeFormatInfo(modules, size, mask) {
  const bits = computeFormatBitsM(mask);
  const bitAt = (idx) => (bits >> idx) & 1;

  // Cópia 1 (ao redor do finder superior esquerdo)
  for (let i = 0; i <= 5; i += 1) modules[8][i] = bitAt(14 - i);
  modules[8][7] = bitAt(8);
  modules[8][8] = bitAt(7);
  modules[7][8] = bitAt(6);
  for (let i = 9; i < 15; i += 1) modules[14 - i][8] = bitAt(14 - i);

  // Cópia 2 (inferior esquerdo + superior direito)
  for (let i = 0; i < 7; i += 1) modules[size - 1 - i][8] = bitAt(14 - i);
  for (let i = 7; i < 15; i += 1) modules[8][size - 15 + i] = bitAt(14 - i);
}

function placeCodewords(modules, isFunc, size, codewords) {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          dark = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }
}

function penaltyScore(modules, size) {
  let score = 0;
  // Regra 1: sequências >= 5 na linha/coluna
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Regra 2: blocos 2x2 da mesma cor
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  // Regra 4: proporção de módulos escuros
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const pct = (darkCount * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text) {
  const utf8Bytes = new TextEncoder().encode(String(text || ''));
  const spec = VERSION_SPECS_M.find(([version, , , g1Blocks, g1Data, g2Blocks, g2Data]) => {
    const capBytes = g1Blocks * g1Data + g2Blocks * g2Data;
    const overheadBits = 4 + (version >= 10 ? 16 : 8);
    return overheadBits + utf8Bytes.length * 8 <= capBytes * 8;
  });
  if (!spec) {
    throw new Error('URL muito longa para o QR Code.');
  }

  const version = spec[0];
  const dataCodewords = encodeDataCodewords(utf8Bytes, spec);
  const fullCodewords = interleaveBlocks(dataCodewords, spec);
  const base = buildBaseMatrix(version);
  placeCodewords(base.modules, base.isFunc, base.size, fullCodewords);

  let bestMatrix = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.modules.map((row, r) => {
      const copy = new Uint8Array(row);
      for (let c = 0; c < base.size; c += 1) {
        if (!base.isFunc[r][c] && applyMaskCondition(mask, r, c)) {
          copy[c] ^= 1;
        }
      }
      return copy;
    });
    writeFormatInfo(candidate, base.size, mask);
    const s = penaltyScore(candidate, base.size);
    if (s < bestScore) {
      bestScore = s;
      bestMatrix = candidate;
    }
  }

  return { size: base.size, modules: bestMatrix };
}

export function buildQrSvgDataUrl(text, { margin = 3, dark = '#0f172a', light = '#ffffff' } = {}) {
  const { size, modules } = generateQrMatrix(text);
  const total = size + margin * 2;
  let path = '';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        path += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
