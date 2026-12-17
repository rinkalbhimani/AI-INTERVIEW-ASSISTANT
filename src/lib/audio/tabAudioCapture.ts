export interface TabAudioChunkMeta {
  sizeBytes: number;
  mimeType: string;
  timestamp: string;
}

export interface TabAudioCaptureCallbacks {
  onLevel?: (levelPercent: number) => void;
  onChunk?: (meta: TabAudioChunkMeta) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export interface TabAudioSession {
  stop: () => Promise<void>;
  mimeType: string;
  label: string;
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

export function isTabAudioSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getDisplayMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export function mapTabAudioError(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
        return "Browser tab audio sharing was cancelled or permission was denied.";
      case "AbortError":
        return "Tab audio sharing was aborted before starting.";
      case "NotFoundError":
        return "No sharable browser tab or audio source was found.";
      case "NotSupportedError":
        return "Browser tab audio capture is not supported on this browser or OS.";
      case "InvalidStateError":
        return "Unable to start tab audio capture in the current browser state.";
      default:
        return `Tab audio error (${err.name}): ${err.message || "Unable to share tab audio."}`;
    }
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "An unexpected error occurred while starting browser tab audio capture.";
}

export async function startTabAudioCapture(
  callbacks: TabAudioCaptureCallbacks,
  chunkIntervalMs = 2000
): Promise<TabAudioSession> {
  if (!isTabAudioSupported()) {
    throw new Error(
      "Browser tab audio sharing (getDisplayMedia) is not supported in this browser."
    );
  }

  // video: true is required by most browsers to expose the "Share tab audio" option
  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const audioTracks = displayStream.getAudioTracks();
  if (audioTracks.length === 0) {
    displayStream.getTracks().forEach((track) => track.stop());
    throw new Error(
      'No audio track was shared. Please select a browser tab and enable "Share tab audio" in the browser dialog.'
    );
  }

  // Record audio-only stream (do not record video)
  const audioOnlyStream = new MediaStream(audioTracks);
  const mimeType = getSupportedAudioMimeType();
  const recorder = mimeType
    ? new MediaRecorder(audioOnlyStream, { mimeType })
    : new MediaRecorder(audioOnlyStream);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  let audioContext: AudioContext | null = null;
  let rafId: number | null = null;

  if (AudioCtx) {
    audioContext = new AudioCtx();
    const source = audioContext.createMediaStreamSource(audioOnlyStream);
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

    displayStream.getTracks().forEach((track) => {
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

  // Handle native browser "Stop sharing" button
  displayStream.getTracks().forEach((track) => {
    track.onended = () => {
      void cleanup().then(() => {
        callbacks.onEnded?.();
      });
    };
  });

  recorder.ondataavailable = (event: BlobEvent) => {
    if (stopped) return;
    if (event.data && event.data.size > 0) {
      callbacks.onChunk?.({
        sizeBytes: event.data.size,
        mimeType: event.data.type || mimeType || "audio/webm",
        timestamp: new Date().toLocaleTimeString(),
      });
    }
  };

  recorder.onerror = () => {
    callbacks.onError?.("Browser tab audio recorder encountered an error.");
    void cleanup();
  };

  recorder.start(chunkIntervalMs);

  return {
    stop: cleanup,
    mimeType: recorder.mimeType || mimeType || "audio/webm",
    label: audioTracks[0]?.label || "Shared Browser Tab",
    stream: audioOnlyStream,
  };
}
