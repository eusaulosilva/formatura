/**
 * Utilitário centralizado para recuperação segura de chunks antigos após deploys
 * sem causar loops infinitos e sem apagar cache quando o usuário está offline.
 */

export const CHUNK_RELOAD_KEY = 'formatura_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 15000;

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('expected a javascript module script') ||
    msg.includes('strict mime type checking') ||
    msg.includes('disallowed mime type')
  );
}

export function isNavigatorOffline(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return Boolean(nav && nav.onLine === false);
}

export async function hardReloadWithoutStaleCache({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
} = {}) {
  if (!win) return;
  // Nunca apaga cache local se o aparelho estiver offline
  if (!isNavigatorOffline(nav)) {
    try {
      if ('caches' in win && win.caches) {
        const keys = await win.caches.keys();
        await Promise.all(keys.map((k) => win.caches.delete(k)));
      }
    } catch {
      // ignora
    }
  }
  win.location.reload();
}

export function tryAutoRecoverChunkError({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  now = Date.now(),
  onReload = null,
} = {}) {
  if (isNavigatorOffline(nav)) return false;

  try {
    if (!storage) return false;
    const last = Number(storage.getItem(CHUNK_RELOAD_KEY) || 0);
    // Evita loop infinito caso o servidor esteja instável (máx. 1 reload automático a cada 15s)
    if (last && now - last < CHUNK_RELOAD_COOLDOWN_MS) return false;
    storage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }

  if (typeof onReload === 'function') {
    onReload();
  } else {
    hardReloadWithoutStaleCache({ win, nav });
  }
  return true;
}
