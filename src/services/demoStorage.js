/**
 * Armazenamento local (IndexedDB + localStorage) para o Modo Demonstração.
 */
import { normalizeSongTitleForComparison } from '../utils/audioUtils.js';

const DEMO_DB_NAME = 'formatura_drive_demo_v2';
const DEMO_STORE_NAME = 'submissions';
const DEMO_SETTINGS_KEY = 'formatura_demo_settings_v2';

export function readDemoSettingsRaw() {
  try {
    const raw = localStorage.getItem(DEMO_SETTINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeDemoSettingsRaw(mergedSettings) {
  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(mergedSettings));
  return mergedSettings;
}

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

export async function demoGetAllRecords() {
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

export async function demoPutRecord(record) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readwrite');
    tx.objectStore(DEMO_STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function demoClearAllRecords() {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readwrite');
    tx.objectStore(DEMO_STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function demoGetRecordById(id) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readonly');
    const req = tx.objectStore(DEMO_STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function demoDeleteRecord(id) {
  const db = await openDemoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE_NAME, 'readwrite');
    tx.objectStore(DEMO_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function findDemoClassmateDuplicate(
  records,
  cleanLocation,
  trimmedName,
  sha256,
  originalName,
  ignoreId = ''
) {
  const targetNorm = normalizeSongTitleForComparison(originalName);
  for (const r of records) {
    if (ignoreId && r.id === ignoreId) continue;
    if (r.location.toLowerCase() !== cleanLocation.toLowerCase()) continue;
    if (r.student_name.trim().toLowerCase() === trimmedName.toLowerCase()) continue;

    if (sha256 && r.sha256 && r.sha256 === sha256) {
      return {
        matchedStudent: r.student_name,
        matchedSong: r.original_filename || r.download_filename
      };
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
