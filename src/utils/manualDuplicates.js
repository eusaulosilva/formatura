/**
 * Controle manual de músicas repetidas (visão exclusiva do DJ / organização).
 * Persistido localmente no navegador (sem alterar planilha, Google Drive ou visão do formando).
 *
 * Estrutura salva: { [submissionId: string]: string[] } (vínculos simétricos A <-> B).
 */

export const MANUAL_DUPLICATES_STORAGE_KEY = 'formatura_dj_manual_duplicates_v1';

export function loadManualDuplicateLinks() {
  try {
    const raw = localStorage.getItem(MANUAL_DUPLICATES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const normalized = {};
    for (const [key, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      const clean = Array.from(
        new Set(list.map((id) => String(id || '').trim()).filter((id) => id && id !== key))
      );
      if (clean.length > 0) {
        normalized[String(key)] = clean;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

export function saveManualDuplicateLinks(links) {
  try {
    localStorage.setItem(MANUAL_DUPLICATES_STORAGE_KEY, JSON.stringify(links || {}));
  } catch {
    // ignora erro de quota
  }
}

/**
 * Atualiza os vínculos de uma música de forma simétrica (se A é repetida com B, B também aponta para A).
 */
export function setLinksForSubmission(currentLinks, sourceId, targetIds) {
  const src = String(sourceId || '').trim();
  if (!src) return currentLinks || {};

  const next = {};
  for (const [k, list] of Object.entries(currentLinks || {})) {
    next[k] = Array.isArray(list) ? [...list] : [];
  }

  const prevTargets = new Set(next[src] || []);
  const newTargets = Array.from(
    new Set((targetIds || []).map((id) => String(id || '').trim()).filter((id) => id && id !== src))
  );
  const newTargetSet = new Set(newTargets);

  // Remove vínculo reverso de quem foi desmarcado
  prevTargets.forEach((oldId) => {
    if (!newTargetSet.has(oldId) && Array.isArray(next[oldId])) {
      next[oldId] = next[oldId].filter((id) => id !== src);
      if (next[oldId].length === 0) delete next[oldId];
    }
  });

  // Adiciona vínculo reverso em quem foi marcado
  newTargets.forEach((tid) => {
    const existing = Array.isArray(next[tid]) ? next[tid] : [];
    if (!existing.includes(src)) {
      next[tid] = [...existing, src];
    }
  });

  if (newTargets.length > 0) {
    next[src] = newTargets;
  } else {
    delete next[src];
  }

  return next;
}

/**
 * Retorna os objetos de envios válidos atualmente vinculados a um envio.
 */
export function getLinkedSubmissions(links, submissionId, allSubmissions) {
  const id = String(submissionId || '').trim();
  const linkedIds = links?.[id];
  if (!Array.isArray(linkedIds) || linkedIds.length === 0) return [];
  const byId = new Map((allSubmissions || []).map((item) => [String(item.id), item]));
  return linkedIds
    .map((tid) => byId.get(String(tid)))
    .filter(Boolean);
}

/**
 * Formata um rótulo compacto para exibição nos selos/cartões:
 * ex.: "João Silva" ou "João Silva +1"
 */
export function formatLinkedNamesShort(linkedItems) {
  if (!Array.isArray(linkedItems) || linkedItems.length === 0) return '';
  const firstFull = String(
    linkedItems[0].student_name || linkedItems[0].studentName || 'Formando'
  ).trim();
  const parts = firstFull.split(/\s+/);
  const shortName = parts.length >= 2 ? `${parts[0]} ${parts[1]}` : parts[0];
  if (linkedItems.length === 1) return shortName;
  return `${shortName} +${linkedItems.length - 1}`;
}
