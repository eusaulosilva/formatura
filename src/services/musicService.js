/**
 * Camada de serviço unificada:
 * - Modo Google Drive + Planilhas (via Google Apps Script) com verificação SHA-256 + backup automático
 * - Cache em memória de áudios baixados (Ouvir -> Baixar -> ZIP sem baixar o mesmo arquivo 2x)
 * - Cache rápido de status do formulário para abertura instantânea
 * - Modo Demonstração Local (IndexedDB no navegador) para testes imediatos
 */
import { APP_CONFIG, isAppsScriptConfigured } from '../config.js';
import {
  base64ToBlob,
  buildUniqueDownloadFilename,
  computeFileSha256,
  fileToBase64,
  formatBytes,
  getFileExtension,
  resolveAudioMimeType,
  sanitizeFolderName,
  validateAudioFile
} from '../utils/audioUtils.js';

const DEMO_DB_NAME = 'formatura_drive_demo_v2';
const DEMO_STORE_NAME = 'submissions';
const SESSION_TOKEN_KEY = 'formatura_admin_session_token';
const DEMO_STATUS_KEY = 'formatura_demo_submissions_status';
const FORM_STATUS_CACHE_KEY = 'formatura_form_status_cache_v1';
const DEFAULT_CLOSED_MESSAGE =
  'O prazo para envio das músicas foi encerrado pela comissão de formatura.';

// Cache LRU em memória para áudios baixados no Painel Admin (evita re-download ao Ouvir + Baixar + ZIP)
const MAX_CACHED_BLOBS = 25;
const MAX_CACHED_BYTES = 140 * 1024 * 1024;
const audioBlobCache = new Map();
let audioBlobCacheBytes = 0;

function getCachedAudioBlob(fileId) {
  if (!fileId || !audioBlobCache.has(fileId)) return null;
  const blob = audioBlobCache.get(fileId);
  // Move para o final (LRU)
  audioBlobCache.delete(fileId);
  audioBlobCache.set(fileId, blob);
  return blob;
}

