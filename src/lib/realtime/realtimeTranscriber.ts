import type { TranscriptSegment } from "@/types";

export interface RealtimeTranscriberCallbacks {
  onStatus?: (status: string) => void;
  onDelta?: (segment: TranscriptSegment) => void;
  onFinal?: (segment: TranscriptSegment) => void;
  onError?: (message: string) => void;
}

export interface RealtimeTranscriberSession {
  stop: () => void;
}

export function detectSpokenLanguage(
  text: string,
  explicitLanguage?: string
): string {
  if (explicitLanguage && explicitLanguage.trim()) {
    const code = explicitLanguage.trim().toLowerCase();
    const map: Record<string, string> = {
      en: "English",
      hi: "Hindi",
      gu: "Gujarati",
      es: "Spanish",
      fr: "French",
      de: "German",
    };
    return map[code] ?? explicitLanguage.trim();
  }

  // Script-based detection for Devanagari (Hindi/Marathi) and Gujarati
  if (/[\u0900-\u097F]/.test(text)) return "Hindi";
  if (/[\u0A80-\u0AFF]/.test(text)) return "Gujarati";
  if (/[\u0600-\u06FF]/.test(text)) return "Arabic";
  if (/[\u4E00-\u9FFF]/.test(text)) return "Chinese";
  return "English";
}

export async function startRealtimeTranscription(
  stream: MediaStream,
  callbacks: RealtimeTranscriberCallbacks
): Promise<RealtimeTranscriberSession> {
  const audioTracks = stream.getAudioTracks();
  if (audioTracks.length === 0) {
    throw new Error("No audio track available for real-time transcription.");
  }

  callbacks.onStatus?.("Initializing real-time transcription session...");

  const tokenRes = await fetch("/api/realtime/session", {
    method: "POST",
  });
  const tokenData = (await tokenRes.json().catch(() => null)) as {
    clientSecret?: string;
    error?: string;
  } | null;

  if (!tokenRes.ok || !tokenData?.clientSecret) {
    throw new Error(
      tokenData?.error ||
        `Unable to start transcription session (${tokenRes.status}).`
    );
  }

  const pc = new RTCPeerConnection();
  const dc = pc.createDataChannel("oai-events");

  const seenCompletedIds = new Set<string>();
  const partialByItemId = new Map<string, string>();
  let closed = false;

  const stop = () => {
    if (closed) return;
    closed = true;
    try {
      if (dc.readyState === "open" || dc.readyState === "connecting") {
        dc.close();
      }
    } catch {
      // Ignore data channel close errors
    }
    try {
      pc.close();
    } catch {
      // Ignore peer connection close errors
    }
  };

  dc.onopen = () => {
    callbacks.onStatus?.("Real-time transcription connected.");
  };

  dc.onerror = () => {
    if (!closed) {
      callbacks.onError?.("Real-time transcription data channel error.");
    }
  };

  dc.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data as string) as {
        type?: string;
        item_id?: string;
        delta?: string;
        transcript?: string;
        language?: string;
        error?: { message?: string };
      };

      if (msg.type === "error") {
        callbacks.onError?.(
          msg.error?.message || "OpenAI Realtime transcription error."
        );
        return;
      }

      const itemId = msg.item_id;
      if (!itemId) return;

      if (
        msg.type === "conversation.item.input_audio_transcription.delta" &&
        typeof msg.delta === "string"
      ) {
        if (seenCompletedIds.has(itemId)) return;
        const accumulated = (partialByItemId.get(itemId) ?? "") + msg.delta;
        partialByItemId.set(itemId, accumulated);
        const trimmed = accumulated.trim();
        if (!trimmed) return;

        callbacks.onDelta?.({
          id: itemId,
          text: trimmed,
          timestamp: new Date().toLocaleTimeString(),
          language: detectSpokenLanguage(trimmed, msg.language),
          isFinal: false,
        });
      }

      if (
        msg.type === "conversation.item.input_audio_transcription.completed" &&
        typeof msg.transcript === "string"
      ) {
        if (seenCompletedIds.has(itemId)) return;
        seenCompletedIds.add(itemId);
        partialByItemId.delete(itemId);

        const finalText = msg.transcript.trim();
        if (!finalText) return;

        callbacks.onFinal?.({
          id: itemId,
          text: finalText,
          timestamp: new Date().toLocaleTimeString(),
          language: detectSpokenLanguage(finalText, msg.language),
          isFinal: true,
        });
      }
    } catch {
      // Ignore malformed event payloads
    }
  };

  audioTracks.forEach((track) => {
    pc.addTrack(track, stream);
  });

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  const sdpRes = await fetch(
    "https://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview",
    {
      method: "POST",
      body: offer.sdp,
      headers: {
        Authorization: `Bearer ${tokenData.clientSecret}`,
        "Content-Type": "application/sdp",
      },
    }
  );

  if (!sdpRes.ok) {
    stop();
    const errText = await sdpRes.text().catch(() => "");
    throw new Error(
      `OpenAI WebRTC handshake failed (${sdpRes.status}): ${errText || "Unable to connect."}`
    );
  }

  const answerSdp = await sdpRes.text();
  await pc.setRemoteDescription({
    type: "answer",
    sdp: answerSdp,
  });

  return { stop };
}
