/**
 * Camada de serviço unificada:
 * - Modo Google Drive + Planilhas (via Google Apps Script) com verificação SHA-256 + backup automático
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
const DEFAULT_CLOSED_MESSAGE =
  'O prazo para envio das músicas foi encerrado pela comissão de formatura.';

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

export async function getFormStatus() {
  if (getServiceMode() === 'demo') {
    return readDemoStatus();
  }

  const data = await callAppsScript({ action: 'status' });
  return {
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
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
  return {
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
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
 * Envio via fetch() com Content-Type text/plain (sem preflight CORS OPTIONS,
 * que o Google Apps Script não aceita — registrar listeners em xhr.upload força OPTIONS).
 * Mantém a barra de progresso animada e informativa durante todas as etapas.
 */
async function callAppsScriptUpload(payload, originalFileSize, onProgress) {
  let currentPercent = 28;
  const estimatedSeconds = Math.max(4, Math.min(25, Math.ceil(originalFileSize / (600 * 1024)) + 3));
  const startedAt = Date.now();

  const timer = setInterval(() => {
    const elapsedSec = (Date.now() - startedAt) / 1000;
    const ratio = Math.min(1, elapsedSec / estimatedSeconds);
    // Avança suavemente de 28% até 92% enquanto aguarda a confirmação do Google Drive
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
  onProgress
}) {
  const validation = validateAudioFile(file, APP_CONFIG);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const trimmedName = studentName.trim();
  const trimmedPhone = phone.trim();
  const cleanLocation = sanitizeFolderName(location);
  const ext = validation.extension;
  const mimeType = resolveAudioMimeType(file);

  if (!cleanLocation) {
    throw new Error('Selecione o local (pasta) da formatura.');
  }

  onProgress?.(15, 'Calculando assinatura de integridade (SHA-256)...');
  const sha256 = await computeFileSha256(file);

  if (getServiceMode() === 'demo') {
    const demoStatus = readDemoStatus();
    if (!demoStatus.submissionsOpen) {
      throw new Error(`Prazo de envio encerrado. ${demoStatus.closedMessage}`);
    }

    onProgress?.(40, 'Verificando pasta local...');
    const existing = await demoGetAllRecords();
    const sameFolderNames = existing
      .filter((r) => r.location.toLowerCase() === cleanLocation.toLowerCase())
      .map((r) => r.download_filename);

    const downloadFilename = buildUniqueDownloadFilename(trimmedName, ext, sameFolderNames);
    const id = crypto.randomUUID ? crypto.randomUUID() : `demo-${Date.now()}-${Math.random()}`;
    onProgress?.(75, `Salvando em ${cleanLocation}/${downloadFilename}...`);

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
      sha256,
      backup_url: '',
      file_id: id,
      drive_url: '',
      created_at: new Date().toISOString(),
      blob: file
    };

    await demoPutRecord(record);
    onProgress?.(100, 'Concluído com integridade verificada!');
    const { blob, ...submission } = record;
    return submission;
  }

  // MODO GOOGLE DRIVE + PLANILHA + BACKUP AUTOMÁTICO
  onProgress?.(20, 'Preparando arquivo para envio...', 'preparing');
  const fileBase64 = await fileToBase64(file);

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
      fileBase64
    },
    file.size,
    onProgress
  );

  onProgress?.(100, 'Salvo e verificado com sucesso!', 'done');
  return result.submission;
}

/* ============================
 * AUTENTICAÇÃO DO ADMIN
 * ============================ */
export async function checkAdminSession() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  if (!token) return null;

  if (getServiceMode() === 'demo') {
    return { token, driveFolderUrl: '', sheetUrl: '' };
  }

  try {
    const data = await callAppsScript({ action: 'verify', token });
    return {
      token,
      driveFolderUrl: data.driveFolderUrl || '',
      sheetUrl: data.sheetUrl || ''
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
    return { token, driveFolderUrl: '', sheetUrl: '' };
  }

  const data = await callAppsScript({ action: 'login', password });
  sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
  return {
    token: data.token,
    driveFolderUrl: data.driveFolderUrl || '',
    sheetUrl: data.sheetUrl || ''
  };
}

export async function signOutAdmin() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
  sessionStorage.removeItem(SESSION_TOKEN_KEY);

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
  return {
    submissions: data.submissions || [],
    driveFolderUrl: data.driveFolderUrl || '',
    sheetUrl: data.sheetUrl || '',
    submissionsOpen: data.submissionsOpen !== false,
    closedMessage: data.closedMessage || DEFAULT_CLOSED_MESSAGE
  };
}

export async function downloadSubmissionBlob(submission) {
  if (getServiceMode() === 'demo') {
    const record = await demoGetRecordById(submission.id);
    if (!record || !record.blob) {
      throw new Error('Áudio não encontrado no armazenamento local.');
    }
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

export async function deleteSubmission(submission) {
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
