/**
 * Configurações gerais da aplicação React.
 *
 * Para conectar ao Google Drive + Planilha:
 * 1. Copie `.env.example` para `.env`
 * 2. Preencha `VITE_APPS_SCRIPT_URL` com a URL do App da Web do Google Apps Script
 * 3. Ajuste `VITE_LOCATIONS` com os locais/pastas desejados (ex: Mansidão,Aroeiras)
 *
 * Enquanto `VITE_APPS_SCRIPT_URL` estiver vazio, o app roda automaticamente em
 * Modo Demonstração Local (salvando áudios no navegador com IndexedDB).
 */

function parseLocations(raw) {
  const list = String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ['Mansidão', 'Aroeiras'];
}

export const APP_CONFIG = {
  eventName: import.meta.env?.VITE_EVENT_NAME || 'Formatura 2026',
  eventSubtitle:
    import.meta.env?.VITE_EVENT_SUBTITLE ||
    'Envie a música que vai tocar na sua entrada na colação de grau',

  // Locais / pastas no Google Drive (adicione quantos quiser separados por vírgula no .env ou aqui)
  locations: parseLocations(import.meta.env?.VITE_LOCATIONS),

  // URL do Web App do Google Apps Script (/exec)
  appsScriptUrl: (import.meta.env?.VITE_APPS_SCRIPT_URL || '').trim(),

  // Regras de validação do áudio (até 35 MB; arquivos > 6 MB são otimizados automaticamente antes do envio)
  maxFileSizeMB: Math.max(35, Number(import.meta.env?.VITE_MAX_FILE_SIZE_MB) || 35),
  allowedExtensions: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.aiff', '.aif'],
  allowedMimeTypes: [
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/aac',
    'audio/aacp',
    'audio/ogg',
    'application/ogg',
    'audio/flac',
    'audio/x-flac',
    'audio/aiff',
    'audio/x-aiff'
  ],

  // Senha usada APENAS no Modo Demonstração Local
  demoAdminPassword: 'formatura2026'
};

export function isAppsScriptConfigured() {
  const url = APP_CONFIG.appsScriptUrl;
  return url.startsWith('https://script.google.com/') && !url.includes('COLE_');
}
