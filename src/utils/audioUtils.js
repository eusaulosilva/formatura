/**
 * Funções utilitárias puras: validação de áudio, verificação real de reprodução,
 * assinatura criptográfica SHA-256, máscara de telefone, renomeação única por pasta/local e CSV.
 */

const EXTENSION_TO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff'
};

export function formatPhoneBR(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function isValidPhoneBR(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 10 || digits.length === 11;
}

export function getFileExtension(filename) {
  const match = String(filename || '').trim().match(/(\.[A-Za-z0-9]+)$/);
  return match ? match[1].toLowerCase() : '';
}

export function stripFileExtension(filename) {
  return String(filename || '').replace(/\.[A-Za-z0-9]+$/, '');
}

export function sanitizeFilenameBase(studentName) {
  const cleaned = String(studentName || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 120);

  return cleaned || 'Formando';
}

export function sanitizeFolderName(location) {
  return String(location || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

/**
 * Gera nome único dentro da mesma pasta/local:
 * Ex.: "Maria Silva.mp3", "Maria Silva (2).mp3", "Maria Silva (3).mp3"
 */
export function buildUniqueDownloadFilename(studentName, extension, existingFilenames = []) {
  const base = sanitizeFilenameBase(studentName);
  const rawExt = String(extension || '.mp3').toLowerCase();
  const ext = rawExt.startsWith('.') ? rawExt : `.${rawExt}`;

  const existingBases = new Set(
    existingFilenames.map((name) => stripFileExtension(name).trim().toLowerCase())
  );

  let candidateBase = base;
  let counter = 1;

  while (existingBases.has(candidateBase.toLowerCase())) {
    counter += 1;
    candidateBase = `${base} (${counter})`;
  }

  return `${candidateBase}${ext}`;
}

export function resolveAudioMimeType(file) {
  const ext = getFileExtension(file?.name);
  const rawType = String(file?.type || '').toLowerCase().trim();

  if (ext && EXTENSION_TO_MIME[ext]) {
    if (!rawType || rawType === 'video/mp4' || rawType === 'application/octet-stream') {
      return EXTENSION_TO_MIME[ext];
    }
  }
  return rawType || EXTENSION_TO_MIME[ext] || 'audio/mpeg';
}

export function validateAudioFile(file, config) {
  if (!file) {
    return { valid: false, error: 'Selecione um arquivo de áudio.' };
  }

  if (file.size === 0) {
    return { valid: false, error: 'O arquivo selecionado está vazio.' };
  }

  const maxMB = config.maxFileSizeMB || 20;
  const maxBytes = maxMB * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `O arquivo excede o limite de ${maxMB} MB (tamanho atual: ${formatBytes(file.size)}). Dica: converta para MP3.`
    };
  }

  const ext = getFileExtension(file.name);
  const allowedExts = config.allowedExtensions || ['.mp3', '.wav', '.m4a', '.ogg'];
  if (!allowedExts.includes(ext)) {
    const label = allowedExts.map((e) => e.replace('.', '').toUpperCase()).join(', ');
    return {
      valid: false,
      error: `Formato não suportado (${ext || 'sem extensão'}). Envie arquivos ${label}.`
    };
  }

  const mime = String(file.type || '').toLowerCase().trim();
  const allowedMimes = config.allowedMimeTypes || [];
  const isM4aVideoMime = ext === '.m4a' && mime === 'video/mp4';
  const isGenericBinaryWithAllowedExt = mime === 'application/octet-stream' && allowedExts.includes(ext);

  if (
    mime &&
    !mime.startsWith('audio/') &&
    !allowedMimes.includes(mime) &&
    !isM4aVideoMime &&
    !isGenericBinaryWithAllowedExt
  ) {
    return {
      valid: false,
      error: 'O arquivo selecionado não parece ser um áudio válido.'
    };
  }

  return {
    valid: true,
    extension: ext,
    mimeType: resolveAudioMimeType(file)
  };
}

/**
 * Formata duração em segundos para MM:SS ou HH:MM:SS.
 */
export function formatDuration(seconds) {
  const total = Math.round(Number(seconds) || 0);
  if (total <= 0) return '—';
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

async function hasValidContainerMagicBytes(file, ext) {
  try {
    const slice = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(slice);
    if (bytes.length < 12) return false;
    const ascii = (start, end) =>
      String.fromCharCode(...Array.from(bytes.subarray(start, end)));

    if (ext === '.aiff' || ext === '.aif') {
      const form = ascii(0, 4);
      const kind = ascii(8, 12);
      return form === 'FORM' && (kind === 'AIFF' || kind === 'AIFC');
    }
    if (ext === '.flac') {
      return ascii(0, 4) === 'fLaC';
    }
    if (ext === '.ogg') {
      return ascii(0, 4) === 'OggS';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Verifica se o navegador consegue decodificar de fato o áudio e obter duração >= 1s.
 * Bloqueia arquivos corrompidos ou arquivos de outro tipo renomeados para .mp3.
 * Para formatos válidos sem suporte nativo em certos navegadores (ex.: .aiff no Chrome
 * ou .ogg no Safari/iOS), valida a assinatura binária real do cabeçalho para não travar o aluno.
 */
export function inspectAudioPlayability(file, timeoutMs = 12000) {
  const ext = getFileExtension(file?.name);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('error', onError);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };

    const onLoaded = () => {
      const duration = audio.duration;
      if (!Number.isFinite(duration) || duration < 1) {
        finish({
          valid: false,
          error: 'O arquivo de áudio está vazio ou corrompido (duração inválida). Escolha outro arquivo.'
        });
        return;
      }
      const rounded = Math.round(duration);
      finish({
        valid: true,
        durationSeconds: rounded,
        durationFormatted: formatDuration(rounded),
        canPreviewNatively: true
      });
    };

    const onError = async () => {
      if (['.aiff', '.aif', '.flac', '.ogg'].includes(ext)) {
        const validHeader = await hasValidContainerMagicBytes(file, ext);
        if (validHeader) {
          finish({
            valid: true,
            durationSeconds: 0,
            durationFormatted: '—',
            canPreviewNatively: false
          });
          return;
        }
      }
      finish({
        valid: false,
        error:
          'Este arquivo está corrompido ou não é um áudio reproduzível. Verifique se ele toca normalmente e tente enviar um MP3 válido.'
      });
    };

    const timer = setTimeout(() => {
      finish({
        valid: false,
        error:
          'Não foi possível validar a reprodução deste arquivo (tempo esgotado). Tente convertê-lo para MP3.'
      });
    }, timeoutMs);

    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('error', onError);
    audio.src = url;
  });
}

/**
 * Calcula hash criptográfico SHA-256 (hex) do arquivo para garantir integridade bit-a-bit no envio.
 */
export async function computeFileSha256(file) {
  if (!globalThis.crypto?.subtle) {
    return '';
  }
  const buffer = await file.arrayBuffer();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de áudio.'));
    reader.readAsDataURL(file);
  });
}

