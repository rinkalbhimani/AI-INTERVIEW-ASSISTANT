import type { TranscriptSegment } from "@/types";

interface TranscribeApiResponse {
  transcript?: string;
  language?: string;
  error?: string;
}

export async function transcribeSpeechSegment(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<TranscriptSegment | null> {
  const res = await fetch("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => null)) as
    | TranscribeApiResponse
    | null;

  if (!res.ok) {
    throw new Error(
      data?.error || `Transcription failed with status ${res.status}.`
    );
  }

  const text = data?.transcript?.trim() ?? "";
  if (!text) {
    return null;
  }

  return {
    id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    timestamp: new Date().toLocaleTimeString(),
    language: data?.language || "English",
    isFinal: true,
  };
}
