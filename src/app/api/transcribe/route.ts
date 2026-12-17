import { NextRequest, NextResponse } from "next/server";
import { callGeminiJson } from "@/lib/ai/geminiServer";

export const runtime = "nodejs";

interface TranscribeRequest {
  audioBase64?: string;
  mimeType?: string;
}

export async function POST(req: NextRequest) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!geminiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY is not configured on the server. Add it to .env.local to enable live transcription.",
      },
      { status: 503 }
    );
  }

  let body: TranscribeRequest;
  try {
    body = (await req.json()) as TranscribeRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const audioBase64 = body.audioBase64?.trim() ?? "";
  const mimeType = body.mimeType?.trim() || "audio/wav";

  if (!audioBase64) {
    return NextResponse.json(
      { error: "audioBase64 is required." },
      { status: 400 }
    );
  }

  try {
    const result = await callGeminiJson<{
      transcript?: string;
      language?: string;
    }>({
      apiKey: geminiKey,
      temperature: 0,
      maxOutputTokens: 300,
      systemInstruction: `You are an accurate real-time speech-to-text transcriber.
Listen to the audio clip and transcribe the spoken words accurately in their original language/script (support English, Hindi, Gujarati, and other languages).
Rules:
1. If there is only silence, breathing, static, or background noise with no clear speech, return an empty string for "transcript".
2. Do NOT hallucinate or invent words that were not clearly spoken.
3. Detect the primary spoken language name (e.g., "English", "Hindi", "Gujarati").
Respond ONLY with valid JSON: { "transcript": string, "language": string }`,
      parts: [
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
        {
          text: "Transcribe this speech segment and detect the language.",
        },
      ],
    });

    const transcript =
      typeof result.transcript === "string" ? result.transcript.trim() : "";
    const language =
      typeof result.language === "string" && result.language.trim()
        ? result.language.trim()
        : "English";

    return NextResponse.json({
      transcript,
      language,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to transcribe audio segment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
