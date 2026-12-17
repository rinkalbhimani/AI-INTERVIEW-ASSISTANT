export interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
];

export async function callGeminiJson<T>(params: {
  apiKey: string;
  systemInstruction: string;
  parts: GeminiPart[];
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<T> {
  let lastError = "Gemini API request failed.";

  for (const model of GEMINI_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: params.parts,
          },
        ],
        generationConfig: {
          temperature: params.temperature ?? 0.1,
          maxOutputTokens: params.maxOutputTokens ?? 512,
          responseMimeType: "application/json",
        },
      }),
    });

    const data = (await response.json().catch(() => null)) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      lastError =
        data?.error?.message || `Gemini API failed with status ${response.status}.`;
      // Retry with next fallback model on temporary high demand / rate limit / not found
      if (
        response.status === 429 ||
        response.status === 503 ||
        response.status === 404 ||
        /high demand|overloaded|unavailable/i.test(lastError)
      ) {
        continue;
      }
      throw new Error(lastError);
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== "string" || !rawText.trim()) {
      lastError = "Gemini API returned an empty response.";
      continue;
    }

    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "");

    return JSON.parse(cleaned) as T;
  }

  throw new Error(lastError);
}
