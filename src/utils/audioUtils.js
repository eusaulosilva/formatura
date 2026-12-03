/**
 * Funções utilitárias puras: validação de áudio, verificação real de reprodução,
 * assinatura criptográfica SHA-256, máscara de telefone, renomeação única por pasta/local e CSV.
 */

const EXTENSION_TO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg'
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

  if (mime && !mime.startsWith('audio/') && !allowedMimes.includes(mime) && !isM4aVideoMime) {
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

/**
 * Verifica se o navegador consegue decodificar de fato o áudio e obter duração >= 1s.
 * Bloqueia arquivos corrompidos ou arquivos de outro tipo renomeados para .mp3.
 */
export function inspectAudioPlayability(file, timeoutMs = 12000) {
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
        durationFormatted: formatDuration(rounded)
      });
    };

    const onError = () => {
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

export function buildWhatsAppLink(phone, message = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  const base = `https://wa.me/${full}`;
  const cleanMsg = String(message || '').trim();
  return cleanMsg ? `${base}?text=${encodeURIComponent(cleanMsg)}` : base;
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
    .replace(
      /\b(official|oficial|video|clipe|audio|lyrics|letra|hd|4k|mp3cut|cortada|cortado|trecho|download|youtube)\b/g,
      ' '
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
