/**
 * Gerador profissional de impressão / PDF (A4) para o Roteiro do Cerimonial
 * e Lista Oficial de Músicas de Entrada.
 */

import {
  buildChecklistNameResolver,
  buildProtocolCode,
  escapeHtml,
  formatDateBR,
  formatDeadlineWhatsApp,
  formatPortugueseTitleCase,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  stripFileExtension,
} from './audioUtils.js';
import {
  buildCeremonyPdfBase64,
  buildCeremonyPdfFilename,
  downloadCeremonyPdf,
} from './ceremonyPdf.js';

export { downloadCeremonyPdf };

function isSafeImageUrl(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  return (
    value.startsWith('data:image/') ||
    value.startsWith('https://') ||
    value.startsWith('http://') ||
    value.startsWith('/')
  );
}

const DEFAULT_CAP_SVG = `
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M22 10v6M2 10l10-5 10 5-10 5z"></path>
    <path d="M6 12v5c3 3 9 3 12 0v-5"></path>
  </svg>
`;

/**
 * Monta o HTML completo de um roteiro cerimonial elegante pronto para impressão A4 / PDF.
 *
 * @param {object} options
 * @param {Array} options.items - Lista ordenada de envios
 * @param {string} [options.eventName] - Nome do evento (ex.: Formatura 2026)
 * @param {string} [options.logoUrl] - URL ou data URL do brasão/logo do evento
 * @param {string} [options.scopeTitle] - Local/turma ou "Todos os locais"
 * @param {string} [options.documentType] - 'ceremony' | 'admin-list'
 * @param {string} [options.orderLabel] - Rótulo da ordenação atual
 * @param {boolean} [options.autoPrint] - Se true, dispara window.print() automaticamente ao abrir
 * @param {object} [options.expectedStudentsMap] - Mapa { [local]: string[] } do Checklist da Turma
 * @param {Array} [options.allSubmissions] - Lista completa de envios para manter o cruzamento consistente mesmo com filtros
 */
