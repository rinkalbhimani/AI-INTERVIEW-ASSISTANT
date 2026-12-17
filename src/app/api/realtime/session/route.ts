import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "OPENAI_API_KEY is not configured on the server. Add it to .env.local to enable real-time transcription.",
      },
      { status: 503 }
    );
  }

  try {
    const response = await fetch(
      "https://api.openai.com/v1/realtime/sessions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-realtime-preview",
          modalities: ["text"],
          input_audio_format: "pcm16",
          input_audio_transcription: {
            model: "gpt-4o-mini-transcribe",
          },
          turn_detection: {
            type: "server_vad",
            threshold: 0.5,
            prefix_padding_ms: 300,
            silence_duration_ms: 550,
            create_response: false,
          },
          input_audio_noise_reduction: {
            type: "near_field",
          },
        }),
      }
    );

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const message =
        data?.error?.message ||
        `OpenAI Realtime session failed with status ${response.status}.`;
      return NextResponse.json({ error: message }, { status: response.status });
    }

    const clientSecret = data?.client_secret?.value;
    if (!clientSecret) {
      return NextResponse.json(
        { error: "OpenAI did not return a valid ephemeral client secret." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      clientSecret,
      expiresAt: data?.client_secret?.expires_at ?? null,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to initialize OpenAI Realtime transcription session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
