/**
 * Gerador da Relação de Músicas Entregues e Pendentes para a Organização.
 *
 * Cruza a lista oficial de formandos (Checklist da Turma) com os envios recebidos
 * por local ou de forma consolidada (todos os locais), produzindo:
 * - Estrutura detalhada (Entregues, Pendentes e Envios fora da lista oficial)
 * - Mensagem formatada pronta para enviar no WhatsApp da organização
 * - Planilha CSV compatível com Excel (UTF-8 BOM, separador ";")
 */

import {
  buildProtocolCode,
  buildWhatsAppMessageHeader,
  formatDateBR,
  formatDeadlineWhatsApp,
  formatPortugueseTitleCase,
  matchExpectedAndSubmissions,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  slugify,
  stripFileExtension,
} from './audioUtils.js';
import { getEffectiveDeadlineForLocation } from '../services/musicService.js';

function normalizeLocKey(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveExpectedListForLocation(expectedStudentsMap, location) {
  if (!expectedStudentsMap || typeof expectedStudentsMap !== 'object') return [];
  if (Array.isArray(expectedStudentsMap[location])) {
    return expectedStudentsMap[location];
  }
  const targetNorm = normalizeLocKey(location);
  if (!targetNorm) return [];
  for (const [key, list] of Object.entries(expectedStudentsMap)) {
    if (Array.isArray(list) && normalizeLocKey(key) === targetNorm) {
      return list;
    }
  }
  return [];
}

function comparePtBr(a, b) {
  return String(a || '').localeCompare(String(b || ''), 'pt-BR', {
    sensitivity: 'base',
    numeric: true,
  });
}

function formatSongMetadata(submission) {
  const rawFile = String(
    submission?.download_filename ||
      submission?.original_filename ||
      submission?.songTitle ||
      'Áudio enviado'
  ).trim();
  const rawBase = stripFileExtension(rawFile) || rawFile;
  const songName = formatPortugueseTitleCase(rawBase) || rawBase;
  const extMatch = rawFile.match(/(\.[a-z0-9]{2,5})$/i);
  const formattedFile = extMatch ? `${songName}${extMatch[1].toLowerCase()}` : rawFile;
  const startTime =
    normalizeStartTimeDisplay(submission?.start_time || submission?.startTime) || '00:00';
  const hasCustomStart = startTime !== '00:00';
  const duration =
    normalizeDurationDisplay(submission?.duration_formatted || submission?.durationFormatted) || '—';
  const protocol = submission?.protocol || buildProtocolCode(submission?.id);
  const createdAt =
    formatDateBR(submission?.created_at || submission?.submittedAt || submission?.createdAt) || '';

  return {
    songFile: formattedFile || rawFile,
    rawFile,
    songName,
    startTime,
    hasCustomStart,
    duration,
    protocol,
    createdAt,
  };
}

/**
 * Monta os dados consolidados da Relação de Músicas Entregues e Pendentes.
 *
 * @param {object} options
 * @param {string[]} [options.locations] - Lista de locais disponíveis
 * @param {string} [options.scope] - 'all' para todos os locais ou o nome de um local específico
 * @param {Array} [options.submissions] - Todos os envios recebidos
 * @param {object} [options.expectedStudentsMap] - Mapa { [local]: string[] }
 * @param {object} [options.siteSettings] - Configurações do evento (eventName, prazos, etc.)
 */
export function buildOrganizationReportData({
  locations = [],
  scope = 'all',
  submissions = [],
  expectedStudentsMap = {},
  siteSettings = {},
} = {}) {
  const safeSubs = Array.isArray(submissions) ? submissions : [];
  const safeMap =
    expectedStudentsMap && typeof expectedStudentsMap === 'object' ? expectedStudentsMap : {};
  const eventName = String(siteSettings?.eventName || 'Formatura').trim() || 'Formatura';

  const normalizedScope = !scope || scope === 'all' ? 'all' : String(scope).trim();
  let targetLocations = [];

  if (normalizedScope !== 'all') {
    targetLocations = [normalizedScope];
  } else {
    const seenNorm = new Set();
    const addLoc = (loc) => {
      const clean = String(loc || '').trim();
      const norm = normalizeLocKey(clean);
      if (!clean || !norm || seenNorm.has(norm)) return;
      seenNorm.add(norm);
      targetLocations.push(clean);
    };

    (Array.isArray(locations) ? locations : []).forEach(addLoc);
    Object.keys(safeMap)
      .filter((k) => Array.isArray(safeMap[k]) && safeMap[k].length > 0)
      .sort(comparePtBr)
      .forEach(addLoc);
    safeSubs
      .map((s) => s?.location)
      .filter(Boolean)
      .sort(comparePtBr)
      .forEach(addLoc);
  }

  const groups = targetLocations.map((loc) => {
    const locNorm = normalizeLocKey(loc);
    const expectedList = resolveExpectedListForLocation(safeMap, loc);
    const locSubs = safeSubs.filter((s) => normalizeLocKey(s?.location) === locNorm);
    const { sent, missing, unlisted } = matchExpectedAndSubmissions(expectedList, locSubs);
    const hasChecklist = expectedList.length > 0;

    const delivered = sent
      .map(({ expectedName, submission }) => {
        const displayName = formatPortugueseTitleCase(expectedName) || expectedName;
        const meta = formatSongMetadata(submission);
        return {
          id: submission.id || `${loc}-entregue-${expectedName}`,
          status: 'entregue',
          statusLabel: 'Entregue',
          location: loc,
          name: displayName,
          rawName: expectedName,
          submittedName: String(submission.student_name || submission.studentName || '').trim(),
          reviewed: Boolean(submission.reviewed),
          phone: String(submission.phone || '').trim(),
          ...meta,
          submission,
        };
      })
      .sort((a, b) => comparePtBr(a.name, b.name));

    const pending = missing
      .map((rawName) => {
        const displayName = formatPortugueseTitleCase(rawName) || rawName;
        return {
          id: `${loc}-pendente-${rawName}`,
          status: 'pendente',
          statusLabel: 'Pendente',
          location: loc,
          name: displayName,
          rawName,
          submittedName: '',
          reviewed: false,
          phone: '',
          songFile: '',
          rawFile: '',
          songName: '—',
          startTime: '—',
          hasCustomStart: false,
          duration: '—',
          protocol: '—',
          createdAt: '',
          submission: null,
        };
      })
      .sort((a, b) => comparePtBr(a.name, b.name));

    const unlistedRows = unlisted
      .map((submission) => {
        const rawStudent = String(
          submission.student_name || submission.studentName || 'Formando(a)'
        ).trim();
        const displayName = formatPortugueseTitleCase(rawStudent) || rawStudent;
        const meta = formatSongMetadata(submission);
        return {
          id: submission.id || `${loc}-extra-${rawStudent}`,
          status: 'fora_da_lista',
          statusLabel: hasChecklist ? 'Fora da lista' : 'Entregue (sem checklist)',
          location: loc,
          name: displayName,
          rawName: rawStudent,
          submittedName: rawStudent,
          reviewed: Boolean(submission.reviewed),
          phone: String(submission.phone || '').trim(),
          ...meta,
          submission,
        };
      })
      .sort((a, b) => comparePtBr(a.name, b.name));

    const expectedCount = expectedList.length;
    const deliveredCount = delivered.length;
    const pendingCount = pending.length;
    const unlistedCount = unlistedRows.length;
    const totalReceived = deliveredCount + unlistedCount;
    const reviewedCount =
      delivered.filter((d) => d.reviewed).length + unlistedRows.filter((u) => u.reviewed).length;
    const pct = expectedCount > 0 ? Math.round((deliveredCount / expectedCount) * 100) : 0;

    const deadlineIso = getEffectiveDeadlineForLocation(siteSettings, loc);
    const deadlineLabel = deadlineIso ? formatDeadlineWhatsApp(deadlineIso) : '';

    return {
      location: loc,
      hasChecklist,
      deadlineLabel,
      delivered,
      pending,
      unlisted: unlistedRows,
      counts: {
        expected: expectedCount,
        delivered: deliveredCount,
        pending: pendingCount,
        unlisted: unlistedCount,
        totalReceived,
        reviewed: reviewedCount,
        pct,
      },
    };
  });

  const totals = groups.reduce(
    (acc, g) => {
      acc.expected += g.counts.expected;
      acc.delivered += g.counts.delivered;
      acc.pending += g.counts.pending;
      acc.unlisted += g.counts.unlisted;
      acc.totalReceived += g.counts.totalReceived;
      acc.reviewed += g.counts.reviewed;
      return acc;
    },
    {
      expected: 0,
      delivered: 0,
      pending: 0,
      unlisted: 0,
      totalReceived: 0,
      reviewed: 0,
      pct: 0,
    }
  );
  totals.pct = totals.expected > 0 ? Math.round((totals.delivered / totals.expected) * 100) : 0;

  const generatedAtIso = new Date().toISOString();
  const generatedLabel = formatDeadlineWhatsApp(generatedAtIso) || formatDateBR(generatedAtIso);
  const scopeTitle =
    normalizedScope === 'all'
      ? groups.length === 1
        ? groups[0].location
        : 'Todos os locais'
      : normalizedScope;

  return {
    eventName,
    scope: normalizedScope,
    scopeTitle,
    generatedAtIso,
    generatedLabel,
    groups,
    totals,
  };
}

/**
 * Monta mensagem limpa para encaminhar no WhatsApp da organização.
 * Não repete o nome do arquivo/música (pois o arquivo leva o próprio nome do formando).
 *
 * @param {object} reportData
 * @param {object} [options]
 * @param {'all'|'delivered'|'pending'} [options.mode='all'] - Quais listas incluir no texto
 */
export function buildOrganizationWhatsAppText(reportData, { mode = 'all' } = {}) {
  if (!reportData) return '';
  const { eventName, scopeTitle, generatedLabel, groups, totals } = reportData;
  const multiLocation = groups.length > 1;
  const headerScope = multiLocation ? '' : scopeTitle;
  const includeDelivered = mode === 'all' || mode === 'delivered';
  const includePending = mode === 'all' || mode === 'pending';
  const headerSuffix =
    mode === 'delivered'
      ? 'Músicas Entregues (Organização)'
      : mode === 'pending'
        ? 'Músicas Pendentes (Organização)'
        : 'Relação de Músicas (Organização)';
  const lines = [];

  lines.push(`📊 *${buildWhatsAppMessageHeader(eventName, headerScope, headerSuffix)}*`);
  if (multiLocation) {
    lines.push(`📍 *Abrangência:* Todos os locais (${groups.map((g) => g.location).join(', ')})`);
  }
  lines.push(`🕒 *Atualizado em:* ${generatedLabel}`);
  lines.push('');

  lines.push('*RESUMO GERAL:*');
  if (totals.expected > 0) {
    lines.push(`• 👥 Lista oficial: *${totals.expected}* formandos`);
    lines.push(
      `• ✅ Entregues: *${totals.delivered}* de *${totals.expected}* (*${totals.pct}%*)`
    );
    lines.push(`• ⏳ Pendentes: *${totals.pending}*`);
  } else {
    lines.push(`• 🎵 Músicas recebidas: *${totals.totalReceived}*`);
  }
  if (totals.unlisted > 0) {
    lines.push(
      `• ⚠️ ${totals.expected > 0 ? 'Envios fora da lista oficial' : 'Sem lista oficial cadastrada'}: *${totals.unlisted}*`
    );
  }
  if (includeDelivered && totals.totalReceived > 0) {
    lines.push(`• 🎧 Conferidas pela produção: *${totals.reviewed}* de *${totals.totalReceived}*`);
  }

  for (const group of groups) {
    lines.push('');
    if (multiLocation) {
      const summaryChunk = group.hasChecklist
        ? `${group.counts.delivered}/${group.counts.expected} (${group.counts.pct}%) • ${group.counts.pending} pendente(s)`
        : `${group.counts.totalReceived} recebida(s)`;
      lines.push(`━━━━━━━━━━━━━━━━━━`);
      lines.push(`📍 *${group.location.toUpperCase()}* — ${summaryChunk}`);
      lines.push('');
    }

    if (group.hasChecklist) {
      if (includeDelivered) {
        lines.push(`✅ *ENTREGUES (${group.delivered.length}):*`);
        if (group.delivered.length === 0) {
          lines.push('_Nenhuma música entregue até o momento._');
        } else {
          group.delivered.forEach((item, idx) => {
            const reviewedTag = item.reviewed ? ' ✓' : '';
            lines.push(`${idx + 1}. ${item.name}${reviewedTag}`);
          });
        }
      }

      if (includeDelivered && includePending) {
        lines.push('');
      }

      if (includePending) {
        lines.push(`⏳ *PENDENTES (${group.pending.length}):*`);
        if (group.pending.length === 0) {
          lines.push('_Todos os formandos da lista oficial já enviaram!_ 🎉');
        } else {
          group.pending.forEach((item, idx) => {
            lines.push(`${idx + 1}. ${item.name}`);
          });
        }
      }
    }

    if (includeDelivered && group.unlisted.length > 0) {
      if (group.hasChecklist) lines.push('');
      const unlistedHeader = group.hasChecklist
        ? `⚠️ *ENVIARAM FORA DA LISTA OFICIAL (${group.unlisted.length}):*`
        : `✅ *JÁ ENVIARAM (${group.unlisted.length})* _(lista oficial ainda não cadastrada)_:`;
      lines.push(unlistedHeader);
      group.unlisted.forEach((item, idx) => {
        const reviewedTag = item.reviewed ? ' ✓' : '';
        lines.push(`${idx + 1}. ${item.name}${reviewedTag}`);
      });
    }
  }

  if (includeDelivered && totals.totalReceived > 0) {
    lines.push('');
    lines.push('_Legenda: ✓ indica áudio já conferido pela produção._');
  }

  return lines.join('\n');
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Monta planilha CSV completa (Entregues, Pendentes e Fora da lista oficial)
 * compatível com Excel em português (UTF-8 com BOM e separador ";").
 */
export function buildOrganizationCsv(reportData) {
  const header = [
    'Local / Turma',
    'Formando(a)',
    'Status',
    'Conferida',
    'Música / Arquivo',
    'Início da Música',
    'Duração',
    'Protocolo',
    'Telefone',
    'Data de Envio',
    'Observação',
  ];

  const rows = [];

  for (const group of reportData?.groups || []) {
    for (const item of group.delivered) {
      rows.push([
        escapeCsvCell(group.location),
        escapeCsvCell(item.name),
        escapeCsvCell('Entregue'),
        escapeCsvCell(item.reviewed ? 'Sim' : 'Não'),
        escapeCsvCell(item.songFile || item.songName),
        escapeCsvCell(item.hasCustomStart ? item.startTime : '00:00 (Do início)'),
        escapeCsvCell(item.duration),
        escapeCsvCell(item.protocol),
        escapeCsvCell(item.phone),
        escapeCsvCell(item.createdAt),
        escapeCsvCell(
          item.submittedName &&
            item.submittedName.toLowerCase() !== item.name.toLowerCase()
            ? `Enviado como: ${item.submittedName}`
            : ''
        ),
      ]);
    }

    for (const item of group.pending) {
      rows.push([
        escapeCsvCell(group.location),
        escapeCsvCell(item.name),
        escapeCsvCell('Pendente'),
        escapeCsvCell('—'),
        escapeCsvCell('—'),
        escapeCsvCell('—'),
        escapeCsvCell('—'),
        escapeCsvCell('—'),
        escapeCsvCell(''),
        escapeCsvCell(''),
        escapeCsvCell('Aguardando envio da música'),
      ]);
    }

    for (const item of group.unlisted) {
      rows.push([
        escapeCsvCell(group.location),
        escapeCsvCell(item.name),
        escapeCsvCell(group.hasChecklist ? 'Fora da lista oficial' : 'Entregue'),
        escapeCsvCell(item.reviewed ? 'Sim' : 'Não'),
        escapeCsvCell(item.songFile || item.songName),
        escapeCsvCell(item.hasCustomStart ? item.startTime : '00:00 (Do início)'),
        escapeCsvCell(item.duration),
        escapeCsvCell(item.protocol),
        escapeCsvCell(item.phone),
        escapeCsvCell(item.createdAt),
        escapeCsvCell(
          group.hasChecklist
            ? 'Enviou música, mas não consta na lista oficial da turma'
            : 'Sem lista oficial cadastrada para este local'
        ),
      ]);
    }
  }

  return '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
}

export function buildOrganizationCsvFilename(reportData) {
  const scopeSlug = slugify(reportData?.scopeTitle || 'todos') || 'todos';
  return `relacao-organizacao-${scopeSlug}.csv`;
}

export function downloadOrganizationCsv(reportData) {
  const csv = buildOrganizationCsv(reportData);
  const filename = buildOrganizationCsvFilename(reportData);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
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
