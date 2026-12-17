import type { SuggestedAnswer } from "@/types";

export interface GenerateAnswerParams {
  questionId: string;
  question: string;
  language: string;
  recentContext: string[];
}

interface GenerateAnswerApiResponse {
  answer: string;
  language: string;
  needsVerification: boolean;
  error?: string;
}

export async function generateSuggestedAnswer(
  params: GenerateAnswerParams
): Promise<SuggestedAnswer> {
  const res = await fetch("/api/generate-answer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question: params.question,
      language: params.language,
      recentContext: params.recentContext.slice(-5),
    }),
  });

  const data = (await res.json().catch(() => null)) as
    | GenerateAnswerApiResponse
    | null;

  if (!res.ok || !data?.answer) {
    throw new Error(
      data?.error || `Answer generation failed with status ${res.status}.`
    );
  }

  return {
    id: `ans-${Date.now()}`,
    questionId: params.questionId,
    text: data.answer.trim(),
    language: data.language || params.language,
    needsVerification: Boolean(data.needsVerification),
    createdAt: new Date().toLocaleTimeString(),
  };
}
