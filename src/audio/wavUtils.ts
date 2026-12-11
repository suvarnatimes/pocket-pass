export interface PcmAudioData {
  sampleRate: number;
  channels: Float32Array[];
}

/**
 * Encode multichannel Float32Array PCM into a standard 16-bit PCM RIFF WAV ArrayBuffer.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const numChannels = channels.length;
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function audioBufferToWavArrayBuffer(audioBuffer: AudioBuffer): ArrayBuffer {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  return encodeWav(channels, audioBuffer.sampleRate);
}

export function extractPeaks(channels: Float32Array[], bucketCount = 128): number[] {
  const length = channels[0]?.length ?? 0;
  if (length === 0) return new Array(bucketCount).fill(0);
  const step = Math.max(1, Math.floor(length / bucketCount));
  const peaks: number[] = [];

  for (let b = 0; b < bucketCount; b++) {
    const start = b * step;
    const end = Math.min(length, start + step);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      for (let ch = 0; ch < channels.length; ch++) {
        const abs = Math.abs(channels[ch][i]);
        if (abs > maxVal) maxVal = abs;
      }
    }
    peaks.push(Number(maxVal.toFixed(4)));
  }
  return peaks;
}

export function extractPeaksFromAudioBuffer(buffer: AudioBuffer, bucketCount = 128): number[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }
  return extractPeaks(channels, bucketCount);
}

/**
 * Compute normalized trimStart / trimEnd (0..1) by scanning silence below threshold.
 */
export function detectAutoTrimRange(
  channels: Float32Array[],
  threshold = 0.012,
): { trimStart: number; trimEnd: number } {
  const length = channels[0]?.length ?? 0;
  if (length === 0) return { trimStart: 0, trimEnd: 1 };

  let firstActive = 0;
  let lastActive = length - 1;

  for (let i = 0; i < length; i++) {
    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const a = Math.abs(channels[ch][i]);
      if (a > peak) peak = a;
    }
    if (peak >= threshold) {
      firstActive = Math.max(0, i - 64);
      break;
    }
  }

  for (let i = length - 1; i > firstActive; i--) {
    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const a = Math.abs(channels[ch][i]);
      if (a > peak) peak = a;
    }
    if (peak >= threshold) {
      lastActive = Math.min(length - 1, i + 128);
      break;
    }
  }

  const trimStart = firstActive / length;
  const trimEnd = Math.max(trimStart + 0.02, lastActive / length);
  return {
    trimStart: Number(trimStart.toFixed(4)),
    trimEnd: Number(Math.min(1, trimEnd).toFixed(4)),
  };
}

export function normalizeChannels(channels: Float32Array[], targetPeak = 0.94): Float32Array[] {
  let maxPeak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const abs = Math.abs(ch[i]);
      if (abs > maxPeak) maxPeak = abs;
    }
  }
  if (maxPeak <= 0.0001) return channels;
  const gain = targetPeak / maxPeak;
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      out[i] = Math.max(-1, Math.min(1, ch[i] * gain));
    }
    return out;
  });
}

export function cropAndNormalizeAudioBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  trimStart: number,
  trimEnd: number,
  normalize: boolean,
): AudioBuffer {
  const total = source.length;
  const startIdx = Math.max(0, Math.min(total - 1, Math.floor(trimStart * total)));
  const endIdx = Math.max(startIdx + 1, Math.min(total, Math.ceil(trimEnd * total)));
  const length = endIdx - startIdx;
  const channels: Float32Array[] = [];

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    channels.push(source.getChannelData(ch).slice(startIdx, endIdx));
  }

  const processed = normalize ? normalizeChannels(channels) : channels;
  const out = ctx.createBuffer(source.numberOfChannels, length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    out.copyToChannel(new Float32Array(processed[ch]), ch);
  }
  return out;
}

export function createReversedAudioBuffer(ctx: BaseAudioContext, source: AudioBuffer): AudioBuffer {
  const reversed = ctx.createBuffer(source.numberOfChannels, source.length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = reversed.getChannelData(ch);
    for (let i = 0; i < srcData.length; i++) {
      dstData[i] = srcData[srcData.length - 1 - i];
    }
  }
  return reversed;
}

/**
 * Decode an uploaded audio OR video file (mp4/webm/mov/mkv/wav/mp3/ogg/flac/m4a)
 * into an AudioBuffer. Uses AudioContext.decodeAudioData first, then falls back
 * to HTMLVideoElement + MediaElementAudioSource capture if needed.
 */
export async function decodeMediaFileToAudioBuffer(
  file: File,
  ctx: AudioContext,
): Promise<AudioBuffer> {
  const arrayBuffer = await file.arrayBuffer();
  try {
    // decodeAudioData handles WAV, MP3, OGG, FLAC, AAC, M4A, MP4, WebM in Chromium/WebView
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    // Fallback: extract via HTMLVideoElement + Offline/MediaStream capture
    return await extractAudioFromVideoElement(file, ctx);
  }
}

async function extractAudioFromVideoElement(file: File, ctx: AudioContext): Promise<AudioBuffer> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.crossOrigin = 'anonymous';
  video.muted = false;
  video.playsInline = true;
  video.volume = 0.01;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not load video file audio track'));
    });

    const captureStream =
      (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.() ??
      (video as HTMLVideoElement & { mozCaptureStream?: () => MediaStream }).mozCaptureStream?.();

    if (captureStream && captureStream.getAudioTracks().length > 0 && typeof MediaRecorder !== 'undefined') {
      const audioOnlyStream = new MediaStream(captureStream.getAudioTracks());
      const recorder = new MediaRecorder(audioOnlyStream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' }));
      });

      recorder.start();
      await video.play();

      await new Promise<void>((resolve) => {
        video.onended = () => resolve();
        setTimeout(resolve, Math.min((video.duration || 10) * 1000 + 250, 45000));
      });

      recorder.stop();
      const recordedBlob = await done;
      const buf = await recordedBlob.arrayBuffer();
      return await ctx.decodeAudioData(buf);
    }

    // Fallback for WebViews without captureStream(): capture via MediaElementAudioSourceNode
    const elSrc = ctx.createMediaElementSource(video);
    const proc = ctx.createScriptProcessor(2048, 2, 2);
    const silent = ctx.createGain();
    silent.gain.value = 0;
    const left: Float32Array[] = [];
    const right: Float32Array[] = [];

    proc.onaudioprocess = (ev) => {
      left.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
      right.push(
        new Float32Array(
          ev.inputBuffer.numberOfChannels > 1
            ? ev.inputBuffer.getChannelData(1)
            : ev.inputBuffer.getChannelData(0),
        ),
      );
    };

    elSrc.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);

    await video.play();
    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
      setTimeout(resolve, Math.min((video.duration || 10) * 1000 + 250, 45000));
    });

    elSrc.disconnect();
    proc.disconnect();
    silent.disconnect();

    const total = left.reduce((acc, a) => acc + a.length, 0);
    if (total === 0) throw new Error('No audio frames captured from video');
    const out = ctx.createBuffer(2, total, ctx.sampleRate);
    const outL = out.getChannelData(0);
    const outR = out.getChannelData(1);
    let offset = 0;
    for (let i = 0; i < left.length; i++) {
      outL.set(left[i], offset);
      outR.set(right[i], offset);
      offset += left[i].length;
    }
    return out;
  } finally {
    video.pause();
    URL.revokeObjectURL(url);
  }
}
