/**
 * Gerador nativo de PDF vetorial (PDF 1.4, A4 Retrato, zero dependências externas)
 * para download direto do Roteiro do Cerimonial e Lista Oficial de Músicas.
 *
 * - Texto 100% vetorial, pesquisável e nítido em qualquer zoom (fontes padrão Type 1 + WinAnsi).
 * - Paginação automática A4 Retrato com repetição do cabeçalho da tabela e numeração de páginas.
 * - Funciona offline no navegador (desktop e celular) sem precisar abrir a janela de impressão.
 */

import {
  buildChecklistNameResolver,
  buildProtocolCode,
  formatDateBR,
  formatDeadlineWhatsApp,
  formatPortugueseTitleCase,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  slugify,
  stripFileExtension,
} from './audioUtils.js';

export const PAGE_W = 595.28; // A4 Retrato largura em pontos (210 mm)
export const PAGE_H = 841.89; // A4 Retrato altura em pontos (297 mm)
export const MARGIN_X = 31;
export const MARGIN_TOP = 28;
export const MARGIN_BOTTOM = 38;
export const CONTENT_W = PAGE_W - MARGIN_X * 2;

// Mapeamento de pontuações Unicode para códigos WinAnsi (Windows-1252)
const WIN_ANSI_EXTRA = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function toWinAnsiByte(codePoint) {
  if (codePoint >= 0x20 && codePoint <= 0x7e) return codePoint;
  if (codePoint >= 0xa0 && codePoint <= 0xff) return codePoint;
  if (WIN_ANSI_EXTRA[codePoint] !== undefined) return WIN_ANSI_EXTRA[codePoint];
  return null;
}

/**
 * Converte string JS em literal PDF WinAnsi seguro (ASCII puro com escapes octais),
 * garantindo fidelidade nos acentos do português e offsets exatos na tabela xref.
 */
function encodePdfText(raw) {
  const input = String(raw ?? '').replace(/\s+/g, ' ');
  let out = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    let byte = toWinAnsiByte(cp);
    if (byte === null) {
      // Fallback: tenta decompor acento raro para base ASCII
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (base && base.length === 1) {
        byte = toWinAnsiByte(base.codePointAt(0));
      }
    }
    if (byte === null) continue;
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out += String.fromCharCode(byte);
    } else {
      out += `\\${byte.toString(8).padStart(3, '0')}`;
    }
  }
  return out;
}

function sanitizeVisibleText(raw) {
  const input = String(raw ?? '').replace(/\s+/g, ' ');
  let out = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    if (toWinAnsiByte(cp) !== null) {
      out += ch;
    } else {
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (base && base.length === 1 && toWinAnsiByte(base.codePointAt(0)) !== null) {
        out += base;
      }
    }
  }
  return out.trim();
}

/**
 * Estimativa precisa de largura de texto (em pontos) para as fontes padrão Type 1.
 */
function measureCharFactor(ch, font) {
  if (font === 'F4') return 0.6; // Courier-Bold monoespaçada
  if (ch === ' ') return 0.28;
  if ("ilI1.,:;|!'`´·".includes(ch)) return 0.26;
  if ('jtfr()[]{}'.includes(ch)) return 0.34;
  if ('-–•/\\'.includes(ch)) return 0.38;
  if ('—'.includes(ch)) return 0.88;
  if ('mwMW@%'.includes(ch)) return 0.86;
  if ('ABCDEFGHKNOQRUVXYZÀÁÂÃÉÊÍÓÔÕÚÇ'.includes(ch)) return 0.69;
  if ('JLPT'.includes(ch)) return 0.56;
  if ('0123456789'.includes(ch)) return 0.56;
  return 0.54;
}

function measureTextWidth(text, size, font = 'F1') {
  const clean = sanitizeVisibleText(text);
  let sum = 0;
  for (const ch of clean) {
    sum += measureCharFactor(ch, font);
  }
  const weightBoost = font === 'F2' ? 1.05 : font === 'F3' ? 1.03 : 1.0;
  return sum * size * weightBoost;
}

function truncateText(text, maxWidth, size, font = 'F1') {
  const clean = sanitizeVisibleText(text);
  if (!clean) return '';
  if (measureTextWidth(clean, size, font) <= maxWidth) return clean;
  const ellipsis = '...';
  const ellW = measureTextWidth(ellipsis, size, font);
  let acc = '';
  for (const ch of clean) {
    if (measureTextWidth(acc + ch, size, font) + ellW > maxWidth) break;
    acc += ch;
  }
  return `${acc.trimEnd()}${ellipsis}`;
}

