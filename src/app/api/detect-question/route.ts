import { NextRequest, NextResponse } from "next/server";
import { callGeminiJson } from "@/lib/ai/geminiServer";

export const runtime = "nodejs";

interface DetectQuestionRequest {
  latestTranscript?: string;
  recentContext?: string[];
  detectedLanguage?: string;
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

  let body: DetectQuestionRequest;
  try {
    body = (await req.json()) as DetectQuestionRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const latestTranscript = body.latestTranscript?.trim() ?? "";
  if (!latestTranscript) {
    return NextResponse.json(
      { error: "latestTranscript is required." },
      { status: 400 }
    );
  }

  const recentContext = Array.isArray(body.recentContext)
    ? body.recentContext
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .slice(-5)
    : [];

  const systemPrompt = `You are a real-time speech question detector for a live voice assistant.
Analyze the latest spoken transcript segment along with recent conversation context.

Rules:
1. Determine whether the latest segment is a complete, meaningful question or request for information (technical, HR, general knowledge, or conversational) — even if it has NO question mark (e.g. "Explain how closures work", "Tell me about yourself", "React aur Next.js mein kya difference hai", "તમે તમારો પરિચય આપો").
2. Ignore greetings, audio checks, acknowledgements, and irrelevant small talk (e.g. "Hello", "Hi", "Can you hear me", "Okay", "Thank you", "Good morning", "Haanji").
3. Ignore incomplete sentence fragments or cut-off thoughts that are not yet a complete question.
4. If the latest segment is a follow-up question (e.g. "And how would you optimize it?", "Why?", "What about in production?"), use the recent context to rewrite it into a clear standalone question and set isFollowUp=true.
5. Preserve the original spoken language in the returned question, and return the full language name in "language" (e.g. "English", "Hindi", "Gujarati").

Respond ONLY with valid JSON:
{
  "isQuestion": boolean,
  "question": string,
  "language": string,
  "isFollowUp": boolean
}`;

  const userContent = [
    recentContext.length > 0
      ? `Recent conversation context:\n${recentContext.map((c, i) => `${i + 1}. ${c}`).join("\n")}`
      : "Recent conversation context: (none)",
    `Latest spoken segment: "${latestTranscript}"`,
    body.detectedLanguage
      ? `Hinted language: ${body.detectedLanguage}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    if (geminiKey) {
      const parsed = await callGeminiJson<{
        isQuestion?: boolean;
        question?: string;
        language?: string;
        isFollowUp?: boolean;
      }>({
        apiKey: geminiKey,
        temperature: 0,
        maxOutputTokens: 256,
        systemInstruction: systemPrompt,
        parts: [{ text: userContent }],
      });

      return NextResponse.json({
        isQuestion: Boolean(parsed.isQuestion),
        question:
          typeof parsed.question === "string" ? parsed.question.trim() : "",
        language:
          typeof parsed.language === "string" && parsed.language.trim()
            ? parsed.language.trim()
            : body.detectedLanguage || "English",
        isFollowUp: Boolean(parsed.isFollowUp),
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
        temperature: 0,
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
        `OpenAI question detection failed with status ${response.status}.`;
      return NextResponse.json({ error: msg }, { status: response.status });
    }

    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return NextResponse.json(
        { error: "OpenAI returned an empty question detection response." },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(content) as {
      isQuestion?: boolean;
      question?: string;
      language?: string;
      isFollowUp?: boolean;
    };

    return NextResponse.json({
      isQuestion: Boolean(parsed.isQuestion),
      question: typeof parsed.question === "string" ? parsed.question.trim() : "",
      language:
        typeof parsed.language === "string" && parsed.language.trim()
          ? parsed.language.trim()
          : body.detectedLanguage || "English",
      isFollowUp: Boolean(parsed.isFollowUp),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to run question detection.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
