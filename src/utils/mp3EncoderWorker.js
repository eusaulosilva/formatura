import { Mp3Encoder } from '@breezystack/lamejs';

function floatTo16BitPcm(float32Array) {
  const len = float32Array.length;
  const int16 = new Int16Array(len);
  for (let i = 0; i < len; i += 1) {
    let s = float32Array[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

self.onmessage = (event) => {
  try {
    const { channels, sampleRate, kbps } = event.data;
    const numChannels = channels.length >= 2 ? 2 : 1;
    const leftPcm = floatTo16BitPcm(channels[0]);
    const rightPcm = numChannels === 2 ? floatTo16BitPcm(channels[1]) : null;

    const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
    const chunkSize = 1152 * 8;
    const mp3Chunks = [];
    const totalSamples = leftPcm.length;
    let lastReportedPct = 0;

    for (let i = 0; i < totalSamples; i += chunkSize) {
      const leftSlice = leftPcm.subarray(i, i + chunkSize);
      const encoded =
        numChannels === 2
          ? encoder.encodeBuffer(leftSlice, rightPcm.subarray(i, i + chunkSize))
          : encoder.encodeBuffer(leftSlice);

      if (encoded.length > 0) {
        mp3Chunks.push(new Uint8Array(encoded));
      }

      const pct = Math.round(((i + leftSlice.length) / totalSamples) * 100);
      if (pct - lastReportedPct >= 15 || pct === 100) {
        lastReportedPct = pct;
        self.postMessage({ type: 'progress', percent: pct });
      }
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      mp3Chunks.push(new Uint8Array(tail));
    }

    let totalLength = 0;
    for (let c = 0; c < mp3Chunks.length; c += 1) {
      totalLength += mp3Chunks[c].byteLength;
    }
    const merged = new Uint8Array(totalLength);
    let offset = 0;
    for (let c = 0; c < mp3Chunks.length; c += 1) {
      merged.set(mp3Chunks[c], offset);
      offset += mp3Chunks[c].byteLength;
    }

    self.postMessage({ type: 'done', mp3Buffer: merged.buffer }, [merged.buffer]);
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err?.message || 'Falha ao otimizar MP3 no Web Worker.'
    });
  }
};
