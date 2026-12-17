export interface MicrophoneChunkMeta {
  sizeBytes: number;
  mimeType: string;
  timestamp: string;
}

export interface MicrophoneCaptureCallbacks {
  onLevel?: (levelPercent: number) => void;
  onChunk?: (meta: MicrophoneChunkMeta) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export interface MicrophoneSession {
  stop: () => Promise<void>;
  mimeType: string;
  stream: MediaStream;
}

function getSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return "";
}

export function mapMicrophoneError(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
        return "Microphone permission was denied. Please allow microphone access in your browser settings and try again.";
      case "NotFoundError":
      case "DevicesNotFoundError":
        return "No microphone was found on this device. Connect a microphone and try again.";
      case "NotReadableError":
      case "TrackStartError":
        return "Microphone is currently in use by another application or could not be accessed.";
      case "OverconstrainedError":
        return "Requested microphone audio constraints are not supported by your device.";
      case "SecurityError":
        return "Microphone access requires a secure context (HTTPS or localhost).";
      default:
        return `Microphone error (${err.name}): ${err.message || "Unable to start capture."}`;
    }
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "An unexpected error occurred while accessing the microphone.";
}

export function isMicrophoneSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export async function startMicrophoneCapture(
  callbacks: MicrophoneCaptureCallbacks,
  chunkIntervalMs = 2000
): Promise<MicrophoneSession> {
  if (!isMicrophoneSupported()) {
    throw new Error(
      "Microphone capture is not supported in this browser or requires HTTPS/localhost."
    );
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
    video: false,
  });

  const mimeType = getSupportedAudioMimeType();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  // Web Audio API analyser for live voice input level
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  let audioContext: AudioContext | null = null;
  let rafId: number | null = null;

  if (AudioCtx) {
    audioContext = new AudioCtx();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const updateLevel = () => {
      analyser.getByteTimeDomainData(dataArray);
      let sumSquares = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const normalized = (dataArray[i] - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      const levelPercent = Math.min(100, Math.round(rms * 350));
      callbacks.onLevel?.(levelPercent);
      rafId = window.requestAnimationFrame(updateLevel);
    };
    rafId = window.requestAnimationFrame(updateLevel);
  }

  let stopped = false;

  const cleanup = async () => {
    if (stopped) return;
    stopped = true;

    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }

    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore if already stopped
      }
    }

    stream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });

    if (audioContext && audioContext.state !== "closed") {
      try {
        await audioContext.close();
      } catch {
        // Ignore close errors
      }
    }

    callbacks.onLevel?.(0);
  };

  stream.getAudioTracks().forEach((track) => {
    track.onended = () => {
      void cleanup().then(() => {
        callbacks.onEnded?.();
      });
    };
  });

  recorder.ondataavailable = (event: BlobEvent) => {
    if (stopped) return;
    if (event.data && event.data.size > 0) {
      // Ephemeral handling: emit metadata and allow Blob to be garbage-collected immediately
      callbacks.onChunk?.({
        sizeBytes: event.data.size,
        mimeType: event.data.type || mimeType || "audio/webm",
        timestamp: new Date().toLocaleTimeString(),
      });
    }
  };

  recorder.onerror = () => {
    callbacks.onError?.("Microphone recorder encountered an error.");
    void cleanup();
  };

  recorder.start(chunkIntervalMs);

  return {
    stop: cleanup,
    mimeType: recorder.mimeType || mimeType || "audio/webm",
    stream,
  };
}
