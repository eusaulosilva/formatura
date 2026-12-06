/**
 * Compressor automático de alta fidelidade (192 kbps Estéreo • 44.1 kHz — padrão PA de eventos).
 * Regras estritas:
 * - SÓ ativa se o arquivo for > 6 MB OU estiver em formato sem compressão (.wav, .flac, .aiff, .aif).
 * - Se já for .mp3, .m4a, .aac ou .ogg <= 6 MB, envia o arquivo original 100% intacto.
 * - Se decodeAudioData ou o Web Worker falhar em qualquer formato/navegador (ex.: .aiff no Chrome
 *   ou .ogg no iOS), faz fallback silencioso retornando o arquivo original sem travar o formando!
 */
import { getFileExtension, stripFileExtension } from './audioUtils.js';

const SIX_MB_BYTES = 6 * 1024 * 1024;
const UNCOMPRESSED_EXTENSIONS = new Set(['.wav', '.flac', '.aiff', '.aif']);

export function detectSlowNetwork() {
  if (typeof navigator === 'undefined') return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = String(conn.effectiveType || '').toLowerCase();
  if (eff === 'slow-2g' || eff === '2g' || eff === '3g') return true;
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 2.2) return true;
  return false;
}

export function shouldAutoOptimizeAudio(file) {
  if (!file) return false;
  const ext = getFileExtension(file.name);
  if (UNCOMPRESSED_EXTENSIONS.has(ext)) return true;
  return file.size > SIX_MB_BYTES;
}

/**
 * Converte arquivos pesados (> 6 MB) ou sem compressão (.wav/.flac/.aiff) para
 * MP3 192 kbps Estéreo (44.1 kHz) em Web Worker, com fallback silencioso para o original.
 */
export async function compressAudioFileForFastUpload(file, { onProgress, signal } = {}) {
  if (!shouldAutoOptimizeAudio(file)) {
    return { file, wasCompressed: false, savedRatio: 0 };
  }

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AudioCtx || !OfflineCtx || typeof Worker === 'undefined') {
      return { file, wasCompressed: false, savedRatio: 0 };
    }

    const TARGET_SAMPLE_RATE = 44100;
    const TARGET_KBPS = 192;
    const TARGET_CHANNELS = 2; // Estéreo real para som de evento/PA

    const arrayBuffer = await file.arrayBuffer();
    if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

    const decodeCtx = new AudioCtx();
    let decoded;
    try {
      decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      await decodeCtx.close().catch(() => {});
    }

    if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

    const ext = getFileExtension(file.name);
    const isUncompressed = UNCOMPRESSED_EXTENSIONS.has(ext);

    // Se já for formato comprimido > 6 MB (ex.: faixa longa de 7 minutos em 128 kbps)
    // onde 192 kbps ficaria maior ou igual, mantém o original intacto!
    const estimatedMp3Bytes = (decoded.duration * TARGET_KBPS * 1000) / 8;
    if (!isUncompressed && file.size <= estimatedMp3Bytes * 1.08) {
      return { file, wasCompressed: false, savedRatio: 0 };
    }

    const frameCount = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offline = new OfflineCtx(TARGET_CHANNELS, frameCount, TARGET_SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();

    if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

    const leftCopy = new Float32Array(rendered.getChannelData(0));
    const rightCopy =
      rendered.numberOfChannels >= 2
        ? new Float32Array(rendered.getChannelData(1))
        : new Float32Array(leftCopy);

    const mp3Buffer = await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./mp3EncoderWorker.js', import.meta.url), {
        type: 'module'
      });

      const onAbort = () => {
        worker.terminate();
        reject(new DOMException('Cancelado', 'AbortError'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      worker.onmessage = (e) => {
        const msg = e.data;
        if (msg.type === 'progress') {
          onProgress?.(msg.percent);
        } else if (msg.type === 'done') {
          if (signal) signal.removeEventListener('abort', onAbort);
          worker.terminate();
          resolve(msg.mp3Buffer);
        } else if (msg.type === 'error') {
          if (signal) signal.removeEventListener('abort', onAbort);
          worker.terminate();
          reject(new Error(msg.message));
        }
      };

      worker.onerror = (err) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        worker.terminate();
        reject(new Error(err?.message || 'Erro no worker MP3.'));
      };

      worker.postMessage(
        {
          channels: [leftCopy, rightCopy],
          sampleRate: TARGET_SAMPLE_RATE,
          kbps: TARGET_KBPS
        },
        [leftCopy.buffer, rightCopy.buffer]
      );
    });

    // Só substitui se realmente reduziu o peso do arquivo
    const minRatio = isUncompressed ? 0.98 : 0.9;
    if (mp3Buffer.byteLength >= file.size * minRatio) {
      return { file, wasCompressed: false, savedRatio: 0 };
    }

    const baseName = stripFileExtension(file.name) || 'musica';
    const compressedFile = new File([mp3Buffer], `${baseName}.mp3`, {
      type: 'audio/mpeg',
      lastModified: Date.now()
    });
    const savedRatio = Math.max(0, 1 - compressedFile.size / file.size);

    return {
      file: compressedFile,
      wasCompressed: true,
      savedRatio
    };
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') {
      throw err;
    }
    // FALLBACK SILENCIOSO: qualquer incompatibilidade de codec/navegador envia o original intacto
    return { file, wasCompressed: false, savedRatio: 0 };
  }
}