export function base64ToBlob(base64, mimeType = 'audio/mpeg') {
  const binary = atob(base64);
  const length = binary.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(num / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

/**
 * Normaliza duração vinda da Planilha Google (corrige automaticamente quando o
 * Google Sheets converte "03:54" em data "Sat Dec 30 1899 03:54:00 GMT-...").
 */
export function normalizeDurationDisplay(raw) {
  const str = String(raw ?? '').trim();
  if (!str || str === '—') return '—';

  // Já está no formato MM:SS ou H:MM:SS
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
    return str;
  }

  // Formato Date.toString() do Google Sheets para horários (ano 1899)
  const sheetsMatch = str.match(/1899\s+(\d{2}):(\d{2}):(\d{2})/);
  if (sheetsMatch) {
    const [, h, m, s] = sheetsMatch;
    return s === '00' ? `${h}:${m}` : `${Number(h)}:${m}:${s}`;
  }

  // Formato ISO 1899-12-30T...
  if (str.startsWith('1899-')) {
    const date = new Date(str);
    if (!Number.isNaN(date.getTime())) {
      const h = String(date.getHours()).padStart(2, '0');
      const m = String(date.getMinutes()).padStart(2, '0');
      const s = String(date.getSeconds()).padStart(2, '0');
      return s === '00' ? `${h}:${m}` : `${Number(h)}:${m}:${s}`;
    }
  }

  return str;
}

/**
 * Faz o parse do minuto de início opcional (ex.: "0:45", "1:20", "45").
 * Valida contra a duração total do áudio quando disponível.
 */
export function parseStartTimeInput(raw, maxDurationSeconds = 0) {
  const clean = String(raw || '').trim();
  if (!clean) {
    return { valid: true, seconds: 0, formatted: '' };
  }

  let totalSeconds = -1;

  if (/^\d{1,3}$/.test(clean)) {
    totalSeconds = Number(clean);
  } else {
    const parts = clean.split(':');
    if (parts.length === 2 && /^\d{1,2}$/.test(parts[0]) && /^\d{2}$/.test(parts[1])) {
      const mins = Number(parts[0]);
      const secs = Number(parts[1]);
      if (secs < 60) totalSeconds = mins * 60 + secs;
    } else if (
      parts.length === 3 &&
      /^\d{1,2}$/.test(parts[0]) &&
      /^\d{2}$/.test(parts[1]) &&
      /^\d{2}$/.test(parts[2])
    ) {
      const hrs = Number(parts[0]);
      const mins = Number(parts[1]);
      const secs = Number(parts[2]);
      if (mins < 60 && secs < 60) totalSeconds = hrs * 3600 + mins * 60 + secs;
    }
  }

  if (totalSeconds < 0) {
    return {
      valid: false,
      error: 'Informe o minuto de entrada no formato MM:SS (ex.: 0:45 ou 1:20).'
    };
  }

  if (maxDurationSeconds > 0 && totalSeconds >= maxDurationSeconds) {
    return {
      valid: false,
      error: `O minuto de entrada (${formatDuration(totalSeconds)}) ultrapassa a duração da música (${formatDuration(maxDurationSeconds)}).`
    };
  }

  return {
    valid: true,
    seconds: totalSeconds,
    formatted: totalSeconds === 0 ? '' : formatDuration(totalSeconds)
  };
}

export function normalizeStartTimeDisplay(raw) {
  const clean = String(raw ?? '').trim();
  if (!clean || clean === '—' || clean.toLowerCase() === 'do início' || clean === '00:00' || clean === '0:00') {
    return '';
  }
  const normalized = normalizeDurationDisplay(clean);
  if (normalized === '—' || normalized === '00:00') return '';
  return normalized;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildProtocolCode(id) {
  const clean = String(id || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8)
    .toUpperCase();
  return clean ? `#${clean}` : '#OK';
}

/**
 * Formata tempo restante até a data limite (ex.: "14d 05h 22m" ou "45m 12s").
 */
export function formatCountdownBR(deadlineIso, nowMs = Date.now()) {
  if (!deadlineIso) return null;
  const targetMs = new Date(deadlineIso).getTime();
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return { expired: true, text: 'Encerrado' };
  }
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return { expired: false, text: `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m` };
  }
  if (hours > 0) {
    return { expired: false, text: `${hours}h ${String(mins).padStart(2, '0')}m` };
  }
  return { expired: false, text: `${mins}m ${String(secs).padStart(2, '0')}s` };
}