export function buildCeremonyPrintHtml({
  items = [],
  eventName = 'Formatura',
  logoUrl = '',
  scopeTitle = 'Todos os locais',
  documentType = 'ceremony',
  orderLabel = 'Roteiro Cerimonial',
  autoPrint = false,
  expectedStudentsMap = {},
  allSubmissions = null,
} = {}) {
  const resolveStudentName = buildChecklistNameResolver(
    items,
    expectedStudentsMap,
    allSubmissions
  );
  const isCeremony = documentType === 'ceremony';
  const cleanEvent = String(eventName || 'Formatura').trim();
  const cleanScope = String(scopeTitle || 'Todos os locais').trim();
  const kicker = isCeremony ? 'ROTEIRO OFICIAL DO CERIMONIAL' : 'LISTA OFICIAL DE MÚSICAS DE ENTRADA';
  const docTitle = isCeremony
    ? `Roteiro do Cerimonial — ${cleanEvent} (${cleanScope})`
    : `Lista de Músicas — ${cleanEvent} (${cleanScope})`;

  const distinctLocations = new Set(
    items.map((item) => String(item.location || '').trim()).filter(Boolean)
  );
  const showLocationCol = distinctLocations.size > 1 || cleanScope.toLowerCase().includes('todos');

  const colWidths = isCeremony
    ? showLocationCol
      ? {
          num: '5%',
          check: '5%',
          student: '31%',
          loc: '12%',
          song: '26%',
          start: '11%',
          dur: '10%',
          status: '14%',
        }
      : {
          num: '5.5%',
          check: '5.5%',
          student: '36%',
          loc: '12%',
          song: '32%',
          start: '11%',
          dur: '10%',
          status: '14%',
        }
    : showLocationCol
      ? {
          num: '4.5%',
          check: '4.5%',
          student: '26%',
          loc: '11.5%',
          song: '24%',
          start: '10.5%',
          dur: '10%',
          status: '13.5%',
        }
      : {
          num: '5%',
          check: '5%',
          student: '31%',
          loc: '11%',
          song: '29%',
          start: '11%',
          dur: '10%',
          status: '14%',
        };

  const totalCount = items.length;
  const countLabel = `${totalCount} ${totalCount === 1 ? 'formando(a)' : 'formandos'}`;

  const generatedNowIso = new Date().toISOString();
  const generatedLabel = formatDeadlineWhatsApp(generatedNowIso) || formatDateBR(generatedNowIso);

  const brandVisual = isSafeImageUrl(logoUrl)
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(cleanEvent)}" class="brand-logo" />`
    : `<div class="brand-emblem">${DEFAULT_CAP_SVG}</div>`;

  const rowsHtml = items
    .map((item, idx) => {
      const orderNum = String(idx + 1).padStart(2, '0');
      const rawStudentName = resolveStudentName(item, 'Formando(a)');
      const studentName = formatPortugueseTitleCase(rawStudentName) || rawStudentName;
      const protocol = item.protocol || buildProtocolCode(item.id);
      const location = item.location || '—';
      const rawFile =
        item.download_filename || item.original_filename || item.songTitle || 'Áudio enviado';
      const rawBaseName = stripFileExtension(rawFile) || rawFile;
      const cleanSongName = formatPortugueseTitleCase(rawBaseName) || rawBaseName;
      const extMatch = String(rawFile).match(/(\.[a-z0-9]{2,5})$/i);
      const formattedFileName = extMatch ? `${cleanSongName}${extMatch[1].toLowerCase()}` : '';
      const startDisp = normalizeStartTimeDisplay(item.start_time || item.startTime) || '00:00';
      const hasCustomStart = startDisp !== '00:00';
      const durDisp =
        normalizeDurationDisplay(item.duration_formatted || item.durationFormatted) || '—';
      const isReviewed = Boolean(item.reviewed);

      return `
        <tr>
          <td class="col-num">
            <span class="order-badge">${orderNum}</span>
          </td>
          ${
            isCeremony
              ? `<td class="col-check"><span class="check-box" aria-hidden="true"></span></td>`
              : ''
          }
          <td class="col-student">
            <div class="student-name">${escapeHtml(studentName)}</div>
            <div class="student-meta">
              <span class="proto-code">${escapeHtml(protocol)}</span>
              ${
                isCeremony && isReviewed
                  ? `<span class="meta-dot">•</span><span class="meta-ok">Conferida</span>`
                  : ''
              }
            </div>
          </td>
          ${
            showLocationCol
              ? `<td class="col-loc"><span class="loc-pill">${escapeHtml(location)}</span></td>`
              : ''
          }
          <td class="col-song">
            <div class="song-title">${escapeHtml(cleanSongName)}</div>
            ${
              formattedFileName
                ? `<div class="song-file">${escapeHtml(formattedFileName)}</div>`
                : ''
            }
          </td>
          <td class="col-start">
            <span class="start-pill ${hasCustomStart ? 'custom' : 'zero'}">
              ${hasCustomStart ? '▶ ' : ''}${escapeHtml(startDisp)}
            </span>
          </td>
          <td class="col-dur">${escapeHtml(durDisp)}</td>
          ${
            isCeremony
              ? ''
              : `<td class="col-status">
                  <span class="status-pill ${isReviewed ? 'ok' : 'pending'}">
                    ${isReviewed ? '✓ Conferida' : 'Pendente'}
                  </span>
                </td>`
          }
        </tr>
      `;
    })
    .join('');

  let pdfBase64 = '';
  const pdfFilename = buildCeremonyPdfFilename({
    scopeTitle: cleanScope,
    documentType,
  });
  try {
    pdfBase64 = buildCeremonyPdfBase64({
      items,
      eventName: cleanEvent,
      scopeTitle: cleanScope,
      documentType,
      orderLabel,
      expectedStudentsMap,
      allSubmissions,
    });
  } catch {
    pdfBase64 = '';
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 11mm 14mm 11mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #e9edf4;
      color: #0f172a;
      font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Arial, sans-serif;
      font-size: 11.5px;
      line-height: 1.4;
      -webkit-font-smoothing: antialiased;
    }

    /* Barra de pré-visualização na tela (oculta na impressão) */
    .screen-toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: #0f172a;
      color: #f8fafc;
      padding: 10px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.28);
      border-bottom: 2px solid #d4a243;
    }

    .screen-toolbar-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .screen-toolbar-info strong {
      font-size: 12.5px;
      letter-spacing: 0.01em;
    }

    .screen-toolbar-info span {
      font-size: 11px;
      color: #94a3b8;
    }

    .screen-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .toolbar-btn {
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: opacity 0.15s ease;
    }

    .toolbar-btn:hover {
      opacity: 0.9;
    }

    .toolbar-btn-primary {
      background: linear-gradient(135deg, #e6b85c, #c8942e);
      color: #0f172a;
    }

    .toolbar-btn-ghost {
      background: rgba(255, 255, 255, 0.1);
      color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.16);
    }

    /* Folha A4 Retrato na tela */
    .sheet {
      width: 210mm;
      max-width: calc(100% - 20px);
      min-height: 297mm;
      margin: 18px auto 32px;
      background: #ffffff;
      border-radius: 8px;
      box-shadow: 0 12px 36px rgba(15, 23, 42, 0.14);
      padding: 14mm 11mm;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .sheet-top-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 5px;
      background: linear-gradient(90deg, #0f172a 0%, #c8942e 50%, #0f172a 100%);
    }

    /* Cabeçalho cerimonial */
    .doc-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      margin-bottom: 16px;
      border-bottom: 2px solid #0f172a;
      position: relative;
    }

    .doc-header::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: -5px;
      height: 1px;
      background: #d4a243;
    }

    .brand-block {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .brand-emblem {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      background: #0f172a;
      color: #e6b85c;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      border: 1.5px solid #d4a243;
    }

    .brand-logo {
      width: 46px;
      height: 46px;
      border-radius: 10px;
      object-fit: contain;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      padding: 3px;
      flex-shrink: 0;
    }

    .doc-kicker {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #9a6b16;
      margin-bottom: 2px;
    }

    .doc-title {
      font-family: inherit;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: #0f172a;
      margin: 0;
      line-height: 1.15;
    }

    .doc-subtitle {
      font-size: 11px;
      color: #475569;
      margin: 4px 0 0;
    }

    .scope-box {
      text-align: right;
      flex-shrink: 0;
    }

    .scope-badge {
      display: inline-block;
      background: #faf5e8;
      color: #7c530c;
      border: 1px solid #d9b25f;
      border-radius: 999px;
      padding: 3px 11px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    .generated-date {
      margin-top: 5px;
      font-size: 9px;
      color: #64748b;
    }

    /* Tabela do roteiro otimizada para A4 Retrato */
    .table-wrap {
      width: 100%;
      overflow-x: auto;
    }

    table.script-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: separate;
      border-spacing: 0;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
    }

    .script-table thead {
      display: table-header-group;
    }

    .script-table th {
      background: #0f172a;
      color: #f8fafc;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 9px 7px;
      text-align: left;
      border-bottom: 2px solid #c8942e;
      white-space: nowrap;
    }

    .script-table th.center {
      text-align: center;
    }

    .script-table tbody tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .script-table tbody tr:nth-child(even) {
      background: #fcfaf5;
    }

    .script-table td {
      padding: 7px 7px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
    }

    .script-table tbody tr:last-child td {
      border-bottom: none;
    }

    .col-num {
      width: ${colWidths.num};
      text-align: center;
    }

    .order-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      height: 21px;
      padding: 0 5px;
      border-radius: 5px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      color: #0f172a;
      font-weight: 700;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }

    .col-check {
      width: ${colWidths.check};
      text-align: center;
    }

    .check-box {
      display: inline-block;
      width: 14px;
      height: 14px;
      border: 1.5px solid #475569;
      border-radius: 3px;
      background: #ffffff;
      vertical-align: middle;
    }

    .col-student {
      width: ${colWidths.student};
    }

    .student-name {
      font-size: 11px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
      word-break: break-word;
    }

    .student-meta {
      margin-top: 2px;
      font-size: 9px;
      color: #64748b;
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .proto-code {
      font-family: inherit;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
    }

    .meta-dot {
      color: #cbd5e1;
    }

    .meta-ok {
      color: #047857;
      font-weight: 600;
    }

    .col-loc {
      width: ${colWidths.loc};
      white-space: nowrap;
    }

    .loc-pill {
      display: inline-block;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      padding: 2px 7px;
      border-radius: 999px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      color: #334155;
      font-size: 10px;
      font-weight: 600;
    }

    .col-song {
      width: ${colWidths.song};
    }

    .song-title {
      font-size: 11px;
      font-weight: 600;
      color: #1e293b;
      line-height: 1.3;
      word-break: break-word;
    }

    .song-file {
      font-size: 9px;
      color: #64748b;
      word-break: break-all;
      margin-top: 1px;
    }

    .col-start {
      width: ${colWidths.start};
      text-align: center;
      white-space: nowrap;
    }

    .start-pill {
      display: inline-block;
      padding: 2.5px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.01em;
    }

    .start-pill.custom {
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #d97706;
    }

    .start-pill.zero {
      background: #f8fafc;
      color: #475569;
      border: 1px solid #cbd5e1;
      font-weight: 600;
    }

    .col-dur {
      width: ${colWidths.dur};
      text-align: center;
      font-size: 11px;
      font-weight: 600;
      color: #334155;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .col-status {
      width: ${colWidths.status};
      text-align: center;
      white-space: nowrap;
    }

    .status-pill {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
    }

    .status-pill.ok {
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #6ee7b7;
    }

    .status-pill.pending {
      background: #fffbeb;
      color: #92400e;
      border: 1px solid #fcd34d;
    }

    /* Legenda e assinaturas no rodapé */
    .doc-legend {
      margin-top: 12px;
      padding: 7px 10px;
      border-radius: 6px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 9px;
      color: #475569;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .doc-signatures {
      margin-top: auto;
      padding-top: 26px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .sig-box {
      text-align: center;
    }

    .sig-line {
      border-top: 1px solid #64748b;
      padding-top: 5px;
      font-size: 9.5px;
      font-weight: 700;
      color: #334155;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .sig-sub {
      font-size: 9px;
      color: #64748b;
      margin-top: 2px;
    }

    .empty-msg {
      text-align: center;
      padding: 28px 16px;
      color: #64748b;
      font-size: 11px;
    }

    @media (max-width: 640px) {
      .sheet {
        min-height: auto;
        padding: 18px 12px;
        margin: 10px auto 24px;
      }

      .doc-header {
        flex-direction: column;
      }

      .scope-box {
        text-align: left;
      }

      table.script-table {
        min-width: 640px;
      }
    }

    @media print {
      html, body {
        background: #ffffff;
      }

      .screen-toolbar {
        display: none !important;
      }

      .sheet {
        width: auto;
        max-width: none;
        min-height: auto;
        margin: 0;
        padding: 2mm 0 0 0;
        box-shadow: none;
        border-radius: 0;
        overflow: visible;
        display: block;
      }

      .sheet-top-bar {
        display: none;
      }

      .table-wrap {
        overflow: visible;
      }

      table.script-table {
        min-width: 0;
        border-radius: 0;
      }

      .doc-signatures {
        margin-top: 24px;
        padding-top: 0;
      }
    }
  </style>
</head>
<body>
  <div class="screen-toolbar">
    <div class="screen-toolbar-info">
      <strong>Pré-visualização A4 Retrato — ${escapeHtml(cleanEvent)} (${escapeHtml(cleanScope)})</strong>
      <span>Baixe o arquivo PDF diretamente ou clique em Imprimir se preferir imprimir em papel.</span>
    </div>
    <div class="screen-toolbar-actions">
      ${
        pdfBase64
          ? `<button type="button" class="toolbar-btn toolbar-btn-primary" onclick="window.__downloadCeremonyPdf && window.__downloadCeremonyPdf()">
        ⬇ Baixar PDF
      </button>
      <button type="button" class="toolbar-btn toolbar-btn-ghost" onclick="window.print()">
        Imprimir
      </button>`
          : `<button type="button" class="toolbar-btn toolbar-btn-primary" onclick="window.print()">
        Imprimir / Salvar PDF
      </button>`
      }
      <button type="button" class="toolbar-btn toolbar-btn-ghost" onclick="window.close()">
        Fechar
      </button>
    </div>
  </div>

  <main class="sheet">
    <div class="sheet-top-bar" aria-hidden="true"></div>

    <header class="doc-header">
      <div class="brand-block">
        ${brandVisual}
        <div>
          <div class="doc-kicker">${escapeHtml(kicker)}</div>
          <h1 class="doc-title">${escapeHtml(cleanEvent)}</h1>
          <p class="doc-subtitle">${escapeHtml(orderLabel)} • ${escapeHtml(countLabel)}</p>
        </div>
      </div>
      <div class="scope-box">
        <span class="scope-badge">${escapeHtml(cleanScope)}</span>
        <div class="generated-date">Gerado em ${escapeHtml(generatedLabel)}</div>
      </div>
    </header>

    <div class="table-wrap">
      <table class="script-table">
        <thead>
          <tr>
            <th class="col-num center">#</th>
            ${isCeremony ? '<th class="col-check center">OK</th>' : ''}
            <th class="col-student">Formando(a)</th>
            ${showLocationCol ? '<th class="col-loc">Local</th>' : ''}
            <th class="col-song">Música / Áudio</th>
            <th class="col-start center">Início</th>
            <th class="col-dur center">Duração</th>
            ${isCeremony ? '' : '<th class="col-status center">Status</th>'}
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="${6 + (showLocationCol ? 1 : 0)}" class="empty-msg">Nenhum formando listado para este roteiro.</td></tr>`
          }
        </tbody>
      </table>
    </div>

    <div class="doc-legend">
      <span><strong>Legenda:</strong> ${
        isCeremony
          ? '☐ Marque após a entrada no salão • <strong>▶ MM:SS</strong> indica ponto de início personalizado da música.'
          : '<strong>▶ MM:SS</strong> indica ponto de início personalizado da música • <strong>✓ Conferida</strong> indica áudio validado pela organização.'
      }</span>
      <span>${escapeHtml(cleanEvent)} • ${escapeHtml(cleanScope)}</span>
    </div>

    ${
      isCeremony
        ? `<footer class="doc-signatures">
            <div class="sig-box">
              <div class="sig-line">Cerimonial / Mestre de Cerimônias</div>
              <div class="sig-sub">Condução da ordem de chamada</div>
            </div>
            <div class="sig-box">
              <div class="sig-line">Operação de Som / DJ</div>
              <div class="sig-sub">Disparo das músicas de entrada</div>
            </div>
          </footer>`
        : ''
    }
  </main>

  ${
    pdfBase64
      ? `<script>
    window.__downloadCeremonyPdf = function () {
      try {
        var b64 = ${JSON.stringify(pdfBase64)};
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        var blob = new Blob([bytes], { type: 'application/pdf' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = ${JSON.stringify(pdfFilename)};
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      } catch (e) {
        window.print();
      }
    };
  </script>`
      : ''
  }

  ${
    autoPrint
      ? `<script>
    (function () {
      var printed = false;
      function triggerPrint() {
        if (printed) return;
        printed = true;
        window.focus();
        window.print();
      }
      if (document.fonts && document.fonts.ready) {
        Promise.race([
          document.fonts.ready,
          new Promise(function (resolve) { setTimeout(resolve, 700); })
        ]).then(triggerPrint);
      } else {
        window.addEventListener('load', function () { setTimeout(triggerPrint, 250); });
      }
    })();
  </script>`
      : ''
  }
</body>
</html>`;
}

export function openCeremonyPrintWindow(options) {
  const html = buildCeremonyPrintHtml({ autoPrint: false, ...options });
  const win = window.open('', '_blank', 'width=840,height=1000');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