function wrapText(text, maxWidth, size, font = 'F1', maxLines = 3) {
  const clean = sanitizeVisibleText(text);
  if (!clean) return [''];
  if (measureTextWidth(clean, size, font) <= maxWidth) return [clean];

  // Quebra preferencialmente em espaços, sublinhados (_) e hífens (-)
  const tokens = clean.match(/[^\s_-]+[\s_-]*|[\s_-]+/g) || [clean];
  const lines = [];
  let current = '';

  const pushTokenHard = (token) => {
    let chunk = '';
    for (const ch of token) {
      if (measureTextWidth(chunk + ch, size, font) > maxWidth && chunk) {
        lines.push(chunk.trimEnd());
        chunk = ch;
        if (lines.length >= maxLines) return '';
      } else {
        chunk += ch;
      }
    }
    return chunk;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const candidate = current + token;
    if (measureTextWidth(candidate.trimEnd(), size, font) <= maxWidth) {
      current = candidate;
    } else if (!current) {
      current = pushTokenHard(token);
      if (lines.length >= maxLines) break;
    } else {
      lines.push(current.trimEnd());
      if (lines.length >= maxLines - 1) {
        const rest = tokens.slice(i).join('').trimStart();
        lines.push(truncateText(rest, maxWidth, size, font));
        return lines;
      }
      const trimmedToken = token.trimStart();
      if (measureTextWidth(trimmedToken.trimEnd(), size, font) <= maxWidth) {
        current = trimmedToken;
      } else {
        current = pushTokenHard(trimmedToken);
        if (lines.length >= maxLines) break;
      }
    }
  }

  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trimEnd());
  }
  return lines.length > 0 ? lines.slice(0, maxLines) : [''];
}

function fmt(n) {
  return Number(n).toFixed(2).replace(/\.00$/, '');
}