/**
 * Converte uma imagem enviada no Admin para data URL leve (máx 200x200px)
 * para caber com folga no PropertiesService do Google Apps Script.
 */
export function compressLogoImageToDataUrl(file, maxDim = 192) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || '').startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido (PNG, JPG ou WebP).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        // Usa WebP (com fallback PNG) mantendo transparência e tamanho pequeno
        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/png');
        }
        if (dataUrl.length > 90000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        }
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível processar a imagem da logo.'));
    };
    img.src = url;
  });
}

export function formatDatePartsBR(isoString) {
  if (!isoString) return { date: '—', time: '' };
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return { date: '—', time: '' };
  return {
    date: new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date),
    time: new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  };
}

export function formatDateBR(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

export function formatDeadlineWhatsApp(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year}, às ${hours}h${minutes}`;
}

export function buildWhatsAppMessageHeader(eventTitle, location, subtitle) {
  const upperEvent = String(eventTitle || 'Formatura').trim().toLocaleUpperCase('pt-BR');
  const upperLoc = String(location || '').trim().toLocaleUpperCase('pt-BR');
  const upperSub = String(subtitle || '').trim().toLocaleUpperCase('pt-BR');
  const prefix = upperLoc ? `${upperEvent} – ${upperLoc}` : upperEvent;
  return upperSub ? `${prefix} | ${upperSub}` : prefix;
}

// Usa api.whatsapp.com/send direto em vez de wa.me porque o redirect 302 do wa.me
// no desktop corrompe emojis (substituindo-os pelo caractere de substituição U+FFFD).
export function buildWhatsAppLink(phone, message = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  const base = `https://api.whatsapp.com/send?phone=${full}`;
  const cleanMsg = String(message || '').trim();
  return cleanMsg ? `${base}&text=${encodeURIComponent(cleanMsg)}` : base;
}

export function buildWhatsAppShareLink(message = '') {
  const cleanMsg = String(message || '').trim();
  return cleanMsg
    ? `https://api.whatsapp.com/send?text=${encodeURIComponent(cleanMsg)}`
    : 'https://api.whatsapp.com/send';
}

export function buildLocationShareUrl(locationName = '') {
  const base = `${window.location.origin}${window.location.pathname}`;
  const clean = String(locationName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!clean) return base;
  return `${base}?local=${encodeURIComponent(clean)}`;
}

