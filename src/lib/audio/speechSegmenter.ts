export interface SpeechSegmentPayload {
  audioBase64: string;
  mimeType: "audio/wav";
  durationMs: number;
}

export interface SpeechSegmenterCallbacks {
  onSpeechStateChange?: (isSpeaking: boolean) => void;
  onSegment: (payload: SpeechSegmentPayload) => void;
}

export interface SpeechSegmenterSession {
  stop: () => Promise<void>;
}

function downsampleTo16kHz(
  chunks: Float32Array[],
  inputSampleRate: number
): Int16Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(merged.length);
    for (let i = 0; i < merged.length; i++) {
      const s = Math.max(-1, Math.min(1, merged[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.max(1, Math.floor(merged.length / ratio));
  const result = new Int16Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  return result;
}

function encodeWavBase64(samples: Int16Array, sampleRate = 16000): string {
  const byteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + byteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function startSpeechSegmenter(
  stream: MediaStream,
  callbacks: SpeechSegmenterCallbacks
): SpeechSegmenterSession {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    throw new Error("Web Audio API is not supported in this browser.");
  }

  const audioContext = new AudioCtx();
  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(4096, 1, 1);

  const RMS_THRESHOLD = 0.008;
  const SILENCE_FLUSH_MS = 750;
  const MIN_SPEECH_MS = 450;
  const MAX_SEGMENT_MS = 8000;

  let speechBuffers: Float32Array[] = [];
  let isSpeaking = false;
  let speechStartAt = 0;
  let lastVoiceAt = 0;
  let stopped = false;

  const flushSegment = () => {
    if (speechBuffers.length === 0) return;
    const durationMs = Date.now() - speechStartAt;
    const captured = speechBuffers;
    // Clear temporary buffers immediately
    speechBuffers = [];
    isSpeaking = false;
    callbacks.onSpeechStateChange?.(false);

    if (durationMs < MIN_SPEECH_MS) {
      return;
    }

    const pcm16 = downsampleTo16kHz(captured, audioContext.sampleRate);
    const audioBase64 = encodeWavBase64(pcm16, 16000);
    callbacks.onSegment({
      audioBase64,
      mimeType: "audio/wav",
      durationMs,
    });
  };

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (stopped) return;
    const input = event.inputBuffer.getChannelData(0);

    let sumSquares = 0;
    for (let i = 0; i < input.length; i++) {
      sumSquares += input[i] * input[i];
    }
    const rms = Math.sqrt(sumSquares / input.length);
    const now = Date.now();

    if (rms >= RMS_THRESHOLD) {
      if (!isSpeaking) {
        isSpeaking = true;
        speechStartAt = now;
        callbacks.onSpeechStateChange?.(true);
      }
      lastVoiceAt = now;
      speechBuffers.push(new Float32Array(input));

      if (now - speechStartAt >= MAX_SEGMENT_MS) {
        flushSegment();
      }
    } else if (isSpeaking) {
      // Keep brief trailing silence for natural sentence ending
      speechBuffers.push(new Float32Array(input));
      if (now - lastVoiceAt >= SILENCE_FLUSH_MS) {
        flushSegment();
      }
    }
  };

  source.connect(processor);
  processor.connect(audioContext.destination);

  return {
    stop: async () => {
      if (stopped) return;
      stopped = true;
      speechBuffers = [];
      isSpeaking = false;
      callbacks.onSpeechStateChange?.(false);

      try {
        processor.disconnect();
        source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      if (audioContext.state !== "closed") {
        try {
          await audioContext.close();
        } catch {
          // Ignore close errors
        }
      }
    },
  };
}