function rgbColor(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

/**
 * Canvas de página com sistema de coordenadas de cima para baixo (top-down).
 */
class PdfPageCanvas {
  constructor() {
    this.ops = [];
  }

  y(topPt) {
    return PAGE_H - topPt;
  }

  setFill(hex) {
    this.ops.push(`${rgbColor(hex)} rg`);
  }

  setStroke(hex, width = 0.75) {
    this.ops.push(`${rgbColor(hex)} RG ${fmt(width)} w`);
  }

  fillRect(x, top, w, h, hex) {
    this.setFill(hex);
    this.ops.push(`${fmt(x)} ${fmt(this.y(top + h))} ${fmt(w)} ${fmt(h)} re f`);
  }

  strokeRect(x, top, w, h, hex, lineWidth = 0.75) {
    this.setStroke(hex, lineWidth);
    this.ops.push(`${fmt(x)} ${fmt(this.y(top + h))} ${fmt(w)} ${fmt(h)} re S`);
  }

  /**
   * Retângulo com cantos arredondados usando curvas de Bézier cúbicas.
   */
  roundedRect(x, top, w, h, r, { fill, stroke, lineWidth = 0.75 } = {}) {
    const radius = Math.min(r, w / 2, h / 2);
    const k = radius * 0.55228475;
    const x0 = x;
    const x1 = x + w;
    const yTop = this.y(top);
    const yBot = this.y(top + h);

    if (fill) this.setFill(fill);
    if (stroke) this.setStroke(stroke, lineWidth);

    this.ops.push(
      `${fmt(x0 + radius)} ${fmt(yTop)} m ` +
        `${fmt(x1 - radius)} ${fmt(yTop)} l ` +
        `${fmt(x1 - radius + k)} ${fmt(yTop)} ${fmt(x1)} ${fmt(yTop - radius + k)} ${fmt(x1)} ${fmt(yTop - radius)} c ` +
        `${fmt(x1)} ${fmt(yBot + radius)} l ` +
        `${fmt(x1)} ${fmt(yBot + radius - k)} ${fmt(x1 - radius + k)} ${fmt(yBot)} ${fmt(x1 - radius)} ${fmt(yBot)} c ` +
        `${fmt(x0 + radius)} ${fmt(yBot)} l ` +
        `${fmt(x0 + radius - k)} ${fmt(yBot)} ${fmt(x0)} ${fmt(yBot + radius - k)} ${fmt(x0)} ${fmt(yBot + radius)} c ` +
        `${fmt(x0)} ${fmt(yTop - radius)} l ` +
        `${fmt(x0)} ${fmt(yTop - radius + k)} ${fmt(x0 + radius - k)} ${fmt(yTop)} ${fmt(x0 + radius)} ${fmt(yTop)} c ` +
        `${fill && stroke ? 'B' : fill ? 'f' : 'S'}`
    );
  }

  line(x1, top1, x2, top2, hex, lineWidth = 0.6) {
    this.setStroke(hex, lineWidth);
    this.ops.push(`${fmt(x1)} ${fmt(this.y(top1))} m ${fmt(x2)} ${fmt(this.y(top2))} l S`);
  }

  /**
   * Desenha um triângulo de play (▶) vetorial.
   */
  playTriangle(x, centerTop, size, hex) {
    const half = size / 2;
    const yMid = this.y(centerTop);
    this.setFill(hex);
    this.ops.push(
      `${fmt(x)} ${fmt(yMid + half)} m ` +
        `${fmt(x + size * 0.85)} ${fmt(yMid)} l ` +
        `${fmt(x)} ${fmt(yMid - half)} l h f`
    );
  }

  /**
   * Desenha um checkmark (✓) vetorial.
   */
  checkMark(x, centerTop, size, hex) {
    const yMid = this.y(centerTop);
    this.setStroke(hex, 1.15);
    this.ops.push(
      `1 J 1 j ` +
        `${fmt(x)} ${fmt(yMid)} m ` +
        `${fmt(x + size * 0.36)} ${fmt(yMid - size * 0.34)} l ` +
        `${fmt(x + size)} ${fmt(yMid + size * 0.38)} l S`
    );
  }

  /**
   * Desenha o capelo de formatura vetorial dentro do emblema do cabeçalho.
   */
  graduationCap(cx, cyTop, hex) {
    const cy = this.y(cyTop);
    this.setStroke(hex, 1.35);
    this.ops.push(
      `1 J 1 j ` +
        // Losango superior do capelo
        `${fmt(cx)} ${fmt(cy + 6)} m ` +
        `${fmt(cx + 10.5)} ${fmt(cy + 1)} l ` +
        `${fmt(cx)} ${fmt(cy - 4)} l ` +
        `${fmt(cx - 10.5)} ${fmt(cy + 1)} l h S ` +
        // Base do capelo
        `${fmt(cx - 6)} ${fmt(cy - 1.2)} m ` +
        `${fmt(cx - 6)} ${fmt(cy - 6.2)} l ` +
        `${fmt(cx - 3)} ${fmt(cy - 8.2)} ${fmt(cx + 3)} ${fmt(cy - 8.2)} ${fmt(cx + 6)} ${fmt(cy - 6.2)} c ` +
        `${fmt(cx + 6)} ${fmt(cy - 1.2)} l S ` +
        // Borla lateral
        `${fmt(cx + 10.5)} ${fmt(cy + 1)} m ` +
        `${fmt(cx + 10.5)} ${fmt(cy - 6.5)} l S`
    );
  }

  text(raw, x, baselineTop, { font = 'F1', size = 9, color = '#0f172a', align = 'left' } = {}) {
    const clean = sanitizeVisibleText(raw);
    if (!clean) return;
    let drawX = x;
    if (align === 'center' || align === 'right') {
      const w = measureTextWidth(clean, size, font);
      drawX = align === 'center' ? x - w / 2 : x - w;
    }
    this.setFill(color);
    this.ops.push(
      `BT /${font} ${fmt(size)} Tf 1 0 0 1 ${fmt(drawX)} ${fmt(this.y(baselineTop))} Tm (${encodePdfText(clean)}) Tj ET`
    );
  }

  toStreamString() {
    return this.ops.join('\n');
  }
}

/**
 * Monta um documento PDF 1.4 binário válido a partir das páginas desenhadas.
 */
function compilePdfDocument(pageStreams, { title = 'Roteiro do Cerimonial', author = 'Formatura' } = {}) {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  // Objetos de fontes Type 1 com WinAnsiEncoding (suporte total a acentos pt-BR)
  const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  const f4Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');

  const resourcesRef = `<< /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R /F4 ${f4Id} 0 R >> >>`;

  // Reserva ID para o objeto /Pages
  const pagesObjId = addObj('');
  const pageIds = [];

  for (const streamText of pageStreams) {
    const contentId = addObj(`<< /Length ${streamText.length} >>\nstream\n${streamText}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${fmt(PAGE_W)} ${fmt(PAGE_H)}] /Resources ${resourcesRef} /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);
  const infoId = addObj(
    `<< /Title (${encodePdfText(title)}) /Author (${encodePdfText(author)}) /Creator (Sistema de Musicas de Formatura) >>`
  );

  // Monta o arquivo em bytes exatos (tudo é ASCII puro + cabeçalho binário de 4 bytes)
  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;

  const pushStr = (s) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    offset += bytes.length;
  };

  const pushRaw = (bytes) => {
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushStr('%PDF-1.4\n');
  pushRaw(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // %âãÏÓ\n

  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(offset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Monta o nome de arquivo padronizado do PDF.
 */
export function buildCeremonyPdfFilename({
  scopeTitle = 'todos',
  documentType = 'ceremony',
} = {}) {
  const prefix = documentType === 'ceremony' ? 'roteiro-cerimonial' : 'lista-musicas';
  const scopeSlug = slugify(scopeTitle || 'todos') || 'todos';
  return `${prefix}-${scopeSlug}.pdf`;
}

/**
 * Gera os bytes (Uint8Array) de um PDF A4 Retrato profissional do roteiro cerimonial.
 */
export function buildCeremonyPdfBytes({
  items = [],
  eventName = 'Formatura',
  scopeTitle = 'Todos os locais',
  documentType = 'ceremony',
  orderLabel = 'Roteiro Cerimonial',
  expectedStudentsMap = {},
  allSubmissions = null,
} = {}) {
  const resolveStudentName = buildChecklistNameResolver(
    items,
    expectedStudentsMap,
    allSubmissions
  );
  const isCeremony = documentType === 'ceremony';
  const cleanEvent = sanitizeVisibleText(eventName || 'Formatura') || 'Formatura';
  const cleanScope = sanitizeVisibleText(scopeTitle || 'Todos os locais') || 'Todos os locais';
  const kicker = isCeremony ? 'ROTEIRO OFICIAL DO CERIMONIAL' : 'LISTA OFICIAL DE MÚSICAS DE ENTRADA';
  const docTitle = isCeremony
    ? `Roteiro do Cerimonial — ${cleanEvent} (${cleanScope})`
    : `Lista de Músicas — ${cleanEvent} (${cleanScope})`;

  const distinctLocations = new Set(
    items.map((item) => String(item.location || '').trim()).filter(Boolean)
  );
  const showLocationCol = distinctLocations.size > 1 || cleanScope.toLowerCase().includes('todos');

  const countLabel = `${items.length} ${items.length === 1 ? 'formando(a)' : 'formandos'}`;
  const generatedNowIso = new Date().toISOString();
  const generatedLabel = formatDeadlineWhatsApp(generatedNowIso) || formatDateBR(generatedNowIso);

  // Definição das colunas (soma exata = 100% de CONTENT_W)
  const colDefs = [];
  if (isCeremony) {
    if (showLocationCol) {
      colDefs.push(
        { key: 'num', label: '#', pct: 5, align: 'center' },
        { key: 'check', label: 'OK', pct: 5, align: 'center' },
        { key: 'student', label: 'FORMANDO(A)', pct: 31, align: 'left' },
        { key: 'loc', label: 'LOCAL', pct: 12, align: 'left' },
        { key: 'song', label: 'MÚSICA / ÁUDIO', pct: 26, align: 'left' },
        { key: 'start', label: 'INÍCIO', pct: 11, align: 'center' },
        { key: 'dur', label: 'DURAÇÃO', pct: 10, align: 'center' }
      );
    } else {
      colDefs.push(
        { key: 'num', label: '#', pct: 5.5, align: 'center' },
        { key: 'check', label: 'OK', pct: 5.5, align: 'center' },
        { key: 'student', label: 'FORMANDO(A)', pct: 36, align: 'left' },
        { key: 'song', label: 'MÚSICA / ÁUDIO', pct: 32, align: 'left' },
        { key: 'start', label: 'INÍCIO', pct: 11, align: 'center' },
        { key: 'dur', label: 'DURAÇÃO', pct: 10, align: 'center' }
      );
    }
  } else if (showLocationCol) {
    colDefs.push(
      { key: 'num', label: '#', pct: 4.5, align: 'center' },
      { key: 'student', label: 'FORMANDO(A)', pct: 28, align: 'left' },
      { key: 'loc', label: 'LOCAL', pct: 11.5, align: 'left' },
      { key: 'song', label: 'MÚSICA / ÁUDIO', pct: 24.5, align: 'left' },
      { key: 'start', label: 'INÍCIO', pct: 10.5, align: 'center' },
      { key: 'dur', label: 'DURAÇÃO', pct: 8.5, align: 'center' },
      { key: 'status', label: 'STATUS', pct: 12.5, align: 'center' }
    );
  } else {
    colDefs.push(
      { key: 'num', label: '#', pct: 5, align: 'center' },
      { key: 'student', label: 'FORMANDO(A)', pct: 34, align: 'left' },
      { key: 'song', label: 'MÚSICA / ÁUDIO', pct: 29, align: 'left' },
      { key: 'start', label: 'INÍCIO', pct: 10.5, align: 'center' },
      { key: 'dur', label: 'DURAÇÃO', pct: 8.5, align: 'center' },
      { key: 'status', label: 'STATUS', pct: 13, align: 'center' }
    );
  }

  let runningX = MARGIN_X;
  const cols = colDefs.map((c) => {
    const w = (CONTENT_W * c.pct) / 100;
    const col = { ...c, x: runningX, w };
    runningX += w;
    return col;
  });
  const colByKey = Object.fromEntries(cols.map((c) => [c.key, c]));

  const pages = [];
  let page = null;
  let cursorY = MARGIN_TOP;
  let tableTopOnPage = 0;

  const drawTableHeader = () => {
    const headerH = 22;
    tableTopOnPage = cursorY;
    page.fillRect(MARGIN_X, cursorY, CONTENT_W, headerH, '#0f172a');
    page.fillRect(MARGIN_X, cursorY + headerH - 1.5, CONTENT_W, 1.5, '#d4a243');

    for (const col of cols) {
      const textX =
        col.align === 'center' ? col.x + col.w / 2 : col.x + 6;
      page.text(col.label, textX, cursorY + 13.8, {
        font: 'F2',
        size: 7.5,
        color: '#f8fafc',
        align: col.align,
      });
    }
    cursorY += headerH;
  };

  const closeTableBorderOnPage = () => {
    if (tableTopOnPage > 0 && cursorY > tableTopOnPage) {
      page.strokeRect(MARGIN_X, tableTopOnPage, CONTENT_W, cursorY - tableTopOnPage, '#cbd5e1', 0.65);
    }
  };

  const startNewPage = (isFirst) => {
    if (page) {
      closeTableBorderOnPage();
    }
    page = new PdfPageCanvas();
    pages.push(page);
    cursorY = MARGIN_TOP;

    // Barra dourada superior
    page.fillRect(MARGIN_X, cursorY, CONTENT_W, 3.5, '#d4a243');
    page.fillRect(MARGIN_X, cursorY, CONTENT_W * 0.35, 3.5, '#b8862b');
    cursorY += 12;

    if (isFirst) {
      // Cabeçalho principal
      const emblemSize = 36;
      page.roundedRect(MARGIN_X, cursorY, emblemSize, emblemSize, 7, {
        fill: '#0f172a',
        stroke: '#d4a243',
        lineWidth: 1,
      });
      page.graduationCap(MARGIN_X + emblemSize / 2, cursorY + emblemSize / 2 - 0.5, '#f6d37e');

      const titleX = MARGIN_X + emblemSize + 11;
      page.text(kicker, titleX, cursorY + 8, {
        font: 'F2',
        size: 7.5,
        color: '#a16207',
      });
      page.text(truncateText(cleanEvent, 290, 18, 'F2'), titleX, cursorY + 25.5, {
        font: 'F2',
        size: 18,
        color: '#0f172a',
      });
      page.text(
        truncateText(`${orderLabel} • ${countLabel}`, 310, 8.5, 'F1'),
        titleX,
        cursorY + 37,
        {
          font: 'F1',
          size: 8.5,
          color: '#475569',
        }
      );

      // Badge do escopo / local à direita
      const scopeText = truncateText(cleanScope, 155, 8.5, 'F2');
      const badgeW = Math.max(66, measureTextWidth(scopeText, 8.5, 'F2') + 20);
      const badgeH = 19;
      const badgeX = MARGIN_X + CONTENT_W - badgeW;
      page.roundedRect(badgeX, cursorY + 2, badgeW, badgeH, 9.5, {
        fill: '#0f172a',
        stroke: '#d4a243',
        lineWidth: 0.9,
      });
      page.text(scopeText, badgeX + badgeW / 2, cursorY + 14.3, {
        font: 'F2',
        size: 8.5,
        color: '#f6d37e',
        align: 'center',
      });

      page.text(`Gerado em ${generatedLabel}`, MARGIN_X + CONTENT_W, cursorY + 33.5, {
        font: 'F1',
        size: 7,
        color: '#64748b',
        align: 'right',
      });

      cursorY += 46;
      page.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, '#e2e8f0', 0.8);
      cursorY += 10;
    } else {
      // Cabeçalho compacto de continuação (páginas 2+)
      page.text(
        truncateText(`${cleanEvent} — ${cleanScope}`, 370, 9.5, 'F2'),
        MARGIN_X,
        cursorY + 9,
        {
          font: 'F2',
          size: 9.5,
          color: '#0f172a',
        }
      );
      page.text('Continuação do roteiro', MARGIN_X + CONTENT_W, cursorY + 9, {
        font: 'F1',
        size: 7.5,
        color: '#64748b',
        align: 'right',
      });
      cursorY += 16;
    }

    drawTableHeader();
  };

  startNewPage(true);

  const maxBodyBottom = PAGE_H - MARGIN_BOTTOM - 16;

  if (items.length === 0) {
    const emptyH = 38;
    page.fillRect(MARGIN_X, cursorY, CONTENT_W, emptyH, '#ffffff');
    page.text('Nenhum formando listado para este roteiro.', MARGIN_X + CONTENT_W / 2, cursorY + 22, {
      font: 'F1',
      size: 8.5,
      color: '#64748b',
      align: 'center',
    });
    cursorY += emptyH;
  } else {
    items.forEach((item, idx) => {
      const orderNum = String(idx + 1).padStart(2, '0');
      const rawStudentName = sanitizeVisibleText(resolveStudentName(item, 'Formando(a)'));
      const studentName = formatPortugueseTitleCase(rawStudentName) || rawStudentName;
      const protocol = sanitizeVisibleText(item.protocol || buildProtocolCode(item.id));
      const location = sanitizeVisibleText(item.location || '—');
      const rawFile = sanitizeVisibleText(
        item.download_filename || item.original_filename || item.songTitle || 'Áudio enviado'
      );
      const rawBaseName = sanitizeVisibleText(stripFileExtension(rawFile) || rawFile);
      const cleanSongName = formatPortugueseTitleCase(rawBaseName) || rawBaseName;
      const extMatch = String(rawFile).match(/(\.[a-z0-9]{2,5})$/i);
      const formattedFileName = extMatch ? `${cleanSongName}${extMatch[1].toLowerCase()}` : '';
      const startDisp = normalizeStartTimeDisplay(item.start_time || item.startTime) || '00:00';
      const hasCustomStart = startDisp !== '00:00';
      const durDisp =
        normalizeDurationDisplay(item.duration_formatted || item.durationFormatted) || '—';
      const isReviewed = Boolean(item.reviewed);

      // Calcula quebra de linhas para altura dinâmica sem cortes (tamanho uniforme 8.5pt)
      const studentCol = colByKey.student;
      const songCol = colByKey.song;
      const studentLines = wrapText(studentName, studentCol.w - 12, 8.5, 'F2', 3);
      const songLines = wrapText(cleanSongName, songCol.w - 12, 8.5, 'F1', 2);
      const showSubFile = Boolean(formattedFileName);

      const studentBlockH = studentLines.length * 10.4 + 10; // nome + linha protocolo
      const songBlockH = songLines.length * 10.4 + (showSubFile ? 9.5 : 0);
      const rowH = Math.max(29, Math.max(studentBlockH, songBlockH) + 10);

      // Quebra limpa de página se a linha não couber
      if (cursorY + rowH > maxBodyBottom) {
        startNewPage(false);
      }

      const rowTop = cursorY;
      const rowMid = rowTop + rowH / 2;
      const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      page.fillRect(MARGIN_X, rowTop, CONTENT_W, rowH, rowBg);
      page.line(MARGIN_X, rowTop + rowH, MARGIN_X + CONTENT_W, rowTop + rowH, '#e2e8f0', 0.5);

      // Coluna #
      const numCol = colByKey.num;
      const numBadgeW = 21;
      const numBadgeH = 15.5;
      page.roundedRect(
        numCol.x + (numCol.w - numBadgeW) / 2,
        rowMid - numBadgeH / 2,
        numBadgeW,
        numBadgeH,
        4,
        { fill: '#f1f5f9', stroke: '#cbd5e1', lineWidth: 0.55 }
      );
      page.text(orderNum, numCol.x + numCol.w / 2, rowMid + 3, {
        font: 'F2',
        size: 8.5,
        color: '#0f172a',
        align: 'center',
      });

      // Coluna OK (checkbox no modo cerimonial)
      if (colByKey.check) {
        const ckCol = colByKey.check;
        const boxSize = 12;
        page.roundedRect(
          ckCol.x + (ckCol.w - boxSize) / 2,
          rowMid - boxSize / 2,
          boxSize,
          boxSize,
          2.5,
          { fill: '#ffffff', stroke: '#64748b', lineWidth: 0.9 }
        );
      }

      // Coluna Formando(a)
      const stStartTop = rowTop + (rowH - studentBlockH) / 2 + 8;
      studentLines.forEach((lineStr, li) => {
        page.text(lineStr, studentCol.x + 6, stStartTop + li * 10.4, {
          font: 'F2',
          size: 8.5,
          color: '#0f172a',
        });
      });
      const metaY = stStartTop + (studentLines.length - 1) * 10.4 + 9.5;
      page.text(protocol, studentCol.x + 6, metaY, {
        font: 'F2',
        size: 7,
        color: '#64748b',
      });
      if (isCeremony && isReviewed) {
        const protoW = measureTextWidth(protocol, 7, 'F2');
        page.text('• Conferida', studentCol.x + 6 + protoW + 6, metaY, {
          font: 'F2',
          size: 7,
          color: '#047857',
        });
      }

      // Coluna Local (se houver mais de 1 local)
      if (colByKey.loc) {
        const locCol = colByKey.loc;
        const locLabel = truncateText(location, locCol.w - 16, 7.5, 'F2');
        const pillW = Math.min(locCol.w - 8, measureTextWidth(locLabel, 7.5, 'F2') + 10);
        const pillH = 14.5;
        page.roundedRect(locCol.x + 5, rowMid - pillH / 2, pillW, pillH, 4, {
          fill: '#f1f5f9',
          stroke: '#e2e8f0',
          lineWidth: 0.5,
        });
        page.text(locLabel, locCol.x + 5 + pillW / 2, rowMid + 2.6, {
          font: 'F2',
          size: 7.5,
          color: '#334155',
          align: 'center',
        });
      }

      // Coluna Música / Áudio
      const songStartTop = rowTop + (rowH - songBlockH) / 2 + 8;
      songLines.forEach((lineStr, li) => {
        page.text(lineStr, songCol.x + 6, songStartTop + li * 10.4, {
          font: 'F1',
          size: 8.5,
          color: '#0f172a',
        });
      });
      if (showSubFile) {
        const subY = songStartTop + (songLines.length - 1) * 10.4 + 9.2;
        page.text(truncateText(formattedFileName, songCol.w - 12, 7, 'F1'), songCol.x + 6, subY, {
          font: 'F1',
          size: 7,
          color: '#64748b',
        });
      }

      // Coluna Início
      const startCol = colByKey.start;
      if (hasCustomStart) {
        const pillW = Math.min(startCol.w - 6, 46);
        const pillH = 15.5;
        const px = startCol.x + (startCol.w - pillW) / 2;
        page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 7.5, {
          fill: '#fef3c7',
          stroke: '#d97706',
          lineWidth: 0.7,
        });
        page.playTriangle(px + 6.5, rowMid, 5.2, '#92400e');
        page.text(startDisp, px + 15, rowMid + 2.9, {
          font: 'F2',
          size: 8.5,
          color: '#92400e',
        });
      } else {
        const pillW = Math.min(startCol.w - 8, 38);
        const pillH = 15;
        const px = startCol.x + (startCol.w - pillW) / 2;
        page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 7.2, {
          fill: '#f1f5f9',
          stroke: '#e2e8f0',
          lineWidth: 0.5,
        });
        page.text(startDisp, startCol.x + startCol.w / 2, rowMid + 2.8, {
          font: 'F1',
          size: 8.5,
          color: '#475569',
          align: 'center',
        });
      }

      // Coluna Duração
      const durCol = colByKey.dur;
      page.text(durDisp, durCol.x + durCol.w / 2, rowMid + 2.9, {
        font: 'F1',
        size: 8.5,
        color: '#334155',
        align: 'center',
      });

      // Coluna Status (modo lista administrativa)
      if (colByKey.status) {
        const stCol = colByKey.status;
        const pillW = Math.min(stCol.w - 6, 58);
        const pillH = 15.5;
        const px = stCol.x + (stCol.w - pillW) / 2;
        if (isReviewed) {
          page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 7.5, {
            fill: '#dcfce7',
            stroke: '#86efac',
            lineWidth: 0.6,
          });
          page.checkMark(px + 6, rowMid, 5.5, '#166534');
          page.text('Conferida', px + 14.5, rowMid + 2.7, {
            font: 'F2',
            size: 7.5,
            color: '#166534',
          });
        } else {
          page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 7.5, {
            fill: '#fef3c7',
            stroke: '#fcd34d',
            lineWidth: 0.6,
          });
          page.text('Pendente', stCol.x + stCol.w / 2, rowMid + 2.7, {
            font: 'F2',
            size: 7.5,
            color: '#92400e',
            align: 'center',
          });
        }
      }

      cursorY += rowH;
    });
  }

  closeTableBorderOnPage();
  tableTopOnPage = 0;

  // Bloco final: legenda + assinaturas (abre nova página se não couber)
  const footerBlockNeeded = isCeremony ? 86 : 28;
  if (cursorY + footerBlockNeeded > maxBodyBottom) {
    page = new PdfPageCanvas();
    pages.push(page);
    cursorY = MARGIN_TOP + 12;
  } else {
    cursorY += 12;
  }

  // Legenda
  page.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, '#e2e8f0', 0.6);
  const legendText = isCeremony
    ? 'Legenda: Marque OK após a entrada no salão • MM:SS em destaque indica ponto de início personalizado da música.'
    : 'Legenda: MM:SS em destaque indica ponto de início personalizado • Conferida indica áudio validado pela organização.';
  page.text(legendText, MARGIN_X, cursorY + 11.5, {
    font: 'F1',
    size: 7,
    color: '#475569',
  });
  cursorY += 17;
  page.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, '#e2e8f0', 0.6);

  // Assinaturas (somente no roteiro cerimonial)
  if (isCeremony) {
    cursorY += 42;
    const gap = 36;
    const sigW = (CONTENT_W - gap) / 2;

    const leftX = MARGIN_X;
    const rightX = MARGIN_X + sigW + gap;

    page.line(leftX, cursorY, leftX + sigW, cursorY, '#94a3b8', 0.8);
    page.text('Cerimonial / Mestre de Cerimônias', leftX + sigW / 2, cursorY + 11.5, {
      font: 'F2',
      size: 8,
      color: '#0f172a',
      align: 'center',
    });
    page.text('Condução da ordem de chamada', leftX + sigW / 2, cursorY + 21.5, {
      font: 'F1',
      size: 7,
      color: '#64748b',
      align: 'center',
    });

    page.line(rightX, cursorY, rightX + sigW, cursorY, '#94a3b8', 0.8);
    page.text('Operação de Som / DJ', rightX + sigW / 2, cursorY + 11.5, {
      font: 'F2',
      size: 8,
      color: '#0f172a',
      align: 'center',
    });
    page.text('Disparo das músicas de entrada', rightX + sigW / 2, cursorY + 21.5, {
      font: 'F1',
      size: 7,
      color: '#64748b',
      align: 'center',
    });
  }

  // Rodapé em todas as páginas com numeração
  const totalPages = pages.length;
  pages.forEach((p, i) => {
    const footY = PAGE_H - 22;
    p.line(MARGIN_X, footY - 9, MARGIN_X + CONTENT_W, footY - 9, '#e2e8f0', 0.5);
    p.text(`${cleanEvent} • ${cleanScope}`, MARGIN_X, footY, {
      font: 'F1',
      size: 7,
      color: '#64748b',
    });
    p.text(`Página ${i + 1} de ${totalPages}`, MARGIN_X + CONTENT_W, footY, {
      font: 'F2',
      size: 7,
      color: '#64748b',
      align: 'right',
    });
  });

  return compilePdfDocument(
    pages.map((p) => p.toStreamString()),
    { title: docTitle, author: cleanEvent }
  );
}

export function buildCeremonyPdfBlob(options) {
  const bytes = buildCeremonyPdfBytes(options);
  return new Blob([bytes], { type: 'application/pdf' });
}

export function buildCeremonyPdfBase64(options) {
  const bytes = buildCeremonyPdfBytes(options);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function downloadCeremonyPdf(options) {
  const blob = buildCeremonyPdfBlob(options);
  const filename = buildCeremonyPdfFilename(options);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return filename;
}

export {
  PdfPageCanvas,
  compilePdfDocument,
  sanitizeVisibleText,
  measureTextWidth,
  truncateText,
  wrapText,
};
