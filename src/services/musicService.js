/**
 * Camada de serviço unificada:
 * - Modo Google Drive + Planilhas (via Google Apps Script) com SHA-256, backup automático,
 *   configurações dinâmicas, prazo automático, consulta por protocolo e aviso por e-mail
 * - Cache LRU em memória de áudios baixados (Ouvir -> Baixar -> ZIP -> Modo Mesa de Som)
 * - Modo Demonstração Local (IndexedDB + localStorage) para testes imediatos
 */
import { APP_CONFIG, isAppsScriptConfigured } from '../config.js';
import {
  base64ToBlob,
  buildProtocolCode,
  buildUniqueDownloadFilename,
  computeFileSha256,
  fileToBase64,
  formatBytes,
  getFileExtension,
  normalizeSongTitleForComparison,
  resolveAudioMimeType,
  sanitizeFolderName,
  stripFileExtension,
  validateAudioFile
} from '../utils/audioUtils.js';
import {
  clearAllOfflineAudioBlobs,
  deleteOfflineAudioBlob,
  getOfflineAudioBlob,
  listOfflineCachedKeys,
  readOfflineSubmissionsSnapshot,
  saveOfflineAudioBlob,
  saveOfflineSubmissionsSnapshot
} from '../utils/offlineAudioCache.js';
import { detectSlowNetwork } from '../utils/mp3Compressor.js';

const DEMO_DB_NAME = 'formatura_drive_demo_v2';
const DEMO_STORE_NAME = 'submissions';
const SESSION_TOKEN_KEY = 'formatura_admin_session_token';
const DEMO_SETTINGS_KEY = 'formatura_demo_settings_v2';
const PUBLIC_SETTINGS_CACHE_KEY = 'formatura_public_settings_cache_v2';
const DEFAULT_CLOSED_MESSAGE =
  'O prazo para envio das músicas foi encerrado pela comissão de formatura.';

// Cache LRU em memória para áudios baixados no Painel Admin e Modo Mesa de Som
const MAX_CACHED_BLOBS = 80;
const MAX_CACHED_BYTES = 350 * 1024 * 1024;
const audioBlobCache = new Map();
let audioBlobCacheBytes = 0;

export function isAudioBlobCached(fileId) {
  return Boolean(fileId && audioBlobCache.has(fileId));
}

function getCachedAudioBlob(fileId) {
  if (!fileId || !audioBlobCache.has(fileId)) return null;
  const blob = audioBlobCache.get(fileId);
  audioBlobCache.delete(fileId);
  audioBlobCache.set(fileId, blob);
  return blob;
}

function putCachedAudioBlob(fileId, blob) {
  if (!fileId || !blob || blob.size > 30 * 1024 * 1024) return;
  if (audioBlobCache.has(fileId)) {
    audioBlobCacheBytes -= audioBlobCache.get(fileId).size;
    audioBlobCache.delete(fileId);
  }
  while (
    audioBlobCache.size >= MAX_CACHED_BLOBS ||
    audioBlobCacheBytes + blob.size > MAX_CACHED_BYTES
  ) {
    const oldestKey = audioBlobCache.keys().next().value;
    if (!oldestKey) break;
    audioBlobCacheBytes -= audioBlobCache.get(oldestKey).size;
    audioBlobCache.delete(oldestKey);
  }
  audioBlobCache.set(fileId, blob);
  audioBlobCacheBytes += blob.size;
}

function invalidateCachedAudioBlob(fileId) {
  if (fileId && audioBlobCache.has(fileId)) {
    audioBlobCacheBytes -= audioBlobCache.get(fileId).size;
    audioBlobCache.delete(fileId);
  }
}

function clearAudioBlobCache() {
  audioBlobCache.clear();
  audioBlobCacheBytes = 0;
}

export function getEffectiveDeadlineForLocation(settings, locationName) {
  const map = settings?.locationDeadlines || {};
  const target = String(locationName || '').trim().toLowerCase();
  if (target) {
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase() === target && v) return v;
    }
  }
  return settings?.deadlineAt || '';
}

export function isLocationManuallyClosed(settings, locationName) {
  const closedList = Array.isArray(settings?.closedLocations) ? settings.closedLocations : [];
  const target = String(locationName || '').trim().toLowerCase();
  return Boolean(target && closedList.some((c) => String(c || '').trim().toLowerCase() === target));
}

export function isLocationOpenAt(settings, locationName, nowMs = Date.now()) {
  if (!settings || settings.submissionsOpen === false) return false;
  if (isLocationManuallyClosed(settings, locationName)) return false;
  const deadline = getEffectiveDeadlineForLocation(settings, locationName);
  if (!deadline) return true;
  const ms = new Date(deadline).getTime();
  return Number.isNaN(ms) || nowMs <= ms;
}

function normalizeSettingsPayload(raw = {}) {
  const submissionsOpen = raw.manualOpen !== undefined
    ? raw.manualOpen !== false
    : raw.submissionsOpen !== false;
  const deadlineAt = String(raw.deadlineAt || '').trim();
  const locationDeadlines =
    raw.locationDeadlines && typeof raw.locationDeadlines === 'object'
      ? raw.locationDeadlines
      : {};
  const closedLocations = Array.isArray(raw.closedLocations) ? raw.closedLocations : [];

  const locations =
    Array.isArray(raw.locations) && raw.locations.length > 0
      ? raw.locations
      : APP_CONFIG.locations;

  const base = { submissionsOpen, deadlineAt, locationDeadlines, closedLocations };
  const anyLocationOpen =
    submissionsOpen &&
    (locations.length === 0
      ? isLocationOpenAt(base, '')
      : locations.some((loc) => isLocationOpenAt(base, loc)));

  const effectiveOpen =
    raw.effectiveOpen !== undefined
      ? Boolean(raw.effectiveOpen) && anyLocationOpen
      : anyLocationOpen;

  return {
    eventName: String(raw.eventName || '').trim() || APP_CONFIG.eventName,
    eventSubtitle: String(raw.eventSubtitle || '').trim() || APP_CONFIG.eventSubtitle,
    logoUrl: String(raw.logoUrl || '').trim(),
    locations,
    submissionsOpen,
    deadlineAt,
    locationDeadlines,
    closedLocations,
    effectiveOpen,
    closedMessage: String(raw.closedMessage || '').trim() || DEFAULT_CLOSED_MESSAGE,
    notifyEmail: String(raw.notifyEmail || '').trim(),
    notifyOnUpload: Boolean(raw.notifyOnUpload),
    lastEmailError: String(raw.lastEmailError || '').trim(),
    expectedStudents:
      raw.expectedStudents && typeof raw.expectedStudents === 'object'
        ? raw.expectedStudents
        : {}
  };
}

