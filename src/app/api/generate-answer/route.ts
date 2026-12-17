import { NextRequest, NextResponse } from "next/server";
import { callGeminiJson } from "@/lib/ai/geminiServer";

export const runtime = "nodejs";

interface GenerateAnswerRequest {
  question?: string;
  language?: string;
  recentContext?: string[];
}

export async function POST(req: NextRequest) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!geminiKey && !apiKey) {
    return NextResponse.json(
      {
        error:
          "Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured on the server.",
      },
      { status: 503 }
    );
  }

  let body: GenerateAnswerRequest;
  try {
    body = (await req.json()) as GenerateAnswerRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const question = body.question?.trim() ?? "";
  if (!question) {
    return NextResponse.json(
      { error: "question is required." },
      { status: 400 }
    );
  }

  const language = body.language?.trim() || "English";
  const recentContext = Array.isArray(body.recentContext)
    ? body.recentContext
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .slice(-5)
    : [];

  const systemPrompt = `You are a concise, accurate real-time AI voice assistant.
Generate a short suggested answer to the user's detected question.

Requirements:
1. Length: 2 to 4 clear sentences. No bullet lists, no long intros, no filler.
2. Language: Respond in ${language} (matching the spoken question's language).
3. Style: Simple, natural, accurate, and directly usable.
4. Accuracy: If the question is unclear, ambiguous, or depends on unverified/real-time facts, set "needsVerification" to true and briefly mention what should be verified.

Respond ONLY with valid JSON:
{
  "answer": string,
  "language": string,
  "needsVerification": boolean
}`;

  const userContent = [
    recentContext.length > 0
      ? `Recent context:\n${recentContext.map((c, i) => `${i + 1}. ${c}`).join("\n")}`
      : "",
    `Detected question: "${question}"`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    if (geminiKey) {
      const parsed = await callGeminiJson<{
        answer?: string;
        language?: string;
        needsVerification?: boolean;
      }>({
        apiKey: geminiKey,
        temperature: 0.3,
        maxOutputTokens: 350,
        systemInstruction: systemPrompt,
        parts: [{ text: userContent }],
      });

      const answerText =
        typeof parsed.answer === "string" ? parsed.answer.trim() : "";
      if (!answerText) {
        return NextResponse.json(
          { error: "Gemini did not return an answer." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        answer: answerText,
        language:
          typeof parsed.language === "string" && parsed.language.trim()
            ? parsed.language.trim()
            : language,
        needsVerification: Boolean(parsed.needsVerification),
      });
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 250,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const msg =
        data?.error?.message ||
        `OpenAI answer generation failed with status ${response.status}.`;
      return NextResponse.json({ error: msg }, { status: response.status });
    }

    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return NextResponse.json(
        { error: "OpenAI returned an empty answer response." },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(content) as {
      answer?: string;
      language?: string;
      needsVerification?: boolean;
    };

    const answerText = typeof parsed.answer === "string" ? parsed.answer.trim() : "";
    if (!answerText) {
      return NextResponse.json(
        { error: "OpenAI did not return an answer." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      answer: answerText,
      language:
        typeof parsed.language === "string" && parsed.language.trim()
          ? parsed.language.trim()
          : language,
      needsVerification: Boolean(parsed.needsVerification),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to generate AI answer.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