export function readRequestedLocationFromUrl() {
  if (typeof window === 'undefined') return '';
  try {
    const searchParams = new URLSearchParams(window.location.search || '');
    const fromSearch = searchParams.get('local') || searchParams.get('turma') || '';
    if (fromSearch.trim()) return fromSearch.trim();

    const hash = String(window.location.hash || '');
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
      const fromHash = hashParams.get('local') || hashParams.get('turma') || '';
      if (fromHash.trim()) return fromHash.trim();
    }
  } catch {
    // ignora
  }
  return '';
}

export function matchLocationParam(rawParam, locations = []) {
  const normalizeLoc = (val) =>
    String(val || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const target = normalizeLoc(rawParam);
  if (!target || !Array.isArray(locations)) return '';
  return locations.find((loc) => normalizeLoc(loc) === target) || '';
}

export function normalizeNameForComparison(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(da|de|do|das|dos|e)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSongTitleForComparison(filename) {
  return stripFileExtension(String(filename || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // Remove domínios e marcas de sites de corte/download (ex.: mp3cut.net, y2mate.com)
    .replace(/\b(mp3cut|audiotrimmer|clideo|kapwing|y2mate|snaptube|snapinsta|ssstik|spotidown|online-audio-converter)\.(net|com|org|io|app)\b/g, ' ')
    // Remove numeração de cópia no final, ex.: (1), (2), [2]
    .replace(/[\(\[]\s*\d+\s*[\)\]]/g, ' ')
    .replace(
      /\b(official|oficial|video|clipe|audio|lyrics|letra|hd|4k|mp3cut|audiotrimmer|clideo|y2mate|snaptube|cortada|cortado|corte|trecho|cut|trim|trimmed|download|youtube|net|com|mp3|m4a|wav|aac|128kbps|192kbps|256kbps|320kbps|128k|192k|320k)\b/g,
      ' '
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Higieniza lista oficial de nomes (ao colar ou salvar):
 * remove numerações ("1.", "02 -", "•", "*"), espaços extras, linhas vazias e nomes duplicados.
 */
export function parseAndCleanExpectedList(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const seen = new Set();
  const names = [];
  let duplicatesRemoved = 0;

  for (const rawLine of lines) {
    const cleaned = rawLine
      .replace(/^[\s•\-*–—►▸▪]+/, '')
      .replace(/^\(?\d{1,4}\)?\s*[.)\-–—:]\s*/, '')
      .replace(/^[\s•\-*–—►▸▪]+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);

    if (!cleaned) continue;

    const dedupKey = normalizeNameForComparison(cleaned) || cleaned.toLowerCase();
    if (seen.has(dedupKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(dedupKey);
    names.push(cleaned);
  }

  return { names, duplicatesRemoved };
}

/**
 * Cruzamento inteligente e seguro entre lista oficial e envios do local:
 * 1) Match exato normalizado (sem acentos nem preposições da/de/do/das/dos/e)
 * 2) Primeiro nome igual + todos os tokens de um contidos no outro
 * 3) Primeiro + último nome igual (nomes do meio omitidos), SOMENTE quando único
 */
export function matchExpectedAndSubmissions(expectedList, locSubmissions) {
  const safeExpected = Array.isArray(expectedList) ? expectedList : [];
  const safeSubs = Array.isArray(locSubmissions) ? locSubmissions : [];

  const expEntries = safeExpected.map((name, idx) => {
    const norm = normalizeNameForComparison(name);
    const tokens = norm ? norm.split(' ').filter((t) => t.length >= 2) : [];
    const firstLastKey =
      tokens.length >= 2 ? `${tokens[0]}|${tokens[tokens.length - 1]}` : '';
    return { idx, name, norm, tokens, firstLastKey };
  });

  const subEntries = safeSubs.map((sub, idx) => {
    const norm = normalizeNameForComparison(sub.student_name || sub.studentName);
    const tokens = norm ? norm.split(' ').filter((t) => t.length >= 2) : [];
    const firstLastKey =
      tokens.length >= 2 ? `${tokens[0]}|${tokens[tokens.length - 1]}` : '';
    return { idx, sub, norm, tokens, firstLastKey };
  });

  const matchedExpToSub = new Map();
  const usedSubIdx = new Set();

  for (const exp of expEntries) {
    if (!exp.norm) continue;
    const hit = subEntries.find((s) => !usedSubIdx.has(s.idx) && s.norm === exp.norm);
    if (hit) {
      matchedExpToSub.set(exp.idx, hit.sub);
      usedSubIdx.add(hit.idx);
    }
  }

  for (const exp of expEntries) {
    if (matchedExpToSub.has(exp.idx) || exp.tokens.length < 2) continue;
    const hit = subEntries.find((s) => {
      if (usedSubIdx.has(s.idx) || s.tokens.length < 2) return false;
      if (exp.tokens[0] !== s.tokens[0]) return false;
      const allExpInSub = exp.tokens.every((t) => s.tokens.includes(t));
      const allSubInExp = s.tokens.every((t) => exp.tokens.includes(t));
      return allExpInSub || allSubInExp;
    });
    if (hit) {
      matchedExpToSub.set(exp.idx, hit.sub);
      usedSubIdx.add(hit.idx);
    }
  }

  const remainingExp = expEntries.filter(
    (e) => !matchedExpToSub.has(e.idx) && Boolean(e.firstLastKey)
  );
  const remainingSub = subEntries.filter(
    (s) => !usedSubIdx.has(s.idx) && Boolean(s.firstLastKey)
  );

  const expFlCount = new Map();
  remainingExp.forEach((e) => {
    expFlCount.set(e.firstLastKey, (expFlCount.get(e.firstLastKey) || 0) + 1);
  });
  const subFlCount = new Map();
  remainingSub.forEach((s) => {
    subFlCount.set(s.firstLastKey, (subFlCount.get(s.firstLastKey) || 0) + 1);
  });

  for (const exp of remainingExp) {
    if (expFlCount.get(exp.firstLastKey) !== 1) continue;
    if (subFlCount.get(exp.firstLastKey) !== 1) continue;
    const hit = remainingSub.find(
      (s) => !usedSubIdx.has(s.idx) && s.firstLastKey === exp.firstLastKey
    );
    if (hit) {
      matchedExpToSub.set(exp.idx, hit.sub);
      usedSubIdx.add(hit.idx);
    }
  }

  const sent = [];
  const missing = [];
  for (const exp of expEntries) {
    const sub = matchedExpToSub.get(exp.idx);
    if (sub) {
      sent.push({ expectedName: exp.name, submission: sub });
    } else {
      missing.push(exp.name);
    }
  }

  const matchedSubNorms = new Set(
    sent
      .map((item) =>
        normalizeNameForComparison(item.submission.student_name || item.submission.studentName)
      )
      .filter(Boolean)
  );

  const unlisted = subEntries
    .filter((s) => {
      if (usedSubIdx.has(s.idx)) return false;
      if (s.norm && matchedSubNorms.has(s.norm)) return false;
      return true;
    })
    .map((s) => s.sub);

  return { sent, missing, unlisted };
}

/**
 * Resolve o nome oficial do checklist para cada envio (por local), usando o mesmo
 * cruzamento seguro do Checklist da Turma (`matchExpectedAndSubmissions`).
 * Caso o formando não esteja no checklist, retorna o nome digitado pelo aluno.
 */
export function buildChecklistNameResolver(
  items = [],
  expectedStudentsMap = {},
  allSubmissions = null
) {
  const byId = new Map();
  const byRef = new WeakMap();

  const mapKeys =
    expectedStudentsMap && typeof expectedStudentsMap === 'object'
      ? Object.keys(expectedStudentsMap)
      : [];

  let sourceSubmissions = Array.isArray(items) ? items : [];
  if (Array.isArray(allSubmissions) && allSubmissions.length > 0) {
    const merged = [...allSubmissions];
    const seenIds = new Set(
      allSubmissions
        .map((s) => (s && s.id !== undefined && s.id !== null ? String(s.id) : ''))
        .filter(Boolean)
    );
    for (const item of sourceSubmissions) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id !== undefined && item.id !== null ? String(item.id) : '';
      if (id ? !seenIds.has(id) : !merged.includes(item)) {
        merged.push(item);
        if (id) seenIds.add(id);
      }
    }
    sourceSubmissions = merged;
  }

  if (mapKeys.length > 0 && sourceSubmissions.length > 0) {
    const normalizeLocKey = (val) =>
      String(val || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const normalizedKeyLookup = new Map();
    for (const key of mapKeys) {
      const list = expectedStudentsMap[key];
      if (!Array.isArray(list) || list.length === 0) continue;
      const norm = normalizeLocKey(key);
      if (norm && !normalizedKeyLookup.has(norm)) {
        normalizedKeyLookup.set(norm, key);
      }
    }

    const resolveMapKey = (location) => {
      const raw = String(location || '');
      if (
        Object.prototype.hasOwnProperty.call(expectedStudentsMap, raw) &&
        Array.isArray(expectedStudentsMap[raw]) &&
        expectedStudentsMap[raw].length > 0
      ) {
        return raw;
      }
      const norm = normalizeLocKey(raw);
      return norm ? normalizedKeyLookup.get(norm) || '' : '';
    };

    const subsByKey = new Map();
    for (const sub of sourceSubmissions) {
      if (!sub || typeof sub !== 'object') continue;
      const key = resolveMapKey(sub.location);
      if (!key) continue;
      if (!subsByKey.has(key)) subsByKey.set(key, []);
      subsByKey.get(key).push(sub);
    }

    for (const [key, locSubs] of subsByKey.entries()) {
      const expectedList = expectedStudentsMap[key];
      if (!Array.isArray(expectedList) || expectedList.length === 0) continue;

      const { sent } = matchExpectedAndSubmissions(expectedList, locSubs);
      const normToExpectedSet = new Map();

      for (const entry of sent) {
        const expectedName = String(entry?.expectedName || '').trim();
        const sub = entry?.submission;
        if (!expectedName || !sub) continue;
        if (sub.id !== undefined && sub.id !== null && String(sub.id) !== '') {
          byId.set(String(sub.id), expectedName);
        }
        byRef.set(sub, expectedName);

        const subNorm = normalizeNameForComparison(sub.student_name || sub.studentName);
        if (subNorm) {
          if (!normToExpectedSet.has(subNorm)) normToExpectedSet.set(subNorm, new Set());
          normToExpectedSet.get(subNorm).add(expectedName);
        }
      }

      // Caso o mesmo formando tenha enviado mais de uma vez com o mesmo nome normalizado
      for (const sub of locSubs) {
        const hasMatch =
          byRef.has(sub) ||
          (sub.id !== undefined && sub.id !== null && byId.has(String(sub.id)));
        if (hasMatch) continue;
        const subNorm = normalizeNameForComparison(sub.student_name || sub.studentName);
        const candidates = subNorm ? normToExpectedSet.get(subNorm) : null;
        if (candidates && candidates.size === 1) {
          const expectedName = Array.from(candidates)[0];
          if (sub.id !== undefined && sub.id !== null && String(sub.id) !== '') {
            byId.set(String(sub.id), expectedName);
          }
          byRef.set(sub, expectedName);
        }
      }
    }
  }

  return (item, fallback = 'Formando(a)') => {
    if (item && typeof item === 'object') {
      if (byRef.has(item)) return byRef.get(item);
      if (item.id !== undefined && item.id !== null && byId.has(String(item.id))) {
        return byId.get(String(item.id));
      }
      const typed = String(item.student_name || item.studentName || '').trim();
      if (typed) return typed;
    }
    return fallback;
  };
}


/**
 * Detecta navegadores internos (WebViews do WhatsApp, Instagram, Facebook, TikTok).
 */
export function detectInAppBrowser() {
  if (typeof navigator === 'undefined') return null;
  const ua = String(navigator.userAgent || '');
  if (/WhatsApp/i.test(ua)) return 'WhatsApp';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|Messenger/i.test(ua)) return 'Facebook / Messenger';
  if (/TikTok|BytedanceWebview|musical_ly/i.test(ua)) return 'TikTok';
  if (/\bwv\b|WebView/i.test(ua) && /Android/i.test(ua)) return 'navegador interno do aplicativo';
  return null;
}

export async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function generateSubmissionsCsv(submissions) {
  const escapeCsvCell = (val) => {
    const s = String(val ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const header = [
    'Local / Pasta',
    'Nome do Formando',
    'Telefone',
    'Nome do Arquivo',
    'Duração',
    'Início da Música',
    'Conferida',
    'Tamanho',
    'SHA-256',
    'Data de Envio',
    'Link no Drive'
  ];

  const rows = submissions.map((item) => [
    escapeCsvCell(item.location),
    escapeCsvCell(item.student_name),
    escapeCsvCell(item.phone),
    escapeCsvCell(item.download_filename),
    escapeCsvCell(normalizeDurationDisplay(item.duration_formatted)),
    escapeCsvCell(normalizeStartTimeDisplay(item.start_time) || 'Do início'),
    escapeCsvCell(item.reviewed ? 'Sim' : 'Não'),
    escapeCsvCell(formatBytes(item.file_size)),
    escapeCsvCell(item.sha256 || ''),
    escapeCsvCell(formatDateBR(item.created_at)),
    escapeCsvCell(item.drive_url || '')
  ]);

  return '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
}

/**
 * Detecta se o nome do arquivo é genérico (ex.: audio1.mp3, WhatsApp Audio..., entrada.mp3)
 * para priorizar metadados embutidos (ID3 / MP4) na detecção de músicas repetidas.
 */
export function isGenericAudioFilename(filename) {
  const base = stripFileExtension(String(filename || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!base || base.length < 5) return true;
  if (/^\d[\d\s_-]*$/.test(base)) return true;
  if (
    /^(audio|aud|ptt|whatsapp|wa|voice|gravacao|musica|music|entrada|formatura|track|song|download|video|clip|snap|yt|mp3cut|cut|corte|novo|teste)\b/.test(
      base
    )
  ) {
    return true;
  }
  return false;
}

function decodeId3Text(bytes, encodingByte) {
  if (!bytes || !bytes.length) return '';
  try {
    if (encodingByte === 1 || encodingByte === 2) {
      // UTF-16 (with BOM or BE)
      let start = 0;
      let enc = encodingByte === 2 ? 'utf-16be' : 'utf-16le';
      if (bytes.length >= 2) {
        if (bytes[0] === 0xff && bytes[1] === 0xfe) {
          enc = 'utf-16le';
          start = 2;
        } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
          enc = 'utf-16be';
          start = 2;
        }
      }
      return new TextDecoder(enc).decode(bytes.subarray(start)).replace(/\0/g, '').trim();
    }
    if (encodingByte === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
    }
    return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

function readSyncsafeInt(view, offset) {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

/**
 * Extrai título/artista das tags embutidas (ID3v2, ID3v1 ou átomos M4A/MP4) sem bibliotecas externas.
 * Retorna string limpa (ex.: "Coldplay - Viva La Vida") ou "" se não houver metadados.
 */
export async function extractEmbeddedAudioTitle(file) {
  if (!file || typeof file.slice !== 'function') return '';
  try {
    const headSize = Math.min(file.size, 131072);
    const headBuf = await file.slice(0, headSize).arrayBuffer();
    const bytes = new Uint8Array(headBuf);
    const view = new DataView(headBuf);

    let title = '';
    let artist = '';

    // 1) ID3v2 (MP3 / AIFF)
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const version = bytes[3];
      const tagSize = readSyncsafeInt(view, 6);
      const limit = Math.min(bytes.length, 10 + tagSize);
      let pos = 10;

      // Pula cabeçalho estendido se flag 0x40 estiver ativa
      if ((bytes[5] & 0x40) !== 0 && pos + 4 <= limit) {
        const extSize = version === 4 ? readSyncsafeInt(view, pos) : view.getUint32(pos);
        pos += version === 4 ? extSize : 4 + extSize;
      }

      if (version === 3 || version === 4) {
        while (pos + 10 <= limit) {
          const frameId = String.fromCharCode(
            bytes[pos],
            bytes[pos + 1],
            bytes[pos + 2],
            bytes[pos + 3]
          );
          if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
          const frameSize = version === 4 ? readSyncsafeInt(view, pos + 4) : view.getUint32(pos + 4);
          if (frameSize <= 1 || pos + 10 + frameSize > limit) break;
          if (frameId === 'TIT2' || frameId === 'TPE1') {
            const encoding = bytes[pos + 10];
            const text = decodeId3Text(bytes.subarray(pos + 11, pos + 10 + frameSize), encoding);
            if (frameId === 'TIT2' && text) title = text;
            if (frameId === 'TPE1' && text) artist = text;
          }
          if (title && artist) break;
          pos += 10 + frameSize;
        }
      }
    }

    // 2) Átomos M4A/MP4 (©nam / ©ART)
    if (!title && bytes.length >= 32) {
      const findAtomText = (markerBytes) => {
        for (let i = 0; i < bytes.length - 20; i++) {
          if (
            bytes[i] === markerBytes[0] &&
            bytes[i + 1] === markerBytes[1] &&
            bytes[i + 2] === markerBytes[2] &&
            bytes[i + 3] === markerBytes[3]
          ) {
            // Procura subátomo 'data' logo após
            for (let j = i + 4; j < Math.min(bytes.length - 12, i + 32); j++) {
              if (
                bytes[j] === 0x64 &&
                bytes[j + 1] === 0x61 &&
                bytes[j + 2] === 0x74 &&
                bytes[j + 3] === 0x61
              ) {
                const dataSize = view.getUint32(j - 4);
                const strStart = j + 12;
                const strEnd = Math.min(bytes.length, j - 4 + dataSize);
                if (strEnd > strStart) {
                  return new TextDecoder('utf-8')
                    .decode(bytes.subarray(strStart, strEnd))
                    .replace(/\0/g, '')
                    .trim();
                }
              }
            }
          }
        }
        return '';
      };
      title = findAtomText([0xa9, 0x6e, 0x61, 0x6d]); // ©nam
      artist = findAtomText([0xa9, 0x41, 0x52, 0x54]); // ©ART
    }

    // 3) Fallback ID3v1 (últimos 128 bytes do arquivo)
    if (!title && file.size >= 128) {
      const tailBuf = await file.slice(file.size - 128).arrayBuffer();
      const tail = new Uint8Array(tailBuf);
      if (tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47) {
        title = new TextDecoder('iso-8859-1').decode(tail.subarray(3, 33)).replace(/\0/g, '').trim();
        artist = new TextDecoder('iso-8859-1').decode(tail.subarray(33, 63)).replace(/\0/g, '').trim();
      }
    }

    const cleanTitle = title.replace(/\s+/g, ' ').trim();
    const cleanArtist = artist.replace(/\s+/g, ' ').trim();
    if (!cleanTitle) return '';
    if (cleanArtist && !cleanTitle.toLowerCase().includes(cleanArtist.toLowerCase())) {
      return `${cleanArtist} - ${cleanTitle}`.slice(0, 120);
    }
    return cleanTitle.slice(0, 120);
  } catch {
    return '';
  }
}

/**
 * Retorna o nome efetivo para ordenação alfabética (A–Z):
 * prioriza o nome atual do arquivo (`download_filename`, já sem extensão) para que
 * arquivos renomeados pelo painel entrem na posição alfabética correta no ZIP,
 * na tabela, no roteiro e na Mesa do DJ. Quando não renomeado, coincide com `student_name`.
 */
export function getSubmissionSortableName(item) {
  const fromFile = stripFileExtension(
    String(item?.download_filename || item?.fileName || '').trim()
  ).trim();
  const fromStudent = String(item?.student_name || item?.studentName || '').trim();
  return fromFile || fromStudent || '';
}

/**
 * Compara dois envios em ordem alfabética pt-BR ignorando diferenças de maiúsculas/minúsculas,
 * acentos e espaços extras, com suporte a ordenação numérica natural (ex.: 2 antes de 10).
 */
export function compareSubmissionsByName(a, b) {
  return getSubmissionSortableName(a).localeCompare(getSubmissionSortableName(b), 'pt-BR', {
    sensitivity: 'base',
    numeric: true,
  });
}

/**
 * Ordena itens exatamente como na Mesa do DJ:
 * - Quando useCustomOrder=true: usa a ordem personalizada da turma (ou fallback da ordem 'ALL'),
 *   com novos envios ao final em ordem alfabética (A–Z).
 * - Caso contrário (ou sem ordem personalizada): ordena sempre em Ordem Alfabética (A–Z).
 */
export function sortItemsByDjOrder(
  items,
  { locationKey = '', useCustomOrder = true, customOrders = {} } = {}
) {
  const list = [...(items || [])];
  if (!useCustomOrder) {
    return { sorted: list.sort(compareSubmissionsByName), usedCustomOrder: false };
  }

  const locKey = String(locationKey || '').trim().toUpperCase();
  const orders = customOrders && typeof customOrders === 'object' ? customOrders : {};
  const specificIds =
    locKey && Array.isArray(orders[locKey]) && orders[locKey].length > 0 ? orders[locKey] : null;
  const allIds = Array.isArray(orders.ALL) && orders.ALL.length > 0 ? orders.ALL : null;
  const activeIds = specificIds || allIds;

  if (!activeIds) {
    return { sorted: list.sort(compareSubmissionsByName), usedCustomOrder: false };
  }

  const indexMap = new Map();
  activeIds.forEach((id, idx) => indexMap.set(String(id), idx));

  const sorted = list.sort((a, b) => {
    const ia = indexMap.has(String(a.id)) ? indexMap.get(String(a.id)) : 999999;
    const ib = indexMap.has(String(b.id)) ? indexMap.get(String(b.id)) : 999999;
    if (ia !== ib) return ia - ib;
    return compareSubmissionsByName(a, b);
  });

  const anyMatched = sorted.some((item) => indexMap.has(String(item.id)));
  return { sorted, usedCustomOrder: anyMatched };
}

const PT_LOWER_WORDS = new Set([
  'da',
  'de',
  'di',
  'do',
  'du',
  'das',
  'dos',
  'e',
  'em',
  'na',
  'no',
  'nas',
  'nos',
]);

const KEEP_UPPER_WORDS = new Set(['dj', 'mc', 'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix', 'x']);

/**
 * Padroniza nomes próprios e títulos em português (Title Case limpo):
 * ex.: "GUSTAVO SILVA DO NASCIMENTO" -> "Gustavo Silva do Nascimento"
 *      "Vitoria De oliveira feitosa"  -> "Vitoria de Oliveira Feitosa"
 */
export function formatPortugueseTitleCase(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  let wordIdx = 0;
  return clean.replace(/[\p{L}\p{N}]+/gu, (token) => {
    const lower = token.toLocaleLowerCase('pt-BR');
    const idx = wordIdx;
    wordIdx += 1;

    if (KEEP_UPPER_WORDS.has(lower)) {
      return lower.toLocaleUpperCase('pt-BR');
    }
    if (idx > 0 && PT_LOWER_WORDS.has(lower)) {
      return lower;
    }
    return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
  });
}