function readDemoSettings() {
  try {
    const raw = localStorage.getItem(DEMO_SETTINGS_KEY);
    if (!raw) return normalizeSettingsPayload({});
    return normalizeSettingsPayload(JSON.parse(raw));
  } catch {
    return normalizeSettingsPayload({});
  }
}

function writeDemoSettings(partial) {
  const current = readDemoSettings();
  const merged = normalizeSettingsPayload({ ...current, ...partial });
  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(merged));
  return merged;
}

export function getServiceMode() {
  return isAppsScriptConfigured() ? 'google' : 'demo';
}

export function getCachedFormStatus() {
  if (getServiceMode() === 'demo') {
    return readDemoSettings();
  }
  try {
    const raw =
      localStorage.getItem(PUBLIC_SETTINGS_CACHE_KEY) ||
      sessionStorage.getItem(PUBLIC_SETTINGS_CACHE_KEY);
    if (!raw) return null;
    return normalizeSettingsPayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

function saveCachedPublicSettings(settings) {
  try {
    const { notifyEmail, notifyOnUpload, lastEmailError, expectedStudents, ...pub } = settings;
    const serialized = JSON.stringify(pub);
    localStorage.setItem(PUBLIC_SETTINGS_CACHE_KEY, serialized);
    sessionStorage.setItem(PUBLIC_SETTINGS_CACHE_KEY, serialized);
  } catch {
    // ignora storage bloqueado
  }
}

export async function getFormStatus() {
  if (getServiceMode() === 'demo') {
    return readDemoSettings();
  }

  // Usa GET (doGet) como prioridade pois é mais leve e já retorna locationDeadlines;
  // cai para POST action='status' como fallback.
  let data;
  try {
    const res = await fetch(APP_CONFIG.appsScriptUrl, { method: 'GET' });
    if (!res.ok) throw new Error('GET status failed');
    data = await res.json();
    if (!data?.ok) throw new Error('Invalid GET payload');
  } catch {
    data = await callAppsScript({ action: 'status' });
  }

  const settings = normalizeSettingsPayload({
    eventName: data.eventName,
    eventSubtitle: data.eventSubtitle,
    logoUrl: data.logoUrl,
    locations: data.locations,
    manualOpen: data.manualOpen !== undefined ? data.manualOpen : data.submissionsOpen,
    effectiveOpen: data.submissionsOpen,
    deadlineAt: data.deadlineAt,
    locationDeadlines: data.locationDeadlines,
    closedLocations: data.closedLocations,
    closedMessage: data.closedMessage
  });
  saveCachedPublicSettings(settings);
  return settings;
}

export async function setSubmissionsStatus({ submissionsOpen, closedMessage }) {
  const cleanMessage = String(closedMessage || '').trim() || DEFAULT_CLOSED_MESSAGE;

  if (getServiceMode() === 'demo') {
    return writeDemoSettings({
      submissionsOpen: Boolean(submissionsOpen),
      closedMessage: cleanMessage
    });
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'set_submissions_status',
    token,
    submissionsOpen: Boolean(submissionsOpen),
    closedMessage: cleanMessage
  });
  const settings = normalizeSettingsPayload(
    data.settings || {
      submissionsOpen: data.submissionsOpen,
      effectiveOpen: data.effectiveOpen,
      closedMessage: data.closedMessage
    }
  );
  saveCachedPublicSettings(settings);
  return settings;
}

export async function saveAdminSettings(nextSettings) {
  if (getServiceMode() === 'demo') {
    return writeDemoSettings(nextSettings);
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'save_settings',
    token,
    eventName: nextSettings.eventName,
    eventSubtitle: nextSettings.eventSubtitle,
    logoUrl: nextSettings.logoUrl,
    locations: nextSettings.locations,
    deadlineAt: nextSettings.deadlineAt,
    locationDeadlines: nextSettings.locationDeadlines || {},
    closedLocations: nextSettings.closedLocations || [],
    notifyEmail: nextSettings.notifyEmail,
    notifyOnUpload: Boolean(nextSettings.notifyOnUpload),
    ...(nextSettings.expectedStudents ? { expectedStudents: nextSettings.expectedStudents } : {})
  });
  const settings = normalizeSettingsPayload(data.settings || nextSettings);
  saveCachedPublicSettings(settings);
  return settings;
}

export async function sendAdminTestEmail(email) {
  if (getServiceMode() === 'demo') {
    throw new Error(
      'No modo demonstração local não há envio real de e-mail. Conecte o Google Apps Script para testar.'
    );
  }
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  return callAppsScript({
    action: 'send_test_email',
    token,
    email: String(email || '').trim()
  });
}

export async function saveExpectedStudentsMap(expectedStudents) {
  if (getServiceMode() === 'demo') {
    return writeDemoSettings({ expectedStudents });
  }
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'save_expected_students',
    token,
    expectedStudents
  });
  const settings = normalizeSettingsPayload(data.settings || { expectedStudents });
  return settings;
}

