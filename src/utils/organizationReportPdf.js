/**
 * Gerador nativo de PDF vetorial A4 (PDF 1.4, zero dependências externas)
 * para a Relação de Músicas Entregues e Pendentes destinada à Organização.
 *
 * Reutiliza as primitivas vetoriais WinAnsi de `ceremonyPdf.js` para manter
 * identidade visual, acentuação fiel em pt-BR e paginação automática limpa.
 */

import { slugify } from './audioUtils.js';
import {
  CONTENT_W,
  MARGIN_BOTTOM,
  MARGIN_TOP,
  MARGIN_X,
  PAGE_H,
  PdfPageCanvas,
  compilePdfDocument,
  measureTextWidth,
  sanitizeVisibleText,
  truncateText,
  wrapText,
} from './ceremonyPdf.js';

export function buildOrganizationPdfFilename(reportData) {
  const scopeSlug = slugify(reportData?.scopeTitle || 'todos') || 'todos';
  return `relacao-organizacao-${scopeSlug}.pdf`;
}

/**
 * Gera os bytes (Uint8Array) de um PDF A4 Retrato profissional com o panorama
 * de músicas entregues, formandos pendentes e envios fora da lista oficial.
 */
export function buildOrganizationPdfBytes(reportData) {
  const safe = reportData || {};
  const cleanEvent = sanitizeVisibleText(safe.eventName || 'Formatura') || 'Formatura';
  const cleanScope = sanitizeVisibleText(safe.scopeTitle || 'Todos os locais') || 'Todos os locais';
  const generatedLabel = sanitizeVisibleText(safe.generatedLabel || '');
  const groups = Array.isArray(safe.groups) ? safe.groups : [];
  const totals = safe.totals || {
    expected: 0,
    delivered: 0,
    pending: 0,
    unlisted: 0,
    totalReceived: 0,
    reviewed: 0,
    pct: 0,
  };
  const multiLocation = groups.length > 1;
  const docTitle = `Relação de Músicas (Entregues e Pendentes) — ${cleanEvent} (${cleanScope})`;

  const pages = [];
  let page = null;
  let cursorY = MARGIN_TOP;
  const maxBodyBottom = PAGE_H - MARGIN_BOTTOM - 16;

  // Estado da tabela ativa para fechar bordas e repetir cabeçalho ao quebrar página
  let activeTable = null; // { topY, cols, headerBg, accentHex, sectionLabel }

  const closeActiveTableBorder = () => {
    if (activeTable && cursorY > activeTable.topY) {
      page.strokeRect(
        MARGIN_X,
        activeTable.topY,
        CONTENT_W,
        cursorY - activeTable.topY,
        '#cbd5e1',
        0.65
      );
    }
  };

  const drawTableHeader = (cols, headerBg = '#0f172a', accentHex = '#d4a243') => {
    const headerH = 20;
    activeTable = { topY: cursorY, cols, headerBg, accentHex };
    page.fillRect(MARGIN_X, cursorY, CONTENT_W, headerH, headerBg);
    page.fillRect(MARGIN_X, cursorY + headerH - 1.5, CONTENT_W, 1.5, accentHex);

    for (const col of cols) {
      const textX = col.align === 'center' ? col.x + col.w / 2 : col.x + 6;
      page.text(col.label, textX, cursorY + 12.6, {
        font: 'F2',
        size: 7.2,
        color: '#f8fafc',
        align: col.align,
      });
    }
    cursorY += headerH;
  };

  const startNewPage = (isFirst, continuationLabel = '') => {
    if (page) {
      closeActiveTableBorder();
    }
    page = new PdfPageCanvas();
    pages.push(page);
    cursorY = MARGIN_TOP;

    // Barra dourada superior
    page.fillRect(MARGIN_X, cursorY, CONTENT_W, 3.5, '#d4a243');
    page.fillRect(MARGIN_X, cursorY, CONTENT_W * 0.35, 3.5, '#b8862b');
    cursorY += 12;

    if (isFirst) {
      const emblemSize = 36;
      page.roundedRect(MARGIN_X, cursorY, emblemSize, emblemSize, 7, {
        fill: '#0f172a',
        stroke: '#d4a243',
        lineWidth: 1,
      });
      page.graduationCap(MARGIN_X + emblemSize / 2, cursorY + emblemSize / 2 - 0.5, '#f6d37e');

      const titleX = MARGIN_X + emblemSize + 11;
      page.text('RELAÇÃO OFICIAL PARA A ORGANIZAÇÃO', titleX, cursorY + 8, {
        font: 'F2',
        size: 7.5,
        color: '#a16207',
      });
      page.text(truncateText(cleanEvent, 290, 17.5, 'F2'), titleX, cursorY + 25, {
        font: 'F2',
        size: 17.5,
        color: '#0f172a',
      });
      page.text(
        'Músicas Entregues, Formandos Pendentes e Envios Fora da Lista',
        titleX,
        cursorY + 36.5,
        {
          font: 'F1',
          size: 8.2,
          color: '#475569',
        }
      );

      // Badge do escopo à direita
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

      if (generatedLabel) {
        page.text(`Atualizado em ${generatedLabel}`, MARGIN_X + CONTENT_W, cursorY + 33.5, {
          font: 'F1',
          size: 7,
          color: '#64748b',
          align: 'right',
        });
      }

      cursorY += 45;
      page.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, '#e2e8f0', 0.8);
      cursorY += 10;
    } else {
      page.text(
        truncateText(`${cleanEvent} — ${cleanScope}`, 350, 9.2, 'F2'),
        MARGIN_X,
        cursorY + 9,
        {
          font: 'F2',
          size: 9.2,
          color: '#0f172a',
        }
      );
      page.text(
        truncateText(continuationLabel || 'Continuação da relação', 180, 7.5, 'F1'),
        MARGIN_X + CONTENT_W,
        cursorY + 9,
        {
          font: 'F1',
          size: 7.5,
          color: '#64748b',
          align: 'right',
        }
      );
      cursorY += 16;
    }
  };

  const ensureSpace = (neededHeight, { repeatTable = false, continuationLabel = '' } = {}) => {
    if (cursorY + neededHeight <= maxBodyBottom) return;
    const savedTable = repeatTable ? activeTable : null;
    startNewPage(false, continuationLabel);
    if (savedTable) {
      drawTableHeader(savedTable.cols, savedTable.headerBg, savedTable.accentHex);
    } else {
      activeTable = null;
    }
  };

  const makeCols = (defs) => {
    let rx = MARGIN_X;
    return defs.map((d) => {
      const w = (CONTENT_W * d.pct) / 100;
      const c = { ...d, x: rx, w };
      rx += w;
      return c;
    });
  };

  const drawSectionBar = (title, countText, { bg, border, accent, textColor }) => {
    const barH = 21;
    page.roundedRect(MARGIN_X, cursorY, CONTENT_W, barH, 4, {
      fill: bg,
      stroke: border,
      lineWidth: 0.7,
    });
    page.fillRect(MARGIN_X, cursorY, 3.5, barH, accent);
    page.text(title, MARGIN_X + 10, cursorY + 13.4, {
      font: 'F2',
      size: 8.6,
      color: textColor,
    });
    if (countText) {
      page.text(countText, MARGIN_X + CONTENT_W - 8, cursorY + 13.4, {
        font: 'F2',
        size: 7.8,
        color: textColor,
        align: 'right',
      });
    }
    cursorY += barH + 4;
  };

  // Inicia página 1
  startNewPage(true);

  // ===== 1. CARTÕES DE RESUMO EXECUTIVO =====
  const cardGap = 8;
  const cardW = (CONTENT_W - cardGap * 3) / 4;
  const cardH = 42;
  const kpiCards = [
    {
      label: 'LISTA OFICIAL',
      value: totals.expected > 0 ? String(totals.expected) : '—',
      sub: totals.expected > 0 ? 'formandos previstos' : 'sem checklist',
      bg: '#f8fafc',
      border: '#cbd5e1',
      accent: '#334155',
      valueColor: '#0f172a',
    },
    {
      label: 'ENTREGUES',
      value: String(totals.expected > 0 ? totals.delivered : totals.totalReceived),
      sub:
        totals.expected > 0
          ? `${totals.pct}% da lista (${totals.reviewed} conf.)`
          : `${totals.reviewed} conferidas`,
      bg: '#f0fdf4',
      border: '#86efac',
      accent: '#16a34a',
      valueColor: '#166534',
    },
    {
      label: 'PENDENTES',
      value: totals.expected > 0 ? String(totals.pending) : '—',
      sub: totals.expected > 0 ? 'faltam enviar música' : 'cadastre a lista oficial',
      bg: totals.pending > 0 ? '#fffbeb' : '#f8fafc',
      border: totals.pending > 0 ? '#fcd34d' : '#cbd5e1',
      accent: totals.pending > 0 ? '#d97706' : '#64748b',
      valueColor: totals.pending > 0 ? '#b45309' : '#334155',
    },
    {
      label: 'FORA DA LISTA',
      value: String(totals.unlisted),
      sub: totals.unlisted > 0 ? 'envios para conferir' : 'nenhum envio extra',
      bg: totals.unlisted > 0 ? '#fff7ed' : '#f8fafc',
      border: totals.unlisted > 0 ? '#fdba74' : '#cbd5e1',
      accent: totals.unlisted > 0 ? '#ea580c' : '#64748b',
      valueColor: totals.unlisted > 0 ? '#c2410c' : '#334155',
    },
  ];

  kpiCards.forEach((card, idx) => {
    const cx = MARGIN_X + idx * (cardW + cardGap);
    page.roundedRect(cx, cursorY, cardW, cardH, 5, {
      fill: card.bg,
      stroke: card.border,
      lineWidth: 0.75,
    });
    page.fillRect(cx + 0.5, cursorY + 0.5, cardW - 1, 2.5, card.accent);
    page.text(card.label, cx + 8, cursorY + 12.5, {
      font: 'F2',
      size: 6.7,
      color: '#475569',
    });
    page.text(card.value, cx + 8, cursorY + 27.5, {
      font: 'F2',
      size: 14.5,
      color: card.valueColor,
    });
    page.text(truncateText(card.sub, cardW - 14, 6.7, 'F1'), cx + 8, cursorY + 37.5, {
      font: 'F1',
      size: 6.7,
      color: '#64748b',
    });
  });
  cursorY += cardH + 8;

  // Barra de progresso geral (quando houver lista oficial)
  if (totals.expected > 0) {
    const trackH = 7;
    page.roundedRect(MARGIN_X, cursorY, CONTENT_W, trackH, 3.5, {
      fill: '#e2e8f0',
    });
    const fillW = Math.max(
      totals.pct > 0 ? 7 : 0,
      (CONTENT_W * Math.min(100, Math.max(0, totals.pct))) / 100
    );
    if (fillW > 0) {
      page.roundedRect(MARGIN_X, cursorY, fillW, trackH, 3.5, {
        fill: totals.pct >= 100 ? '#16a34a' : '#d4a243',
      });
    }
    cursorY += trackH + 10;
  } else {
    cursorY += 4;
  }

  // ===== 2. QUADRO CONSOLIDADO POR LOCAL (se houver 2+ locais) =====
  if (multiLocation) {
    const summaryCols = makeCols([
      { key: 'loc', label: 'LOCAL / TURMA', pct: 32, align: 'left' },
      { key: 'exp', label: 'LISTA OFICIAL', pct: 15, align: 'center' },
      { key: 'del', label: 'ENTREGUES', pct: 16, align: 'center' },
      { key: 'pen', label: 'PENDENTES', pct: 14, align: 'center' },
      { key: 'ext', label: 'FORA DA LISTA', pct: 13, align: 'center' },
      { key: 'pct', label: 'CONCLUÍDO', pct: 10, align: 'center' },
    ]);
    const sByKey = Object.fromEntries(summaryCols.map((c) => [c.key, c]));

    ensureSpace(20 + groups.length * 19 + 16);
    drawTableHeader(summaryCols, '#0f172a', '#d4a243');

    groups.forEach((g, idx) => {
      const rowH = 19;
      ensureSpace(rowH, { repeatTable: true, continuationLabel: 'Resumo por local' });
      const rowTop = cursorY;
      const rowMid = rowTop + rowH / 2;
      page.fillRect(MARGIN_X, rowTop, CONTENT_W, rowH, idx % 2 === 1 ? '#f8fafc' : '#ffffff');
      page.line(MARGIN_X, rowTop + rowH, MARGIN_X + CONTENT_W, rowTop + rowH, '#e2e8f0', 0.5);

      page.text(truncateText(g.location, sByKey.loc.w - 12, 8.2, 'F2'), sByKey.loc.x + 6, rowMid + 2.8, {
        font: 'F2',
        size: 8.2,
        color: '#0f172a',
      });
      page.text(
        g.hasChecklist ? String(g.counts.expected) : 'Sem lista',
        sByKey.exp.x + sByKey.exp.w / 2,
        rowMid + 2.8,
        { font: 'F1', size: 8, color: '#475569', align: 'center' }
      );
      page.text(
        String(g.hasChecklist ? g.counts.delivered : g.counts.totalReceived),
        sByKey.del.x + sByKey.del.w / 2,
        rowMid + 2.8,
        { font: 'F2', size: 8.2, color: '#166534', align: 'center' }
      );
      page.text(
        g.hasChecklist ? String(g.counts.pending) : '—',
        sByKey.pen.x + sByKey.pen.w / 2,
        rowMid + 2.8,
        {
          font: 'F2',
          size: 8.2,
          color: g.counts.pending > 0 ? '#b45309' : '#64748b',
          align: 'center',
        }
      );
      page.text(String(g.counts.unlisted), sByKey.ext.x + sByKey.ext.w / 2, rowMid + 2.8, {
        font: g.counts.unlisted > 0 ? 'F2' : 'F1',
        size: 8,
        color: g.counts.unlisted > 0 ? '#c2410c' : '#64748b',
        align: 'center',
      });
      page.text(
        g.hasChecklist ? `${g.counts.pct}%` : '—',
        sByKey.pct.x + sByKey.pct.w / 2,
        rowMid + 2.8,
        { font: 'F2', size: 8.2, color: '#0f172a', align: 'center' }
      );
      cursorY += rowH;
    });

    closeActiveTableBorder();
    activeTable = null;
    cursorY += 12;
  }

  // Definições de colunas das tabelas detalhadas
  const deliveredCols = makeCols([
    { key: 'num', label: '#', pct: 5.5, align: 'center' },
    { key: 'student', label: 'FORMANDO(A)', pct: 33.5, align: 'left' },
    { key: 'song', label: 'MÚSICA / ÁUDIO ENVIADO', pct: 34, align: 'left' },
    { key: 'start', label: 'INÍCIO', pct: 12, align: 'center' },
    { key: 'status', label: 'STATUS', pct: 15, align: 'center' },
  ]);
  const dCol = Object.fromEntries(deliveredCols.map((c) => [c.key, c]));

  const pendingCols = makeCols([
    { key: 'num', label: '#', pct: 6, align: 'center' },
    { key: 'student', label: 'FORMANDO(A) PENDENTE', pct: 50, align: 'left' },
    { key: 'status', label: 'SITUAÇÃO', pct: 16, align: 'center' },
    { key: 'notes', label: 'ANOTAÇÕES / CONTATO', pct: 28, align: 'left' },
  ]);
  const pCol = Object.fromEntries(pendingCols.map((c) => [c.key, c]));

  const renderSongRows = (rows, { variant = 'delivered', locationName = '' } = {}) => {
    const isUnlisted = variant === 'unlisted';
    const isNoChecklist = variant === 'no-checklist';
    const headerBg = isUnlisted ? '#7c2d12' : '#0f172a';
    const accentHex = isUnlisted ? '#fb923c' : '#22c55e';
    const contLabel = isUnlisted
      ? `${locationName} — Fora da lista oficial`
      : `${locationName} — Músicas entregues`;

    drawTableHeader(deliveredCols, headerBg, accentHex);

    if (rows.length === 0) {
      const emptyH = 26;
      page.fillRect(MARGIN_X, cursorY, CONTENT_W, emptyH, '#ffffff');
      page.text(
        'Nenhuma música entregue nesta categoria até o momento.',
        MARGIN_X + CONTENT_W / 2,
        cursorY + 16,
        { font: 'F1', size: 8, color: '#64748b', align: 'center' }
      );
      cursorY += emptyH;
      closeActiveTableBorder();
      activeTable = null;
      return;
    }

    rows.forEach((item, idx) => {
      const orderNum = String(idx + 1).padStart(2, '0');
      const studentLines = wrapText(item.name, dCol.student.w - 12, 8.3, 'F2', 2);
      const songLines = wrapText(item.songName, dCol.song.w - 12, 8.2, 'F1', 2);
      const hasSubNote =
        item.protocol && item.protocol !== '—'
          ? `${item.protocol}${item.duration && item.duration !== '—' ? ` • ${item.duration}` : ''}`
          : '';

      const studentBlockH = studentLines.length * 10 + (hasSubNote ? 9 : 0);
      const songBlockH = songLines.length * 10;
      const rowH = Math.max(25, Math.max(studentBlockH, songBlockH) + 8);

      ensureSpace(rowH, { repeatTable: true, continuationLabel: contLabel });

      const rowTop = cursorY;
      const rowMid = rowTop + rowH / 2;
      page.fillRect(MARGIN_X, rowTop, CONTENT_W, rowH, idx % 2 === 1 ? '#f8fafc' : '#ffffff');
      page.line(MARGIN_X, rowTop + rowH, MARGIN_X + CONTENT_W, rowTop + rowH, '#e2e8f0', 0.5);

      // #
      page.text(orderNum, dCol.num.x + dCol.num.w / 2, rowMid + 2.8, {
        font: 'F2',
        size: 8,
        color: '#475569',
        align: 'center',
      });

      // Formando
      const stStartTop = rowTop + (rowH - studentBlockH) / 2 + 7.8;
      studentLines.forEach((lineStr, li) => {
        page.text(lineStr, dCol.student.x + 6, stStartTop + li * 10, {
          font: 'F2',
          size: 8.3,
          color: '#0f172a',
        });
      });
      if (hasSubNote) {
        const metaY = stStartTop + (studentLines.length - 1) * 10 + 8.8;
        page.text(truncateText(hasSubNote, dCol.student.w - 12, 6.8, 'F1'), dCol.student.x + 6, metaY, {
          font: 'F1',
          size: 6.8,
          color: '#64748b',
        });
      }

      // Música
      const songStartTop = rowTop + (rowH - songBlockH) / 2 + 7.8;
      songLines.forEach((lineStr, li) => {
        page.text(lineStr, dCol.song.x + 6, songStartTop + li * 10, {
          font: 'F1',
          size: 8.2,
          color: '#1e293b',
        });
      });

      // Início
      if (item.hasCustomStart) {
        const pillW = Math.min(dCol.start.w - 8, 46);
        const pillH = 14.5;
        const px = dCol.start.x + (dCol.start.w - pillW) / 2;
        page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 7, {
          fill: '#fef3c7',
          stroke: '#d97706',
          lineWidth: 0.65,
        });
        page.playTriangle(px + 6.5, rowMid, 4.8, '#92400e');
        page.text(item.startTime, px + 14.5, rowMid + 2.7, {
          font: 'F2',
          size: 8,
          color: '#92400e',
        });
      } else {
        const pillW = Math.min(dCol.start.w - 10, 38);
        const pillH = 14;
        const px = dCol.start.x + (dCol.start.w - pillW) / 2;
        page.roundedRect(px, rowMid - pillH / 2, pillW, pillH, 6.8, {
          fill: '#f1f5f9',
          stroke: '#e2e8f0',
          lineWidth: 0.5,
        });
        page.text('00:00', dCol.start.x + dCol.start.w / 2, rowMid + 2.6, {
          font: 'F1',
          size: 8,
          color: '#64748b',
          align: 'center',
        });
      }

      // Status
      const stPillW = Math.min(dCol.status.w - 8, 66);
      const stPillH = 15;
      const sx = dCol.status.x + (dCol.status.w - stPillW) / 2;
      if (isUnlisted) {
        page.roundedRect(sx, rowMid - stPillH / 2, stPillW, stPillH, 7.2, {
          fill: '#ffedd5',
          stroke: '#fb923c',
          lineWidth: 0.6,
        });
        page.text('Fora da lista', dCol.status.x + dCol.status.w / 2, rowMid + 2.6, {
          font: 'F2',
          size: 7.2,
          color: '#9a3412',
          align: 'center',
        });
      } else if (item.reviewed) {
        page.roundedRect(sx, rowMid - stPillH / 2, stPillW, stPillH, 7.2, {
          fill: '#dcfce7',
          stroke: '#86efac',
          lineWidth: 0.6,
        });
        page.checkMark(sx + 6, rowMid, 5.2, '#166534');
        page.text('Conferida', sx + 14.5, rowMid + 2.6, {
          font: 'F2',
          size: 7.3,
          color: '#166534',
        });
      } else {
        page.roundedRect(sx, rowMid - stPillH / 2, stPillW, stPillH, 7.2, {
          fill: '#e0f2fe',
          stroke: '#7dd3fc',
          lineWidth: 0.6,
        });
        page.text(
          isNoChecklist ? 'Recebida' : 'Entregue',
          dCol.status.x + dCol.status.w / 2,
          rowMid + 2.6,
          {
            font: 'F2',
            size: 7.3,
            color: '#075985',
            align: 'center',
          }
        );
      }

      cursorY += rowH;
    });

    closeActiveTableBorder();
    activeTable = null;
  };

  const renderPendingRows = (rows, locationName) => {
    const contLabel = `${locationName} — Formandos pendentes`;
    drawTableHeader(pendingCols, '#78350f', '#f59e0b');

    if (rows.length === 0) {
      const emptyH = 26;
      page.fillRect(MARGIN_X, cursorY, CONTENT_W, emptyH, '#f0fdf4');
      page.text(
        'Todos os formandos da lista oficial já entregaram suas músicas!',
        MARGIN_X + CONTENT_W / 2,
        cursorY + 16,
        { font: 'F2', size: 8.2, color: '#166534', align: 'center' }
      );
      cursorY += emptyH;
      closeActiveTableBorder();
      activeTable = null;
      return;
    }

    rows.forEach((item, idx) => {
      const orderNum = String(idx + 1).padStart(2, '0');
      const nameLines = wrapText(item.name, pCol.student.w - 12, 8.4, 'F2', 2);
      const rowH = Math.max(21, nameLines.length * 10 + 9);

      ensureSpace(rowH, { repeatTable: true, continuationLabel: contLabel });

      const rowTop = cursorY;
      const rowMid = rowTop + rowH / 2;
      page.fillRect(MARGIN_X, rowTop, CONTENT_W, rowH, idx % 2 === 1 ? '#fffbeb' : '#ffffff');
      page.line(MARGIN_X, rowTop + rowH, MARGIN_X + CONTENT_W, rowTop + rowH, '#e2e8f0', 0.5);

      page.text(orderNum, pCol.num.x + pCol.num.w / 2, rowMid + 2.8, {
        font: 'F2',
        size: 8,
        color: '#92400e',
        align: 'center',
      });

      const nameBlockH = nameLines.length * 10;
      const startTop = rowTop + (rowH - nameBlockH) / 2 + 7.8;
      nameLines.forEach((lineStr, li) => {
        page.text(lineStr, pCol.student.x + 6, startTop + li * 10, {
          font: 'F2',
          size: 8.4,
          color: '#0f172a',
        });
      });

      const pillW = Math.min(pCol.status.w - 8, 56);
      const pillH = 14.5;
      const sx = pCol.status.x + (pCol.status.w - pillW) / 2;
      page.roundedRect(sx, rowMid - pillH / 2, pillW, pillH, 7, {
        fill: '#fef3c7',
        stroke: '#f59e0b',
        lineWidth: 0.65,
      });
      page.text('Pendente', pCol.status.x + pCol.status.w / 2, rowMid + 2.6, {
        font: 'F2',
        size: 7.3,
        color: '#92400e',
        align: 'center',
      });

      // Linha discreta para anotação manual caso a organização imprima
      page.line(
        pCol.notes.x + 8,
        rowTop + rowH - 6.5,
        pCol.notes.x + pCol.notes.w - 8,
        rowTop + rowH - 6.5,
        '#cbd5e1',
        0.5
      );

      cursorY += rowH;
    });

    closeActiveTableBorder();
    activeTable = null;
  };

  // ===== 3. DETALHAMENTO POR LOCAL =====
  groups.forEach((group, groupIdx) => {
    if (multiLocation) {
      // Garante espaço para o banner do local + cabeçalho da primeira seção + 1 linha
      ensureSpace(92, { continuationLabel: `Local: ${group.location}` });
      if (groupIdx > 0) cursorY += 4;

      const bannerH = 24;
      page.roundedRect(MARGIN_X, cursorY, CONTENT_W, bannerH, 4, {
        fill: '#0f172a',
        stroke: '#d4a243',
        lineWidth: 0.8,
      });
      page.fillRect(MARGIN_X, cursorY, 4, bannerH, '#d4a243');
      page.text(
        truncateText(`LOCAL / TURMA: ${group.location.toUpperCase()}`, 300, 9.2, 'F2'),
        MARGIN_X + 12,
        cursorY + 15.2,
        { font: 'F2', size: 9.2, color: '#f6d37e' }
      );

      const rightStats = group.hasChecklist
        ? `${group.counts.delivered}/${group.counts.expected} entregues (${group.counts.pct}%) • ${group.counts.pending} pendente(s)`
        : `${group.counts.totalReceived} música(s) recebida(s) • sem lista oficial`;
      page.text(
        truncateText(rightStats, 220, 7.6, 'F1'),
        MARGIN_X + CONTENT_W - 10,
        cursorY + 15,
        { font: 'F1', size: 7.6, color: '#e2e8f0', align: 'right' }
      );
      cursorY += bannerH + 8;
    }

    if (group.hasChecklist) {
      // A) Músicas Entregues
      ensureSpace(70, { continuationLabel: `${group.location} — Músicas entregues` });
      drawSectionBar(
        'MÚSICAS ENTREGUES',
        `${group.delivered.length} de ${group.counts.expected} (${group.counts.pct}%)`,
        {
          bg: '#f0fdf4',
          border: '#86efac',
          accent: '#16a34a',
          textColor: '#166534',
        }
      );
      renderSongRows(group.delivered, { variant: 'delivered', locationName: group.location });
      cursorY += 10;

      // B) Formandos Pendentes
      ensureSpace(70, { continuationLabel: `${group.location} — Formandos pendentes` });
      drawSectionBar(
        'FORMANDOS PENDENTES (FALTAM ENVIAR)',
        `${group.pending.length} ${group.pending.length === 1 ? 'formando(a)' : 'formandos'}`,
        {
          bg: '#fffbeb',
          border: '#fcd34d',
          accent: '#d97706',
          textColor: '#92400e',
        }
      );
      renderPendingRows(group.pending, group.location);
      cursorY += 10;

      // C) Envios Fora da Lista Oficial (somente se houver)
      if (group.unlisted.length > 0) {
        ensureSpace(70, { continuationLabel: `${group.location} — Fora da lista oficial` });
        drawSectionBar(
          'ENVIOS FORA DA LISTA OFICIAL (CONFERIR NOME)',
          `${group.unlisted.length} ${group.unlisted.length === 1 ? 'envio' : 'envios'}`,
          {
            bg: '#fff7ed',
            border: '#fdba74',
            accent: '#ea580c',
            textColor: '#9a3412',
          }
        );
        renderSongRows(group.unlisted, { variant: 'unlisted', locationName: group.location });
        cursorY += 10;
      }
    } else {
      // Local sem checklist oficial cadastrado: exibe todas as músicas recebidas claramente
      ensureSpace(70, { continuationLabel: `${group.location} — Músicas recebidas` });
      drawSectionBar(
        'MÚSICAS RECEBIDAS (LISTA OFICIAL NÃO CADASTRADA)',
        `${group.unlisted.length} ${group.unlisted.length === 1 ? 'envio' : 'envios'}`,
        {
          bg: '#f0f9ff',
          border: '#7dd3fc',
          accent: '#0284c7',
          textColor: '#075985',
        }
      );
      renderSongRows(group.unlisted, { variant: 'no-checklist', locationName: group.location });
      cursorY += 10;
    }
  });

  // Legenda final
  ensureSpace(26);
  page.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, '#e2e8f0', 0.6);
  page.text(
    'Legenda: Conferida = áudio validado pela produção • Entregue = música recebida aguardando conferência • MM:SS em destaque = ponto de início.',
    MARGIN_X,
    cursorY + 11.5,
    { font: 'F1', size: 6.9, color: '#475569' }
  );

  // Rodapé em todas as páginas com numeração
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    const footY = PAGE_H - 22;
    p.line(MARGIN_X, footY - 9, MARGIN_X + CONTENT_W, footY - 9, '#e2e8f0', 0.5);
    p.text(`${cleanEvent} • Relação para a Organização (${cleanScope})`, MARGIN_X, footY, {
      font: 'F1',
      size: 7,
      color: '#64748b',
    });
    p.text(`Página ${idx + 1} de ${totalPages}`, MARGIN_X + CONTENT_W, footY, {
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

export function buildOrganizationPdfBlob(reportData) {
  const bytes = buildOrganizationPdfBytes(reportData);
  return new Blob([bytes], { type: 'application/pdf' });
}

export function downloadOrganizationPdf(reportData) {
  const blob = buildOrganizationPdfBlob(reportData);
  const filename = buildOrganizationPdfFilename(reportData);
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
