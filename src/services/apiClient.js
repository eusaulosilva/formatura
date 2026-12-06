/**
 * Cliente HTTP para Google Apps Script e Google Drive Resumable Upload:
 * - Retentativas automáticas em falhas transitórias de rede
 * - Upload binário direto (sem Base64) com progresso real
 * - Pré-upload antecipado seguro em _TEMP_PREUPLOAD (AbortController + sendBeacon)
 */
import { APP_CONFIG } from '../config.js';
import {
  formatBytes,
  getFileExtension,
  resolveAudioMimeType,
  sanitizeFolderName
} from '../utils/audioUtils.js';
import { detectSlowNetwork } from '../utils/mp3Compressor.js';

let serverSupportsResumable = true;

export function getServerSupportsResumable() {
  return serverSupportsResumable;
}

export function markServerResumableUnsupported() {
  serverSupportsResumable = false;
}

export function parseClassDuplicateError(err) {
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

export function isBusinessRuleErrorMessage(msg) {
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

export async function callAppsScript(payload, { signal } = {}) {
  const response = await fetch(APP_CONFIG.appsScriptUrl, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const httpErr = new Error(
      `Erro de comunicação com o Google Apps Script (HTTP ${response.status}).`
    );
    httpErr.httpStatus = response.status;
    throw httpErr;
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

function isTransientNetworkError(err) {
  if (!err || err.name === 'AbortError' || err.code === 'CLASS_DUPLICATE') return false;
  const msg = String(err.message || '');
  if (isBusinessRuleErrorMessage(msg) || msg.includes('Ação desconhecida:')) return false;
  if (
    err.httpStatus &&
    err.httpStatus >= 400 &&
    err.httpStatus < 500 &&
    err.httpStatus !== 408 &&
    err.httpStatus !== 429
  ) {
    return false;
  }
  return (
    err instanceof TypeError ||
    Boolean(err.httpStatus >= 500 || err.httpStatus === 408 || err.httpStatus === 429) ||
    /rede|network|failed to fetch|load failed|tempo esgotado|timeout|comunicação|conexão/i.test(
      msg
    )
  );
}

export async function withNetworkRetry(taskFn, { maxRetries = 2, onRetry } = {}) {
  let attempt = 0;
  const delays = [1200, 2600];
  while (true) {
    try {
      return await taskFn(attempt);
    } catch (err) {
      if (attempt >= maxRetries || !isTransientNetworkError(err)) {
        throw err;
      }
      const delayMs = delays[attempt] || 2600;
      attempt += 1;
      onRetry?.(attempt, maxRetries);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export function uploadBinaryToDriveResumableUrl(
  uploadUrl,
  file,
  mimeType,
  onProgress,
  options = {}
) {
  const { signal } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelado.', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.timeout = 240000;

    const onAbortSignal = () => {
      try {
        xhr.abort();
      } catch {
        // ignora
      }
    };
    if (signal) {
      signal.addEventListener('abort', onAbortSignal, { once: true });
    }
    const cleanupSignal = () => {
      if (signal) signal.removeEventListener('abort', onAbortSignal);
    };

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      const ratio = Math.min(1, event.loaded / event.total);
      const pct = 15 + ratio * 75;
      onProgress?.(
        pct,
        `Enviando áudio: ${formatBytes(event.loaded)} de ${formatBytes(event.total)}`,
        'uploading',
        ratio
      );
    };

    xhr.onload = () => {
      cleanupSignal();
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
      const statusErr = new Error(`Falha no upload direto ao Drive (HTTP ${xhr.status}).`);
      statusErr.httpStatus = xhr.status;
      reject(statusErr);
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error('Erro de rede no upload direto ao Drive.'));
    };
    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Pré-upload cancelado.', 'AbortError'));
    };
    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error('Tempo esgotado no upload direto ao Drive.'));
    };
    xhr.send(file);
  });
}

export function cancelServerPreuploadBeacon(preTicket, fileId) {
  if (!preTicket && !fileId) return;
  const bodyStr = JSON.stringify({
    action: 'cancel_preupload',
    preTicket: preTicket || '',
    fileId: fileId || ''
  });

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([bodyStr], { type: 'text/plain' });
      const queued = navigator.sendBeacon(APP_CONFIG.appsScriptUrl, blob);
      if (queued) return;
    }
  } catch {
    // cai para fetch abaixo
  }

  fetch(APP_CONFIG.appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: bodyStr
  }).catch(() => {});
}

export function createPreuploadSession({ file, location, onByteRatio }) {
  const cleanLocation = sanitizeFolderName(location);
  if (!serverSupportsResumable || !file || !cleanLocation) {
    return null;
  }

  const abortController = new AbortController();
  const { signal } = abortController;
  let finishedTicket = null;
  let finishedFileId = null;
  let consumedBySubmit = false;
  let currentRatio = 0;
  let progressListener = null;

  const mimeType = resolveAudioMimeType(file);
  const ext = getFileExtension(file.name) || '.mp3';

  const onPageHide = () => {
    if (consumedBySubmit) return;
    if (!signal.aborted) {
      abortController.abort();
    }
    if (finishedTicket || finishedFileId) {
      cancelServerPreuploadBeacon(finishedTicket, finishedFileId);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
  }

  const detachPageHide = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
    }
  };

  const promise = (async () => {
    const initData = await callAppsScript(
      {
        action: 'init_preupload',
        location: cleanLocation,
        mimeType,
        expectedSize: file.size,
        ext,
        origin: window.location.origin
      },
      { signal }
    );

    finishedTicket = initData.preTicket;
    if (signal.aborted) {
      cancelServerPreuploadBeacon(finishedTicket, '');
      throw new DOMException('Cancelado', 'AbortError');
    }

    const driveJson = await uploadBinaryToDriveResumableUrl(
      initData.uploadUrl,
      file,
      mimeType,
      (pct, label, stage, ratio) => {
        currentRatio = ratio ?? currentRatio;
        onByteRatio?.(currentRatio);
        progressListener?.(pct, label, stage);
      },
      { signal }
    );

    finishedFileId = driveJson.id;
    currentRatio = 1;
    onByteRatio?.(1);

    if (signal.aborted && !consumedBySubmit) {
      cancelServerPreuploadBeacon(finishedTicket, finishedFileId);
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

  promise.catch(() => {});

  return {
    file,
    location: cleanLocation,
    promise,
    getRatio: () => currentRatio,
    attachProgress: (fn) => {
      progressListener = fn;
    },
    markConsumed: () => {
      consumedBySubmit = true;
      detachPageHide();
    },
    abort: () => {
      detachPageHide();
      if (consumedBySubmit) return;
      if (!signal.aborted) {
        abortController.abort();
      }
      if (finishedTicket || finishedFileId) {
        cancelServerPreuploadBeacon(finishedTicket, finishedFileId);
      }
    }
  };
}

export function triggerPostUploadTasksInBackground(postTaskTicket) {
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

export async function callAppsScriptUpload(payload, originalFileSize, onProgress) {
  let currentPercent = 28;
  const slowNet = detectSlowNetwork();
  const bytesPerSecEstimate = slowNet ? 65 * 1024 : 550 * 1024;
  const payloadBytes = Math.round(originalFileSize * 1.34);
  const estimatedSeconds = Math.max(
    4,
    Math.min(140, Math.ceil(payloadBytes / bytesPerSecEstimate) + 3)
  );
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