export async function checkProtocolStatus(query) {
  const cleanQuery = String(query || '').trim();
  if (cleanQuery.length < 4) {
    throw new Error('Digite o protocolo (ex.: #A1B2C3D4) ou seu telefone com DDD.');
  }

  if (getServiceMode() === 'demo') {
    const records = await demoGetAllRecords();
    const cleanProto = cleanQuery.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const digits = cleanQuery.replace(/\D/g, '');
    const isPhone = digits.length >= 10 && digits.length <= 13;

    const matches = records
      .filter((item) => {
        const proto = buildProtocolCode(item.id).replace('#', '');
        const itemDigits = String(item.phone || '').replace(/\D/g, '');
        const protoHit = cleanProto.length >= 6 && proto === cleanProto.slice(0, 8);
        const phoneHit =
          isPhone &&
          itemDigits.length >= 10 &&
          (itemDigits === digits || `55${itemDigits}` === digits || itemDigits === `55${digits}`);
        return protoHit || phoneHit;
      })
      .map((item) => ({
        id: item.id,
        protocol: buildProtocolCode(item.id),
        student_name: item.student_name,
        location: item.location,
        download_filename: item.download_filename,
        original_filename: item.original_filename,
        duration_formatted: item.duration_formatted,
        start_time: item.start_time,
        reviewed: Boolean(item.reviewed),
        created_at: item.created_at
      }));
    return matches;
  }

  const data = await callAppsScript({
    action: 'check_protocol',
    query: cleanQuery
  });
  return data.matches || [];
}

/* ============================
 * CLIENTE GOOGLE APPS SCRIPT
 * ============================ */
