/**
 * Cache Offline Permanente (IndexedDB + localStorage) para a Mesa do DJ.
 * Permite pré-carregar todas as músicas no Wi-Fi antes do evento e tocar 100% offline
 * no salão da colação de grau — mesmo se a página for atualizada (F5) sem internet!
 */

const OFFLINE_DB_NAME = 'formatura_dj_offline_cache_v1';
const OFFLINE_AUDIO_STORE = 'audio_blobs';
const OFFLINE_SNAPSHOT_KEY = 'formatura_dj_submissions_snapshot_v1';

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const req = indexedDB.open(OFFLINE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_AUDIO_STORE)) {
        db.createObjectStore(OFFLINE_AUDIO_STORE, { keyPath: 'cacheKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getOfflineAudioBlob(cacheKey) {
  if (!cacheKey) return null;
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_AUDIO_STORE, 'readonly');
      const req = tx.objectStore(OFFLINE_AUDIO_STORE).get(String(cacheKey));
      req.onsuccess = () => {
        const entry = req.result;
        resolve(entry?.blob instanceof Blob ? entry.blob : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveOfflineAudioBlob(cacheKey, blob, meta = {}) {
  if (!cacheKey || !(blob instanceof Blob)) return false;
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_AUDIO_STORE, 'readwrite');
      tx.objectStore(OFFLINE_AUDIO_STORE).put({
        cacheKey: String(cacheKey),
        blob,
        size: blob.size,
        savedAt: new Date().toISOString(),
        studentName: meta.studentName || '',
        location: meta.location || ''
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function deleteOfflineAudioBlob(cacheKey) {
  if (!cacheKey) return;
  try {
    const db = await openOfflineDb();
    await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_AUDIO_STORE, 'readwrite');
      tx.objectStore(OFFLINE_AUDIO_STORE).delete(String(cacheKey));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignora
  }
}

export async function listOfflineCachedKeys() {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_AUDIO_STORE, 'readonly');
      const store = tx.objectStore(OFFLINE_AUDIO_STORE);
      if (typeof store.getAllKeys === 'function') {
        const req = store.getAllKeys();
        req.onsuccess = () => resolve(new Set((req.result || []).map(String)));
        req.onerror = () => resolve(new Set());
      } else {
        const keys = new Set();
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            keys.add(String(cursor.key));
            cursor.continue();
          } else {
            resolve(keys);
          }
        };
        cursorReq.onerror = () => resolve(new Set());
      }
    });
  } catch {
    return new Set();
  }
}

export async function clearAllOfflineAudioBlobs() {
  try {
    const db = await openOfflineDb();
    await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_AUDIO_STORE, 'readwrite');
      tx.objectStore(OFFLINE_AUDIO_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignora
  }
}

export function saveOfflineSubmissionsSnapshot(payload) {
  try {
    if (!payload || !Array.isArray(payload.submissions)) return;
    localStorage.setItem(
      OFFLINE_SNAPSHOT_KEY,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        submissions: payload.submissions,
        driveFolderUrl: payload.driveFolderUrl || '',
        sheetUrl: payload.sheetUrl || '',
        settings: payload.settings || null
      })
    );
  } catch {
    // ignora cota cheia
  }
}

export function readOfflineSubmissionsSnapshot() {
  try {
    const raw = localStorage.getItem(OFFLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.submissions)) return null;
    return parsed;
  } catch {
    return null;
  }
}
