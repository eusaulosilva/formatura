/**
 * Utilitário 100% client-side (Web Audio API) para decodificar, extrair forma de onda
 * e cortar arquivos de áudio com Fade In / Fade Out opcionais, exportando WAV 16-bit PCM.
 */

export async function decodeAudioBlob(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Seu navegador não suporta decodificação de áudio (Web Audio API).');
  }

  const arrayBuffer = await blob.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Extrai picos normalizados [0..1] para desenhar a forma de onda no canvas.
 */
export function extractWaveformPeaks(audioBuffer, barCount = 120) {
  const channelData = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
  const peaks = new Array(barCount).fill(0);
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i += 1) {
    const start = i * blockSize;
    const end = Math.min(channelData.length, start + blockSize);
    let peak = 0;
    // Amostragem com passo para ser instantâneo mesmo em músicas longas
    const step = Math.max(1, Math.floor((end - start) / 200));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(channelData[j]);
      if (abs > peak) peak = abs;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.08, p / maxPeak));
}

/**
 * Codifica canais Float32 já recortados em um ArrayBuffer WAV (PCM 16-bit).
 * Função pura (testável em Node.js sem browser).
 */
export function encodePcmWav(channels, sampleRate, options = {}) {
  const numChannels = channels.length;
  const numFrames = channels[0]?.length || 0;
  const fadeInFrames = Math.min(
    Math.floor((options.fadeInSec || 0) * sampleRate),
    Math.floor(numFrames / 2)
  );
  const fadeOutFrames = Math.min(
    Math.floor((options.fadeOutSec || 0) * sampleRate),
    Math.floor(numFrames / 2)
  );

  // Normalização automática de pico para -1.0 dBFS (0.891) quando solicitada
  let normGain = 1;
  if (options.normalize && numFrames > 0) {
    let maxPeak = 0;
    const step = Math.max(1, Math.floor(numFrames / 120000));
    for (let ch = 0; ch < numChannels; ch += 1) {
      const data = channels[ch];
      for (let i = 0; i < numFrames; i += step) {
        const abs = Math.abs(data[i]);
        if (abs > maxPeak) maxPeak = abs;
      }
    }
    if (maxPeak > 0.005) {
      normGain = Math.min(4.0, 0.891 / maxPeak);
    }
  }

  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  function writeAscii(offset, text) {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  }

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    let gain = normGain;
    if (fadeInFrames > 0 && i < fadeInFrames) {
      gain *= i / fadeInFrames;
    }
    if (fadeOutFrames > 0 && i >= numFrames - fadeOutFrames) {
      gain *= (numFrames - 1 - i) / fadeOutFrames;
    }

    for (let ch = 0; ch < numChannels; ch += 1) {
      let sample = channels[ch][i] * gain;
      if (sample > 1) sample = 1;
      else if (sample < -1) sample = -1;
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return buffer;
}

/**
 * Corta um AudioBuffer entre [startSec, endSec] com Fade In / Fade Out opcionais
 * e retorna um Blob WAV pronto para download ou inclusão em ZIP.
 */
export function trimAudioBufferToWavBlob(
  audioBuffer,
  { startSec = 0, endSec, fadeInSec = 0.3, fadeOutSec = 0, normalize = true } = {}
) {
  const sampleRate = audioBuffer.sampleRate;
  const totalDuration = audioBuffer.duration;

  const safeStart = Math.max(0, Math.min(Number(startSec) || 0, Math.max(0, totalDuration - 0.5)));
  const rawEnd = endSec !== undefined && endSec !== null ? Number(endSec) : totalDuration;
  const safeEnd = Math.max(safeStart + 0.5, Math.min(rawEnd, totalDuration));

  const startFrame = Math.floor(safeStart * sampleRate);
  const endFrame = Math.min(audioBuffer.length, Math.floor(safeEnd * sampleRate));

  const channels = [];
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(audioBuffer.getChannelData(ch).subarray(startFrame, endFrame));
  }

  const wavBuffer = encodePcmWav(channels, sampleRate, { fadeInSec, fadeOutSec, normalize });
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

/**
 * Atalho completo: recebe Blob original + startSec (e endSec opcional) e devolve Blob WAV cortado.
 */
export async function trimBlobFromStartTime(blob, options = {}) {
  const decoded = await decodeAudioBlob(blob);
  return trimAudioBufferToWavBlob(decoded, options);
}