async function callAppsScript(payload) {
  const response = await fetch(APP_CONFIG.appsScriptUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Erro de comunicação com o Google Apps Script (HTTP ${response.status}).`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      'Resposta inválida do Google Apps Script. Verifique se o Web App foi implantado com acesso "Qualquer pessoa".'
    );
  }

  if (!data.ok) {
    throw new Error(data.error || 'Erro retornado pelo servidor Google.');
  }

  return data;
}

/**
 * Upload binário direto para a URL Resumable da API do Google Drive (3x–5x mais rápido,
 * sem Base64 e com barra de progresso real de megabytes enviados!).
 */
// Memoriza na sessão se o Code.gs publicado já suporta upload binário direto/pré-upload,
// evitando gastar 3-4s de tentativa extra no 3G caso ainda não tenha sido reimplantado.
let serverSupportsResumable = true;

function uploadBinaryToDriveResumableUrl(uploadUrl, file, mimeType, onProgress, onXhrCreated) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onXhrCreated?.(xhr);
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.timeout = 240000;

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      const ratio = Math.min(1, event.loaded / event.total);
      const pct = 15 + ratio * 75; // 15% -> 90%
      onProgress?.(
        pct,
        `Enviando áudio: ${formatBytes(event.loaded)} de ${formatBytes(event.total)}`,
        'uploading',
        ratio
      );
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.id) {
            resolve(parsed);
            return;
          }
        } catch {
          // continua para erro abaixo
        }
      }
      reject(new Error(`Falha no upload direto ao Drive (HTTP ${xhr.status}).`));
    };

    xhr.onerror = () => reject(new Error('Erro de rede no upload direto ao Drive.'));
    xhr.onabort = () => reject(new DOMException('Pré-upload cancelado.', 'AbortError'));
    xhr.ontimeout = () => reject(new Error('Tempo esgotado no upload direto ao Drive.'));
    xhr.send(file);
  });
}

/**
 * Inicia pré-upload em segundo plano assim que o formando seleciona o local e o arquivo,
 * aproveitando os segundos em que ele digita o nome/telefone ou escolhe o minuto de entrada!
 */
export function startBackgroundPreupload({ file, location, onByteRatio }) {
  const cleanLocation = sanitizeFolderName(location);
  if (
    getServiceMode() !== 'google' ||
    !serverSupportsResumable ||
    !file ||
    !cleanLocation
  ) {
    return null;
  }

  let aborted = false;
  let activeXhr = null;
  let finishedTicket = null;
  let finishedFileId = null;
  let currentRatio = 0;
  let progressListener = null;

  const mimeType = resolveAudioMimeType(file);
  const ext = getFileExtension(file.name) || '.mp3';

  const promise = (async () => {
    const initData = await callAppsScript({
      action: 'init_preupload',
      location: cleanLocation,
      mimeType,
      expectedSize: file.size,
      ext,
      origin: window.location.origin
    });

    if (aborted) {
      throw new DOMException('Cancelado', 'AbortError');
    }

    finishedTicket = initData.preTicket;
    const driveJson = await uploadBinaryToDriveResumableUrl(
      initData.uploadUrl,
      file,
      mimeType,
      (pct, label, stage, ratio) => {
        currentRatio = ratio ?? currentRatio;
        onByteRatio?.(currentRatio);
        progressListener?.(pct, label, stage);
      },
      (xhr) => {
        activeXhr = xhr;
        if (aborted) xhr.abort();
      }
    );

    finishedFileId = driveJson.id;
    currentRatio = 1;
    onByteRatio?.(1);

    if (aborted) {
      cancelServerPreupload(finishedTicket, finishedFileId);
      throw new DOMException('Cancelado', 'AbortError');
    }

    return {
      preTicket: finishedTicket,
      fileId: finishedFileId
    };
  })().catch((err) => {
    if (String(err?.message || '').includes('Ação desconhecida:')) {
      serverSupportsResumable = false;
    }
    throw err;
  });

  // Evita UnhandledRejection caso o aluno não chegue a clicar em Enviar
  promise.catch(() => {});

  return {
    file,
    location: cleanLocation,
    promise,
    getRatio: () => currentRatio,
    attachProgress: (fn) => {
      progressListener = fn;
    },
    abort: () => {
      if (aborted) return;
      aborted = true;
      if (activeXhr) {
        try {
          activeXhr.abort();
        } catch {
          // ignora
        }
      }
      if (finishedTicket && finishedFileId) {
        cancelServerPreupload(finishedTicket, finishedFileId);
      }
    }
  };
}

function cancelServerPreupload(preTicket, fileId) {
  if (!preTicket) return;
  fetch(APP_CONFIG.appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'cancel_preupload',
      preTicket,
      fileId: fileId || ''
    })
  }).catch(() => {});
}

/**
 * Dispara backup imutável em segundo plano (fire-and-forget),
 * sem fazer o formando esperar após o arquivo principal já estar salvo!
 */
function triggerPostUploadTasksInBackground(postTaskTicket) {
  if (!postTaskTicket) return;
  fetch(APP_CONFIG.appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'post_upload_tasks',
      postTaskTicket
    })
  }).catch(() => {});
}

async function callAppsScriptUpload(payload, originalFileSize, onProgress) {
  let currentPercent = 28;
  // Ajusta estimativa conforme velocidade da rede (ex.: 3G ~65 KB/s vs 4G/Wi-Fi ~550 KB/s)
  const slowNet = detectSlowNetwork();
  const bytesPerSecEstimate = slowNet ? 65 * 1024 : 550 * 1024;
  const payloadBytes = Math.round(originalFileSize * 1.34);
  const estimatedSeconds = Math.max(4, Math.min(140, Math.ceil(payloadBytes / bytesPerSecEstimate) + 3));
  const startedAt = Date.now();

  const timer = setInterval(() => {
    const elapsedSec = (Date.now() - startedAt) / 1000;
    const ratio = Math.min(1, elapsedSec / estimatedSeconds);
    const target = 28 + ratio * 64;
    currentPercent = Math.min(92, Math.max(currentPercent, target));

    if (currentPercent < 72) {
      onProgress?.(
        currentPercent,
        `Enviando áudio (${formatBytes(originalFileSize)}) para o Google Drive...`,
        'uploading'
      );
    } else {
      onProgress?.(
        currentPercent,
        'Salvando e verificando integridade (SHA-256) no Google Drive...',
        'processing'
      );
    }
  }, 350);

  try {
    return await callAppsScript(payload);
  } finally {
    clearInterval(timer);
  }
}

/* ============================
 * INDEXEDDB (MODO DEMONSTRAÇÃO)
 * ============================ */
function openDemoDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DEMO_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DEMO_STORE_NAME)) {
        db.createObjectStore(DEMO_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function demoGetAllRecords() {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readonly');
    const req = tx.objectStore(DEMO_STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = req.result || [];
      items.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

async function demoPutRecord(record) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readwrite');
    tx.objectStore(DEMO_STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

async function demoGetRecordById(id) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readonly');
    const req = tx.objectStore(DEMO_STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function demoDeleteRecord(id) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readwrite');
    tx.objectStore(DEMO_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ============================
 * ENVIO E AUTOATENDIMENTO DO FORMANDO
 * ============================ */
function parseClassDuplicateError(err) {
  const msg = String(err?.message || '');
  if (!msg.startsWith('CLASS_DUPLICATE:')) return null;
  const raw = msg.slice('CLASS_DUPLICATE:'.length);
  const [matchedStudent, matchedSong] = raw.split('||');
  const structured = new Error(
    `Outro formando deste local (${matchedStudent || 'colega da turma'}) já enviou esta mesma música (${matchedSong || 'arquivo igual'}).`
  );
  structured.code = 'CLASS_DUPLICATE';
  structured.matchedStudent = matchedStudent || 'Colega da turma';
  structured.matchedSong = matchedSong || '';
  return structured;
}

function isBusinessRuleErrorMessage(msg) {
  return (
    msg.startsWith('CLASS_DUPLICATE:') ||
    msg.includes('Prazo') ||
    msg.includes('prazo') ||
    msg.includes('já foi enviada') ||
    msg.includes('Local não autorizado') ||
    msg.includes('Formato não permitido') ||
    msg.includes('limite máximo') ||
    msg.includes('não confere') ||
    msg.includes('não encontrado')
  );
}

function findDemoClassmateDuplicate(records, cleanLocation, trimmedName, sha256, originalName, ignoreId = '') {
  const targetNorm = normalizeSongTitleForComparison(originalName);
  for (const r of records) {
    if (ignoreId && r.id === ignoreId) continue;
    if (r.location.toLowerCase() !== cleanLocation.toLowerCase()) continue;
    if (r.student_name.trim().toLowerCase() === trimmedName.toLowerCase()) continue;

    if (sha256 && r.sha256 && r.sha256 === sha256) {
      return { matchedStudent: r.student_name, matchedSong: r.original_filename || r.download_filename };
    }
    if (targetNorm.length >= 6) {
      const rowNorm = normalizeSongTitleForComparison(r.original_filename);
      if (rowNorm.length >= 6 && rowNorm === targetNorm) {
        return { matchedStudent: r.student_name, matchedSong: r.original_filename };
      }
    }
  }
  return null;
}

export async function submitStudentSong({
  studentName,
  phone,
  location,
  file,
  originalDisplayFilename,
  durationSeconds,
  durationFormatted,
  startTime,
  precomputedSha256,
  preuploadHandle,
  confirmClassDuplicate = false,
  onProgress
}) {
  const validation = validateAudioFile(file, APP_CONFIG);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const trimmedName = studentName.trim();
  const trimmedPhone = phone.trim();
  const cleanLocation = sanitizeFolderName(location);
  const cleanStartTime = String(startTime || '').trim();
  const ext = validation.extension;
  const mimeType = resolveAudioMimeType(file);
  const recordedOriginalName = String(originalDisplayFilename || file.name || 'musica.mp3').trim();

  if (!cleanLocation) {
    throw new Error('Selecione o local (pasta) da formatura.');
  }

  if (getServiceMode() === 'demo') {
    const demoSettings = readDemoSettings();
    if (!demoSettings.submissionsOpen) {
      throw new Error(`Prazo de envio encerrado. ${demoSettings.closedMessage}`);
    }
    if (!isLocationOpenAt(demoSettings, cleanLocation)) {
      throw new Error(
        `O prazo para envio das músicas de ${cleanLocation} foi encerrado. ${demoSettings.closedMessage}`
      );
    }

    onProgress?.(20, 'Calculando assinatura de integridade (SHA-256)...', 'preparing');
    const sha256 = precomputedSha256 || (await computeFileSha256(file));

    onProgress?.(50, 'Verificando pasta local...', 'uploading');
    const existing = await demoGetAllRecords();

    const duplicate = existing.find(
      (r) =>
        r.location.toLowerCase() === cleanLocation.toLowerCase() &&
        r.student_name.trim().toLowerCase() === trimmedName.toLowerCase() &&
        sha256 &&
        r.sha256 === sha256
    );
    if (duplicate) {
      throw new Error(
        `Esta mesma música já foi enviada anteriormente para "${trimmedName}" na pasta ${cleanLocation} (${duplicate.download_filename}).`
      );
    }

    if (!confirmClassDuplicate) {
      const classDup = findDemoClassmateDuplicate(
        existing,
        cleanLocation,
        trimmedName,
        sha256,
        file.name
      );
      if (classDup) {
        const dupErr = new Error(
          `Outro formando de ${cleanLocation} (${classDup.matchedStudent}) já enviou esta mesma música (${classDup.matchedSong}).`
        );
        dupErr.code = 'CLASS_DUPLICATE';
        dupErr.matchedStudent = classDup.matchedStudent;
        dupErr.matchedSong = classDup.matchedSong;
        throw dupErr;
      }
    }

    const sameFolderNames = existing
      .filter((r) => r.location.toLowerCase() === cleanLocation.toLowerCase())
      .map((r) => r.download_filename);

    const downloadFilename = buildUniqueDownloadFilename(trimmedName, ext, sameFolderNames);
    const id = crypto.randomUUID ? crypto.randomUUID() : `demo-${Date.now()}-${Math.random()}`;
    onProgress?.(80, `Salvando em ${cleanLocation}/${downloadFilename}...`, 'processing');

    const record = {
      id,
      location: cleanLocation,
      student_name: trimmedName,
      phone: trimmedPhone,
      original_filename: file.name,
      download_filename: downloadFilename,
      file_size: file.size,
      mime_type: mimeType,
      duration_formatted: durationFormatted || '—',
      start_time: cleanStartTime,
      reviewed: false,
      sha256,
      backup_url: '',
      file_id: id,
      drive_url: '',
      created_at: new Date().toISOString(),
      blob: file
    };

    await demoPutRecord(record);
    onProgress?.(100, 'Concluído com integridade verificada!', 'done');
    const { blob, ...submission } = record;
    return submission;
  }

  // MODO GOOGLE DRIVE + PLANILHA
  onProgress?.(10, 'Preparando envio rápido...', 'preparing');
  const sha256 = precomputedSha256 || (await computeFileSha256(file));

  // CAMINHO ULTRA-RÁPIDO 1: Aproveita o Pré-Upload que já estava enviando os bytes em 2º plano!
  if (
    preuploadHandle &&
    preuploadHandle.file === file &&
    preuploadHandle.location.toLowerCase() === cleanLocation.toLowerCase()
  ) {
    try {
      const currentRatio = preuploadHandle.getRatio();
      if (currentRatio > 0 && currentRatio < 1) {
        onProgress?.(
          15 + currentRatio * 75,
          `Concluindo envio já adiantado (${Math.round(currentRatio * 100)}%)...`,
          'uploading'
        );
      }
      preuploadHandle.attachProgress((pct, label, stage) => {
        onProgress?.(pct, label, stage);
      });

      const { preTicket, fileId } = await preuploadHandle.promise;
      onProgress?.(93, 'Confirmando protocolo na planilha...', 'processing');

      const finalPre = await callAppsScript({
        action: 'finalize_preupload',
        preTicket,
        fileId,
        studentName: trimmedName,
        phone: trimmedPhone,
        originalFilename: recordedOriginalName,
        expectedSha256: sha256,
        durationFormatted: durationFormatted || '',
        startTime: cleanStartTime,
        confirmClassDuplicate: Boolean(confirmClassDuplicate)
      });

      triggerPostUploadTasksInBackground(finalPre.postTaskTicket);
      onProgress?.(100, 'Salvo com sucesso!', 'done');
      return finalPre.submission;
    } catch (preErr) {
      const parsedPreDup = parseClassDuplicateError(preErr);
      if (parsedPreDup) throw parsedPreDup;
      const preMsg = String(preErr?.message || '');
      if (isBusinessRuleErrorMessage(preMsg)) throw preErr;
      // Se o pré-upload falhou por rede ou Code.gs antigo, segue para o fluxo direto abaixo
    }
  }

  // CAMINHO RÁPIDO 2: Upload binário direto (sem Base64)
  if (serverSupportsResumable) {
    try {
      const initData = await callAppsScript({
        action: 'init_upload',
        studentName: trimmedName,
        phone: trimmedPhone,
        location: cleanLocation,
        originalFilename: recordedOriginalName,
        mimeType,
        fileSize: file.size,
        expectedSize: file.size,
        expectedSha256: sha256,
        durationSeconds: Number(durationSeconds) || 0,
        durationFormatted: durationFormatted || '',
        startTime: cleanStartTime,
        confirmClassDuplicate: Boolean(confirmClassDuplicate),
        origin: window.location.origin
      });

      const driveFileJson = await uploadBinaryToDriveResumableUrl(
        initData.uploadUrl,
        file,
        mimeType,
        onProgress
      );

      onProgress?.(93, 'Confirmando registro na planilha...', 'processing');
      const finalData = await callAppsScript({
        action: 'finalize_upload',
        uploadTicket: initData.uploadTicket,
        fileId: driveFileJson.id
      });

      triggerPostUploadTasksInBackground(finalData.postTaskTicket);

      onProgress?.(100, 'Salvo com sucesso!', 'done');
      return finalData.submission;
    } catch (directErr) {
      const parsedDup = parseClassDuplicateError(directErr);
      if (parsedDup) throw parsedDup;

      const msg = String(directErr?.message || '');
      if (msg.includes('Ação desconhecida:')) {
        serverSupportsResumable = false;
      }
      if (isBusinessRuleErrorMessage(msg)) {
        throw directErr;
      }
    }
  }

  // CAMINHO 3 (FALLBACK COMPATÍVEL): Base64 caso o Code.gs ainda não tenha sido republicado
  onProgress?.(22, 'Preparando envio seguro...', 'preparing');
  const fileBase64 = await fileToBase64(file);

  onProgress?.(
    28,
    `Enviando áudio (${formatBytes(file.size)}) para a pasta "${cleanLocation}"...`,
    'uploading'
  );
  try {
    const fallbackResult = await callAppsScriptUpload(
      {
        action: 'upload',
        studentName: trimmedName,
        phone: trimmedPhone,
        location: cleanLocation,
        originalFilename: recordedOriginalName,
        mimeType,
        fileSize: file.size,
        expectedSize: file.size,
        expectedSha256: sha256,
        durationSeconds: Number(durationSeconds) || 0,
        durationFormatted: durationFormatted || '',
        startTime: cleanStartTime,
        confirmClassDuplicate: Boolean(confirmClassDuplicate),
        fileBase64
      },
      file.size,
      onProgress
    );

    triggerPostUploadTasksInBackground(fallbackResult.postTaskTicket);
    onProgress?.(100, 'Salvo e verificado com sucesso!', 'done');
    return fallbackResult.submission;
  } catch (fbErr) {
    const fbDup = parseClassDuplicateError(fbErr);
    if (fbDup) throw fbDup;
    throw fbErr;
  }
}

export async function updateStudentStartTime({ id, protocol, phone, startTime }) {
  const cleanPhone = String(phone || '').trim();
  const cleanStart = String(startTime || '').trim();

  if (getServiceMode() === 'demo') {
    const records = await demoGetAllRecords();
    const digits = cleanPhone.replace(/\D/g, '');
    const protoClean = String(protocol || id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const match = records.find((r) => {
      const rProto = buildProtocolCode(r.id).replace('#', '');
      return r.id === id || (protoClean.length >= 6 && rProto === protoClean.slice(0, 8));
    });
    if (!match) throw new Error('Protocolo não encontrado.');
    const rDigits = String(match.phone || '').replace(/\D/g, '');
    if (rDigits !== digits && `55${rDigits}` !== digits && rDigits !== `55${digits}`) {
      throw new Error('O telefone informado não confere com o cadastrado neste protocolo.');
    }
    const demoSettings = readDemoSettings();
    if (!isLocationOpenAt(demoSettings, match.location)) {
      throw new Error(`O prazo para alterações em ${match.location} já foi encerrado.`);
    }
    match.start_time = cleanStart;
    match.reviewed = false;
    await demoPutRecord(match);
    const { blob, ...sub } = match;
    return sub;
  }

  const data = await callAppsScript({
    action: 'student_update_start',
    id: id || '',
    protocol: protocol || '',
    phone: cleanPhone,
    startTime: cleanStart
  });
  return data.submission;
}

export async function replaceStudentSong({
  id,
  protocol,
  phone,
  file,
  durationSeconds,
  durationFormatted,
  startTime,
  precomputedSha256,
  confirmClassDuplicate = false,
  onProgress
}) {
  const validation = validateAudioFile(file, APP_CONFIG);
  if (!validation.valid) throw new Error(validation.error);

  const cleanPhone = String(phone || '').trim();
  const cleanStart = String(startTime || '').trim();
  const mimeType = resolveAudioMimeType(file);
  const ext = validation.extension;

  if (getServiceMode() === 'demo') {
    const records = await demoGetAllRecords();
    const digits = cleanPhone.replace(/\D/g, '');
    const protoClean = String(protocol || id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const match = records.find((r) => {
      const rProto = buildProtocolCode(r.id).replace('#', '');
      return r.id === id || (protoClean.length >= 6 && rProto === protoClean.slice(0, 8));
    });
    if (!match) throw new Error('Protocolo não encontrado.');
    const rDigits = String(match.phone || '').replace(/\D/g, '');
    if (rDigits !== digits && `55${rDigits}` !== digits && rDigits !== `55${digits}`) {
      throw new Error('O telefone informado não confere com o cadastrado neste protocolo.');
    }
    const demoSettings = readDemoSettings();
    if (!isLocationOpenAt(demoSettings, match.location)) {
      throw new Error(`O prazo para alterações em ${match.location} já foi encerrado.`);
    }

    const sha256 = precomputedSha256 || (await computeFileSha256(file));
    if (!confirmClassDuplicate) {
      const classDup = findDemoClassmateDuplicate(
        records,
        match.location,
        match.student_name,
        sha256,
        file.name,
        match.id
      );
      if (classDup) {
        const dupErr = new Error(
          `Outro formando de ${match.location} (${classDup.matchedStudent}) já enviou esta mesma música (${classDup.matchedSong}).`
        );
        dupErr.code = 'CLASS_DUPLICATE';
        dupErr.matchedStudent = classDup.matchedStudent;
        dupErr.matchedSong = classDup.matchedSong;
        throw dupErr;
      }
    }

    const otherNames = records
      .filter((r) => r.id !== match.id && r.location.toLowerCase() === match.location.toLowerCase())
      .map((r) => r.download_filename);
    const updatedName = buildUniqueDownloadFilename(
      stripFileExtension(match.download_filename || match.student_name),
      ext,
      otherNames
    );

    invalidateCachedAudioBlob(match.file_id || match.id);
    await deleteOfflineAudioBlob(match.file_id || match.id);

    match.original_filename = file.name;
    match.download_filename = updatedName;
    match.file_size = file.size;
    match.mime_type = mimeType;
    match.duration_formatted = durationFormatted || '—';
    match.start_time = cleanStart;
    match.sha256 = sha256;
    match.reviewed = false;
    match.created_at = new Date().toISOString();
    match.blob = file;

    await demoPutRecord(match);
    onProgress?.(100, 'Música substituída com sucesso!', 'done');
    const { blob, ...sub } = match;
    return sub;
  }

  onProgress?.(10, 'Validando protocolo e iniciando substituição...', 'preparing');
  const sha256 = precomputedSha256 || (await computeFileSha256(file));

  try {
    const initData = await callAppsScript({
      action: 'init_student_replace',
      id: id || '',
      protocol: protocol || '',
      phone: cleanPhone,
      originalFilename: file.name,
      mimeType,
      fileSize: file.size,
      expectedSize: file.size,
      expectedSha256: sha256,
      durationSeconds: Number(durationSeconds) || 0,
      durationFormatted: durationFormatted || '',
      startTime: cleanStart,
      confirmClassDuplicate: Boolean(confirmClassDuplicate),
      origin: window.location.origin
    });

    const driveFileJson = await uploadBinaryToDriveResumableUrl(
      initData.uploadUrl,
      file,
      mimeType,
      onProgress
    );

    onProgress?.(93, 'Atualizando cadastro na planilha...', 'processing');
    const finalData = await callAppsScript({
      action: 'finalize_student_replace',
      replaceTicket: initData.replaceTicket,
      fileId: driveFileJson.id
    });

    triggerPostUploadTasksInBackground(finalData.postTaskTicket);
    onProgress?.(100, 'Substituída com sucesso!', 'done');
    return finalData.submission;
  } catch (directErr) {
    const parsedDup = parseClassDuplicateError(directErr);
    if (parsedDup) throw parsedDup;
    const msg = String(directErr?.message || '');
    if (isBusinessRuleErrorMessage(msg)) throw directErr;

    onProgress?.(24, 'Enviando substituição segura...', 'uploading');
    const fileBase64 = await fileToBase64(file);
    try {
      const fb = await callAppsScriptUpload(
        {
          action: 'student_replace_upload',
          id: id || '',
          protocol: protocol || '',
          phone: cleanPhone,
          originalFilename: file.name,
          mimeType,
          fileSize: file.size,
          expectedSize: file.size,
          expectedSha256: sha256,
          durationFormatted: durationFormatted || '',
          startTime: cleanStart,
          confirmClassDuplicate: Boolean(confirmClassDuplicate),
          fileBase64
        },
        file.size,
        onProgress
      );
      triggerPostUploadTasksInBackground(fb.postTaskTicket);
      onProgress?.(100, 'Substituída com sucesso!', 'done');
      return fb.submission;
    } catch (fbErr) {
      const fbDup = parseClassDuplicateError(fbErr);
      if (fbDup) throw fbDup;
      throw fbErr;
    }
  }
}

/* ============================
 * AUTENTICAÇÃO DO ADMIN
 * ============================ */
export async function restoreAdminSessionAndList() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  if (!token) return null;

  if (getServiceMode() === 'demo') {
    const data = await listSubmissions();
    return { token, ...data };
  }

  try {
    const data = await callAppsScript({ action: 'list', token });
    const settings = normalizeSettingsPayload(
      data.settings || {
        submissionsOpen: data.submissionsOpen,
        effectiveOpen: data.effectiveOpen,
        closedMessage: data.closedMessage
      }
    );
    saveCachedPublicSettings(settings);
    const result = {
      token,
      submissions: data.submissions || [],
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || '',
      settings
    };
    saveOfflineSubmissionsSnapshot(result);
    return result;
  } catch (err) {
    // Se estiver sem internet no salão de eventos mas houver snapshot offline salvo, restaura a sessão offline!
    const isAuthError = String(err?.message || '').includes('Sessão');
    if (!isAuthError) {
      const snap = readOfflineSubmissionsSnapshot();
      if (snap) {
        return {
          token,
          submissions: snap.submissions,
          driveFolderUrl: snap.driveFolderUrl || '',
          sheetUrl: snap.sheetUrl || '',
          settings: normalizeSettingsPayload(snap.settings || {}),
          offlineFallback: true
        };
      }
    }
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    return null;
  }
}

export async function signInAdmin(password) {
  if (getServiceMode() === 'demo') {
    if (password !== APP_CONFIG.demoAdminPassword) {
      throw new Error(`Senha incorreta. No modo demonstração, use "${APP_CONFIG.demoAdminPassword}".`);
    }
    const token = 'demo-session';
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    const data = await listSubmissions();
    return { token, ...data };
  }

  const data = await callAppsScript({ action: 'login', password, includeList: true });
  sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);

  if (Array.isArray(data.submissions)) {
    const settings = normalizeSettingsPayload(
      data.settings || {
        submissionsOpen: data.submissionsOpen,
        effectiveOpen: data.effectiveOpen,
        closedMessage: data.closedMessage
      }
    );
    saveCachedPublicSettings(settings);
    const result = {
      token: data.token,
      submissions: data.submissions,
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || '',
      settings
    };
    saveOfflineSubmissionsSnapshot(result);
    return result;
  }

  const listData = await listSubmissions();
  return {
    token: data.token,
    ...listData
  };
}

export async function signOutAdmin() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
  clearAudioBlobCache();

  if (getServiceMode() === 'google' && token) {
    try {
      await callAppsScript({ action: 'logout', token });
    } catch {
      // ignora falha de rede ao sair
    }
  }
}

/* ============================
 * OPERAÇÕES DO PAINEL ADMIN
 * ============================ */
export async function listSubmissions() {
  if (getServiceMode() === 'demo') {
    const records = await demoGetAllRecords();
    const settings = readDemoSettings();
    return {
      submissions: records.map(({ blob, ...meta }) => meta),
      driveFolderUrl: '',
      sheetUrl: '',
      settings
    };
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  try {
    const data = await callAppsScript({ action: 'list', token });
    const settings = normalizeSettingsPayload(
      data.settings || {
        submissionsOpen: data.submissionsOpen,
        effectiveOpen: data.effectiveOpen,
        closedMessage: data.closedMessage
      }
    );
    saveCachedPublicSettings(settings);
    const result = {
      submissions: data.submissions || [],
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || '',
      settings
    };
    saveOfflineSubmissionsSnapshot(result);
    return result;
  } catch (err) {
    const isAuthError = String(err?.message || '').includes('Sessão');
    if (!isAuthError) {
      const snap = readOfflineSubmissionsSnapshot();
      if (snap) {
        return {
          submissions: snap.submissions,
          driveFolderUrl: snap.driveFolderUrl || '',
          sheetUrl: snap.sheetUrl || '',
          settings: normalizeSettingsPayload(snap.settings || {}),
          offlineFallback: true
        };
      }
    }
    throw err;
  }
}

export async function downloadSubmissionBlob(submission) {
  const cacheKey = submission.file_id || submission.id;
  const cached = getCachedAudioBlob(cacheKey);
  if (cached) {
    return cached;
  }

  // Verifica cache permanente em IndexedDB (funciona 100% sem internet no salão!)
  const offlineBlob = await getOfflineAudioBlob(cacheKey);
  if (offlineBlob) {
    putCachedAudioBlob(cacheKey, offlineBlob);
    return offlineBlob;
  }

  if (getServiceMode() === 'demo') {
    const record = await demoGetRecordById(submission.id);
    if (!record || !record.blob) {
      throw new Error('Áudio não encontrado no armazenamento local.');
    }
    putCachedAudioBlob(cacheKey, record.blob);
    await saveOfflineAudioBlob(cacheKey, record.blob, {
      studentName: submission.student_name,
      location: submission.location
    });
    return record.blob;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'download',
    token,
    fileId: submission.file_id
  });
  const blob = base64ToBlob(data.base64, data.mimeType || submission.mime_type || 'audio/mpeg');

  if (submission.file_size && blob.size !== Number(submission.file_size)) {
    throw new Error(
      `O download de "${submission.download_filename}" veio incompleto. Tente baixar novamente.`
    );
  }
  putCachedAudioBlob(cacheKey, blob);
  await saveOfflineAudioBlob(cacheKey, blob, {
    studentName: submission.student_name,
    location: submission.location
  });
  return blob;
}

export { clearAllOfflineAudioBlobs, listOfflineCachedKeys };

export async function updateSubmissionFile(submission, { newBaseName, newLocation }) {
  const ext =
    getFileExtension(submission.download_filename) ||
    getFileExtension(submission.original_filename) ||
    '.mp3';
  const targetLocation = sanitizeFolderName(newLocation || submission.location);

  if (getServiceMode() === 'demo') {
    const all = await demoGetAllRecords();
    const otherSameLocationNames = all
      .filter(
        (item) =>
          item.id !== submission.id &&
          item.location.toLowerCase() === targetLocation.toLowerCase()
      )
      .map((item) => item.download_filename);

    const updatedFilename = buildUniqueDownloadFilename(newBaseName, ext, otherSameLocationNames);
    const current = await demoGetRecordById(submission.id);
    if (!current) throw new Error('Registro não encontrado.');

    current.location = targetLocation;
    current.download_filename = updatedFilename;
    await demoPutRecord(current);
    const { blob, ...meta } = current;
    return meta;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'update',
    token,
    id: submission.id,
    newBaseName: newBaseName.trim(),
    newLocation: targetLocation
  });
  return data.submission;
}

export async function toggleSubmissionReviewed(submission, reviewed) {
  if (getServiceMode() === 'demo') {
    const current = await demoGetRecordById(submission.id);
    if (!current) throw new Error('Registro não encontrado.');
    current.reviewed = Boolean(reviewed);
    await demoPutRecord(current);
    const { blob, ...meta } = current;
    return meta;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'toggle_reviewed',
    token,
    id: submission.id,
    reviewed: Boolean(reviewed)
  });
  return data.submission;
}

export async function deleteSubmission(submission) {
  const key = submission.file_id || submission.id;
  invalidateCachedAudioBlob(key);
  await deleteOfflineAudioBlob(key);

  if (getServiceMode() === 'demo') {
    await demoDeleteRecord(submission.id);
    return;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  await callAppsScript({
    action: 'delete',
    token,
    id: submission.id
  });
}

export async function saveTrimmedAudioToDrive(submission, wavBlob, durationFormatted, onProgress) {
  const oldKey = submission.file_id || submission.id;
  const baseName = stripFileExtension(submission.download_filename || submission.student_name);
  const targetFilename = `${baseName}.wav`;

  if (getServiceMode() === 'demo') {
    const current = await demoGetRecordById(submission.id);
    if (!current) throw new Error('Registro não encontrado.');
    const sha256 = await computeFileSha256(wavBlob);
    invalidateCachedAudioBlob(oldKey);
    await deleteOfflineAudioBlob(oldKey);

    current.download_filename = targetFilename;
    current.file_size = wavBlob.size;
    current.mime_type = 'audio/wav';
    current.duration_formatted = durationFormatted || current.duration_formatted;
    current.start_time = '';
    current.reviewed = true;
    current.sha256 = sha256;
    current.blob = wavBlob;
    await demoPutRecord(current);

    putCachedAudioBlob(current.file_id || current.id, wavBlob);
    await saveOfflineAudioBlob(current.file_id || current.id, wavBlob, {
      studentName: current.student_name,
      location: current.location
    });
    onProgress?.(100, 'Versão cortada salva!', 'done');
    const { blob, ...meta } = current;
    return meta;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  onProgress?.(10, 'Preparando envio da versão cortada ao Google Drive...', 'preparing');
  const sha256 = await computeFileSha256(wavBlob);

  let updatedSubmission;
  try {
    const initData = await callAppsScript({
      action: 'init_admin_replace_audio',
      token,
      id: submission.id,
      filename: targetFilename,
      mimeType: 'audio/wav',
      fileSize: wavBlob.size,
      expectedSize: wavBlob.size,
      expectedSha256: sha256,
      durationFormatted: durationFormatted || '',
      origin: window.location.origin
    });

    const driveJson = await uploadBinaryToDriveResumableUrl(
      initData.uploadUrl,
      wavBlob,
      'audio/wav',
      onProgress
    );

    onProgress?.(94, 'Atualizando planilha e conferência...', 'processing');
    const finalData = await callAppsScript({
      action: 'finalize_admin_replace_audio',
      token,
      adminTicket: initData.adminTicket,
      fileId: driveJson.id
    });
    updatedSubmission = finalData.submission;
  } catch (directErr) {
    if (String(directErr?.message || '').includes('Sessão')) throw directErr;
    if (wavBlob.size > 32 * 1024 * 1024) {
      throw new Error(
        `Falha no upload direto (${directErr?.message || 'erro'}). Atualize o Code.gs no Google Apps Script para salvar arquivos WAV grandes.`
      );
    }
    onProgress?.(25, 'Salvando versão cortada no Drive (modo compatível)...', 'uploading');
    const fileBase64 = await fileToBase64(wavBlob);
    const fb = await callAppsScriptUpload(
      {
        action: 'admin_replace_audio',
        token,
        id: submission.id,
        filename: targetFilename,
        mimeType: 'audio/wav',
        durationFormatted: durationFormatted || '',
        fileBase64
      },
      wavBlob.size,
      onProgress
    );
    updatedSubmission = fb.submission;
  }

  invalidateCachedAudioBlob(oldKey);
  await deleteOfflineAudioBlob(oldKey);
  const newKey = updatedSubmission.file_id || updatedSubmission.id;
  putCachedAudioBlob(newKey, wavBlob);
  await saveOfflineAudioBlob(newKey, wavBlob, {
    studentName: updatedSubmission.student_name,
    location: updatedSubmission.location
  });
  onProgress?.(100, 'Versão cortada salva no Google Drive!', 'done');
  return updatedSubmission;
}