function putCachedAudioBlob(fileId, blob) {
  if (!fileId || !blob || blob.size > 25 * 1024 * 1024) return;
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

function readDemoStatus() {
  try {
    const raw = localStorage.getItem(DEMO_STATUS_KEY);
    if (!raw) {
      return { submissionsOpen: true, closedMessage: DEFAULT_CLOSED_MESSAGE };
    }
    const parsed = JSON.parse(raw);
    return {
      submissionsOpen: parsed.submissionsOpen !== false,
      closedMessage: parsed.closedMessage || DEFAULT_CLOSED_MESSAGE
    };
  } catch {
    return { submissionsOpen: true, closedMessage: DEFAULT_CLOSED_MESSAGE };
  }
}

export function getServiceMode() {
  return isAppsScriptConfigured() ? 'google' : 'demo';
}

/**
 * Lê instantaneamente o último status conhecido (cache local) para evitar tela de loading bloqueante.
 */
export function getCachedFormStatus() {
  if (getServiceMode() === 'demo') {
    return readDemoStatus();
  }
  try {
    const raw = sessionStorage.getItem(FORM_STATUS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      submissionsOpen: parsed.submissionsOpen !== false,
      closedMessage: parsed.closedMessage || DEFAULT_CLOSED_MESSAGE
    };
  } catch {
    return null;
  }
}

function saveCachedFormStatus(status) {
  try {
    sessionStorage.setItem(FORM_STATUS_CACHE_KEY, JSON.stringify(status));
  } catch {
    // ignora storage bloqueado
  }
}

export async function getFormStatus() {
  if (getServiceMode() === 'demo') {
    return readDemoStatus();
  }

  const data = await callAppsScript({ action: 'status' });
  const status = {
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
  saveCachedFormStatus(status);
  return status;
}

export async function setSubmissionsStatus({ submissionsOpen, closedMessage }) {
  const cleanMessage = String(closedMessage || '').trim() || DEFAULT_CLOSED_MESSAGE;

  if (getServiceMode() === 'demo') {
    const next = { submissionsOpen: Boolean(submissionsOpen), closedMessage: cleanMessage };
    localStorage.setItem(DEMO_STATUS_KEY, JSON.stringify(next));
    return next;
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({
    action: 'set_submissions_status',
    token,
    submissionsOpen: Boolean(submissionsOpen),
    closedMessage: cleanMessage
  });
  const next = {
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
  saveCachedFormStatus(next);
  return next;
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
 * Envio via fetch() com Content-Type text/plain (sem preflight CORS OPTIONS).
 * Mantém a barra de progresso animada e informativa durante todas as etapas.
 */
async function callAppsScriptUpload(payload, originalFileSize, onProgress) {
  let currentPercent = 28;
  const estimatedSeconds = Math.max(4, Math.min(25, Math.ceil(originalFileSize / (600 * 1024)) + 3));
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
 * ENVIO PÚBLICO DO FORMANDO
 * ============================ */
export async function submitStudentSong({
  studentName,
  phone,
  location,
  file,
  durationSeconds,
  durationFormatted,
  startTime,
  precomputedSha256,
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

  if (!cleanLocation) {
    throw new Error('Selecione o local (pasta) da formatura.');
  }

  if (getServiceMode() === 'demo') {
    const demoStatus = readDemoStatus();
    if (!demoStatus.submissionsOpen) {
      throw new Error(`Prazo de envio encerrado. ${demoStatus.closedMessage}`);
    }

    onProgress?.(20, 'Calculando assinatura de integridade (SHA-256)...', 'preparing');
    const sha256 = precomputedSha256 || (await computeFileSha256(file));

    onProgress?.(50, 'Verificando pasta local...', 'uploading');
    const existing = await demoGetAllRecords();

    // Bloqueio contra envio duplicado idêntico pelo mesmo aluno na mesma pasta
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

  // MODO GOOGLE DRIVE + PLANILHA + BACKUP AUTOMÁTICO
  // Executa hash SHA-256 (se ainda não pré-calculado) e codificação Base64 em paralelo!
  onProgress?.(18, 'Preparando e validando assinatura do arquivo...', 'preparing');
  const [sha256, fileBase64] = await Promise.all([
    precomputedSha256 ? Promise.resolve(precomputedSha256) : computeFileSha256(file),
    fileToBase64(file)
  ]);

  onProgress?.(
    28,
    `Enviando áudio (${formatBytes(file.size)}) para a pasta "${cleanLocation}"...`,
    'uploading'
  );
  const result = await callAppsScriptUpload(
    {
      action: 'upload',
      studentName: trimmedName,
      phone: trimmedPhone,
      location: cleanLocation,
      originalFilename: file.name,
      mimeType,
      fileSize: file.size,
      expectedSize: file.size,
      expectedSha256: sha256,
      durationSeconds: Number(durationSeconds) || 0,
      durationFormatted: durationFormatted || '',
      startTime: cleanStartTime,
      fileBase64
    },
    file.size,
    onProgress
  );

  onProgress?.(100, 'Salvo e verificado com sucesso!', 'done');
  return result.submission;
}

/* ============================
 * AUTENTICAÇÃO DO ADMIN (1 ÚNICA REQUISIÇÃO!)
 * ============================ */
export async function restoreAdminSessionAndList() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  if (!token) return null;

  if (getServiceMode() === 'demo') {
    const data = await listSubmissions();
    return { token, ...data };
  }

  try {
    // Valida sessão e já carrega a lista em 1 única viagem ao servidor (2x mais rápido!)
    const data = await callAppsScript({ action: 'list', token });
    const status = {
      submissionsOpen: data.submissionsOpen !== false,
      closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
    };
    saveCachedFormStatus(status);
    return {
      token,
      submissions: data.submissions || [],
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || '',
      ...status
    };
  } catch {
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

  // Compatível tanto com Code.gs otimizado (retorna submissions direto) quanto com versão anterior
  if (Array.isArray(data.submissions)) {
    const status = {
      submissionsOpen: data.submissionsOpen !== false,
      closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
    };
    saveCachedFormStatus(status);
    return {
      token: data.token,
      submissions: data.submissions,
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || '',
      ...status
    };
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
    const status = readDemoStatus();
    return {
      submissions: records.map(({ blob, ...meta }) => meta),
      driveFolderUrl: '',
      sheetUrl: '',
      submissionsOpen: status.submissionsOpen,
      closedMessage: status.closedMessage
    };
  }

  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  const data = await callAppsScript({ action: 'list', token });
  const status = {
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
  saveCachedFormStatus(status);
  return {
    submissions: data.submissions || [],
    driveFolderUrl: data.driveFolderUrl || '',
    sheetUrl: data.sheetUrl || '',
    ...status
  };
}

export async function downloadSubmissionBlob(submission) {
  const cacheKey = submission.file_id || submission.id;
  const cached = getCachedAudioBlob(cacheKey);
  if (cached) {
    return cached;
  }

  if (getServiceMode() === 'demo') {
    const record = await demoGetRecordById(submission.id);
    if (!record || !record.blob) {
      throw new Error('Áudio não encontrado no armazenamento local.');
    }
    putCachedAudioBlob(cacheKey, record.blob);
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
  return blob;
}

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
  invalidateCachedAudioBlob(submission.file_id || submission.id);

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
