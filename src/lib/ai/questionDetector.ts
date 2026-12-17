import type { DetectedQuestion } from "@/types";

export interface DetectQuestionParams {
  latestTranscript: string;
  recentContext: string[];
  detectedLanguage?: string;
}

export interface DetectQuestionResponse {
  isQuestion: boolean;
  question: string;
  language: string;
  isFollowUp: boolean;
  error?: string;
}

export async function detectSpokenQuestion(
  params: DetectQuestionParams
): Promise<DetectedQuestion | null> {
  const text = params.latestTranscript.trim();
  if (!text || text.split(/\s+/).length < 2) {
    return null;
  }

  const res = await fetch("/api/detect-question", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      latestTranscript: text,
      recentContext: params.recentContext.slice(-5),
      detectedLanguage: params.detectedLanguage,
    }),
  });

  const data = (await res.json().catch(() => null)) as
    | DetectQuestionResponse
    | null;

  if (!res.ok) {
    throw new Error(
      data?.error || `Question detection failed with status ${res.status}.`
    );
  }

  if (!data?.isQuestion || !data.question.trim()) {
    return null;
  }

  return {
    id: `q-${Date.now()}`,
    text: data.question.trim(),
    language: data.language || params.detectedLanguage || "English",
    detectedAt: new Date().toLocaleTimeString(),
    isFollowUp: Boolean(data.isFollowUp),
  };
}
