"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Mic,
  MicOff,
  MonitorSpeaker,
  Square,
  Copy,
  Check,
  Sparkles,
  MessageSquareText,
  HelpCircle,
  ShieldCheck,
  Radio,
  Languages,
  AlertTriangle,
} from "lucide-react";
import type {
  AudioConnectionStatus,
  AudioSourceMode,
  DetectedQuestion,
  SuggestedAnswer,
  TranscriptSegment,
} from "@/types";
import {
  isMicrophoneSupported,
  mapMicrophoneError,
  startMicrophoneCapture,
  type MicrophoneSession,
} from "@/lib/audio/microphoneCapture";
import {
  isTabAudioSupported,
  mapTabAudioError,
  startTabAudioCapture,
  type TabAudioSession,
} from "@/lib/audio/tabAudioCapture";
import {
  startSpeechSegmenter,
  type SpeechSegmenterSession,
} from "@/lib/audio/speechSegmenter";
import { transcribeSpeechSegment } from "@/lib/ai/transcriber";
import { detectSpokenQuestion } from "@/lib/ai/questionDetector";
import { generateSuggestedAnswer } from "@/lib/ai/answerGenerator";

const emptySubscribe = () => () => {};

export function VoiceAssistant() {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [sourceMode, setSourceMode] = useState<AudioSourceMode>("none");
  const [connectionStatus, setConnectionStatus] =
    useState<AudioConnectionStatus>("idle");
  const [detectedLanguage, setDetectedLanguage] = useState<string>("Auto-detect");
  const [transcripts, setTranscripts] = useState<TranscriptSegment[]>([]);
  const [detectedQuestion, setDetectedQuestion] =
    useState<DetectedQuestion | null>(null);
  const [isDetectingQuestion, setIsDetectingQuestion] = useState(false);
  const [suggestedAnswer, setSuggestedAnswer] =
    useState<SuggestedAnswer | null>(null);
  const [isGeneratingAnswer, setIsGeneratingAnswer] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [chunkCount, setChunkCount] = useState(0);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const micSessionRef = useRef<MicrophoneSession | null>(null);
  const tabSessionRef = useRef<TabAudioSession | null>(null);
  const segmenterRef = useRef<SpeechSegmenterSession | null>(null);
  const finalContextRef = useRef<string[]>([]);
  const lastTranscriptTextRef = useRef<string>("");
  const lastQuestionTextRef = useRef<string>("");

  useEffect(() => {
    return () => {
      if (segmenterRef.current) {
        void segmenterRef.current.stop();
        segmenterRef.current = null;
      }
      if (micSessionRef.current) {
        void micSessionRef.current.stop();
        micSessionRef.current = null;
      }
      if (tabSessionRef.current) {
        void tabSessionRef.current.stop();
        tabSessionRef.current = null;
      }
    };
  }, []);

  if (!isClient) {
    return null;
  }

  const isMicActive = sourceMode === "microphone" && connectionStatus === "active";
  const isTabActive = sourceMode === "tab" && connectionStatus === "active";
  const isRequesting = connectionStatus === "requesting";

  const upsertTranscript = (segment: TranscriptSegment) => {
    if (segment.language) {
      setDetectedLanguage(segment.language);
    }
    setTranscripts((prev) => {
      const idx = prev.findIndex((item) => item.id === segment.id);
      if (idx === -1) {
        return [...prev, segment];
      }
      if (prev[idx].isFinal && !segment.isFinal) {
        return prev;
      }
      const next = [...prev];
      next[idx] = segment;
      return next;
    });
  };

  const handleFinalTranscript = async (segment: TranscriptSegment) => {
    upsertTranscript(segment);

    const recentContext = [...finalContextRef.current];
    finalContextRef.current = [...recentContext, segment.text].slice(-5);

    setIsDetectingQuestion(true);
    try {
      const detected = await detectSpokenQuestion({
        latestTranscript: segment.text,
        recentContext,
        detectedLanguage: segment.language,
      });

      if (
        detected &&
        detected.text.toLowerCase() !== lastQuestionTextRef.current.toLowerCase()
      ) {
        lastQuestionTextRef.current = detected.text;
        setDetectedQuestion(detected);
        setDetectedLanguage(detected.language);

        setIsGeneratingAnswer(true);
        try {
          const answer = await generateSuggestedAnswer({
            questionId: detected.id,
            question: detected.text,
            language: detected.language,
            recentContext,
          });
          setSuggestedAnswer(answer);
        } catch (ansErr) {
          const ansMsg =
            ansErr instanceof Error
              ? ansErr.message
              : "Failed to generate AI answer.";
          setErrorMessage(ansMsg);
        } finally {
          setIsGeneratingAnswer(false);
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Question detection error.";
      setErrorMessage(msg);
    } finally {
      setIsDetectingQuestion(false);
    }
  };

  const attachTranscription = async (stream: MediaStream) => {
    if (segmenterRef.current) {
      await segmenterRef.current.stop();
      segmenterRef.current = null;
    }

    const segmenter = startSpeechSegmenter(stream, {
      onSpeechStateChange: (speaking) => setIsSpeaking(speaking),
      onSegment: (payload) => {
        void (async () => {
          setIsTranscribing(true);
          try {
            const segment = await transcribeSpeechSegment(payload);
            if (!segment) return;
            if (
              segment.text.toLowerCase() ===
              lastTranscriptTextRef.current.toLowerCase()
            ) {
              return;
            }
            lastTranscriptTextRef.current = segment.text;
            await handleFinalTranscript(segment);
          } catch (err) {
            const message =
              err instanceof Error
                ? err.message
                : "Speech transcription failed.";
            setErrorMessage(message);
          } finally {
            setIsTranscribing(false);
          }
        })();
      },
    });

    segmenterRef.current = segmenter;
    setStatusMessage("Live voice assistant active. Listening for speech...");
  };

  const stopMicrophone = async () => {
    if (segmenterRef.current) {
      await segmenterRef.current.stop();
      segmenterRef.current = null;
    }
    if (micSessionRef.current) {
      await micSessionRef.current.stop();
      micSessionRef.current = null;
    }
    setSourceMode("none");
    setConnectionStatus("idle");
    setIsSpeaking(false);
    setAudioLevel(0);
    setStatusMessage("Microphone stopped. Temporary audio buffers cleared.");
  };

  const handleToggleMic = async () => {
    setErrorMessage(null);

    if (isMicActive) {
      await stopMicrophone();
      return;
    }

    if (!isMicrophoneSupported()) {
      setConnectionStatus("unsupported");
      setErrorMessage(
        "Microphone capture is not supported in this browser or requires HTTPS/localhost."
      );
      return;
    }

    setConnectionStatus("requesting");
    setSourceMode("microphone");
    setChunkCount(0);
    setStatusMessage("Requesting microphone permission...");

    try {
      const session = await startMicrophoneCapture({
        onLevel: (level) => setAudioLevel(level),
        onChunk: (meta) => {
          setChunkCount((prev) => prev + 1);
          setStatusMessage(
            `Listening via microphone (${meta.mimeType}) · Latest chunk ${Math.round(
              meta.sizeBytes / 1024
            )} KB processed & cleared at ${meta.timestamp}`
          );
        },
        onEnded: () => {
          if (segmenterRef.current) {
            void segmenterRef.current.stop();
            segmenterRef.current = null;
          }
          micSessionRef.current = null;
          setSourceMode("none");
          setConnectionStatus("idle");
          setIsSpeaking(false);
          setAudioLevel(0);
          setStatusMessage("Microphone stream ended.");
        },
        onError: (msg) => {
          setErrorMessage(msg);
          setConnectionStatus("error");
        },
      });

      micSessionRef.current = session;
      setConnectionStatus("active");
      setStatusMessage(
        `Microphone connected (${session.mimeType}). Connecting transcription...`
      );
      await attachTranscription(session.stream);
    } catch (err) {
      micSessionRef.current = null;
      setSourceMode("none");
      setConnectionStatus("error");
      setAudioLevel(0);
      setStatusMessage(null);
      setErrorMessage(mapMicrophoneError(err));
    }
  };

  const stopTabAudio = async () => {
    if (segmenterRef.current) {
      await segmenterRef.current.stop();
      segmenterRef.current = null;
    }
    if (tabSessionRef.current) {
      await tabSessionRef.current.stop();
      tabSessionRef.current = null;
    }
    setSourceMode("none");
    setConnectionStatus("idle");
    setIsSpeaking(false);
    setAudioLevel(0);
    setStatusMessage("Browser tab audio stopped. Temporary audio buffers cleared.");
  };

  const handleToggleTabAudio = async () => {
    setErrorMessage(null);

    if (isTabActive) {
      await stopTabAudio();
      return;
    }

    if (!isTabAudioSupported()) {
      setConnectionStatus("unsupported");
      setErrorMessage(
        "Browser tab audio sharing (getDisplayMedia) is not supported in this browser."
      );
      return;
    }

    setConnectionStatus("requesting");
    setSourceMode("tab");
    setChunkCount(0);
    setStatusMessage(
      'Select a browser tab and enable "Share tab audio" in the browser dialog...'
    );

    try {
      const session = await startTabAudioCapture({
        onLevel: (level) => setAudioLevel(level),
        onChunk: (meta) => {
          setChunkCount((prev) => prev + 1);
          setStatusMessage(
            `Listening via ${session.label} (${meta.mimeType}) · Latest chunk ${Math.round(
              meta.sizeBytes / 1024
            )} KB processed & cleared at ${meta.timestamp}`
          );
        },
        onEnded: () => {
          if (segmenterRef.current) {
            void segmenterRef.current.stop();
            segmenterRef.current = null;
          }
          tabSessionRef.current = null;
          setSourceMode("none");
          setConnectionStatus("idle");
          setIsSpeaking(false);
          setAudioLevel(0);
          setStatusMessage("Browser tab audio sharing ended.");
        },
        onError: (msg) => {
          setErrorMessage(msg);
          setConnectionStatus("error");
        },
      });

      tabSessionRef.current = session;
      setConnectionStatus("active");
      setStatusMessage(
        `Browser tab audio connected (${session.label}). Connecting transcription...`
      );
      await attachTranscription(session.stream);
    } catch (err) {
      tabSessionRef.current = null;
      setSourceMode("none");
      setConnectionStatus("error");
      setAudioLevel(0);
      setStatusMessage(null);
      setErrorMessage(mapTabAudioError(err));
    }
  };

  const handleCopyAnswer = async () => {
    if (!suggestedAnswer?.text) return;
    try {
      await navigator.clipboard.writeText(suggestedAnswer.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const statusLabel = (() => {
    if (connectionStatus === "active" && sourceMode === "microphone") {
      return "Recording: Microphone Active";
    }
    if (connectionStatus === "active" && sourceMode === "tab") {
      return "Sharing: Browser Tab Audio Active";
    }
    if (connectionStatus === "requesting") return "Requesting Permission...";
    if (connectionStatus === "error") return "Connection Error";
    if (connectionStatus === "unsupported") return "Unsupported Browser Audio";
    return "Disconnected (Idle)";
  })();

  return (
    <div className="min-h-screen bg-[#0f1115] text-gray-100">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        {/* Minimal Header */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#252a36] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-sm shadow-indigo-500/20">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-gray-100">
                AI Live Voice Assistant
              </h1>
              <p className="text-xs text-gray-400">
                Permitted live voice listening · Real-time question detection · Concise AI answers
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-[#272c38] bg-[#161920] px-3 py-1.5 text-xs text-gray-300 self-start sm:self-auto">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>No audio saved · Ephemeral processing</span>
          </div>
        </header>

        {/* Controls & Audio Connection Status */}
        <section className="rounded-2xl border border-[#272c38] bg-[#161920] p-4 sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            {/* Audio Connection Status */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                  connectionStatus === "active"
                    ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                    : connectionStatus === "error" ||
                        connectionStatus === "unsupported"
                      ? "border-rose-500/35 bg-rose-500/12 text-rose-300"
                      : "border-[#2b3140] bg-[#1b1f28] text-gray-300"
                }`}
              >
                <Radio
                  className={`h-3.5 w-3.5 ${
                    connectionStatus === "active"
                      ? "text-emerald-400"
                      : connectionStatus === "error" ||
                          connectionStatus === "unsupported"
                        ? "text-rose-400"
                        : "text-gray-500"
                  }`}
                />
                <span>Status: {statusLabel}</span>
              </div>

              <div className="inline-flex items-center gap-2 rounded-xl border border-[#2b3140] bg-[#1b1f28] px-3 py-2 text-xs text-gray-300">
                <Languages className="h-3.5 w-3.5 text-violet-400" />
                <span>Language: {detectedLanguage}</span>
              </div>

              {(isMicActive || isTabActive) && (
                <div className="inline-flex items-center gap-2 rounded-xl border border-[#2b3140] bg-[#1b1f28] px-3 py-2 text-xs text-gray-300">
                  <span className="text-gray-400">Input:</span>
                  <div
                    className="h-2 w-20 overflow-hidden rounded-full bg-[#11141a]"
                    aria-label="Audio input level"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-[width] duration-75"
                      style={{ width: `${audioLevel}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-gray-400 tabular-nums">
                    {chunkCount} chunks
                  </span>
                </div>
              )}
            </div>

            {/* Start / Stop Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isRequesting || isTabActive}
                onClick={() => void handleToggleMic()}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  isMicActive
                    ? "bg-rose-600 text-white hover:bg-rose-500"
                    : "bg-indigo-600 text-white hover:bg-indigo-500"
                }`}
              >
                {isMicActive ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    <span>Stop Microphone</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>
                      {isRequesting && sourceMode === "microphone"
                        ? "Requesting..."
                        : "Start Microphone"}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isRequesting || isMicActive}
                onClick={() => void handleToggleTabAudio()}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  isTabActive
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                    : "border-blue-500/30 bg-blue-500/12 text-blue-300 hover:bg-blue-500/20"
                }`}
              >
                {isTabActive ? (
                  <>
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop Browser Audio</span>
                  </>
                ) : (
                  <>
                    <MonitorSpeaker className="h-3.5 w-3.5" />
                    <span>
                      {isRequesting && sourceMode === "tab"
                        ? "Requesting..."
                        : "Start Browser Audio"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && !errorMessage && (
            <p className="mt-3 rounded-xl border border-indigo-500/25 bg-indigo-500/10 px-3.5 py-2 text-xs text-indigo-200">
              {statusMessage}
            </p>
          )}
        </section>

        {/* Primary Area: AI Suggested Answer (High Visibility) */}
        <section className="rounded-2xl border border-indigo-500/35 bg-gradient-to-b from-[#191d28] to-[#161920] p-5 sm:p-6 shadow-lg shadow-black/25">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-gray-100">
                  AI Suggested Answer
                </h2>
                <p className="text-xs text-gray-400">
                  Concise 2–4 sentence response in the detected language
                </p>
              </div>
            </div>

              <div className="flex items-center gap-2">
                {isGeneratingAnswer && (
                  <span className="rounded-full border border-indigo-500/35 bg-indigo-500/12 px-2.5 py-1 text-[11px] font-medium text-indigo-300">
                    Generating...
                  </span>
                )}
                {!isGeneratingAnswer && suggestedAnswer?.needsVerification && (
                  <span className="rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-1 text-[11px] font-medium text-amber-300">
                    Needs verification
                  </span>
                )}
                <button
                  type="button"
                  disabled={!suggestedAnswer?.text}
                  onClick={handleCopyAnswer}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2f3646] bg-[#1d222d] px-3.5 py-2 text-xs font-medium text-gray-200 hover:bg-[#252b39] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Answer</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#2b3242] bg-[#11141a] p-5 min-h-[140px] flex items-center">
              {suggestedAnswer ? (
                <div className="space-y-2 w-full">
                  <p className="text-base sm:text-lg leading-relaxed text-gray-100">
                    {suggestedAnswer.text}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {suggestedAnswer.language} · Generated at {suggestedAnswer.createdAt}
                  </p>
                </div>
              ) : (
                <p className="text-base sm:text-lg leading-relaxed text-gray-400">
                  AI-suggested answers (2–4 sentences) will appear here automatically
                  when a question is detected.
                </p>
              )}
            </div>
        </section>

        {/* Secondary Panels: Detected Question & Live Transcription */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Detected Question */}
          <section className="rounded-2xl border border-[#272c38] bg-[#161920] p-5 lg:col-span-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-semibold text-gray-100">
                  Detected Question
                </h2>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                  isDetectingQuestion
                    ? "border-indigo-500/35 bg-indigo-500/12 text-indigo-300"
                    : detectedQuestion
                      ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                      : "border-[#2d3342] bg-[#1c202a] text-gray-400"
                }`}
              >
                {isDetectingQuestion
                  ? "Analyzing..."
                  : detectedQuestion
                    ? detectedQuestion.isFollowUp
                      ? `Follow-up · ${detectedQuestion.language}`
                      : `Detected · ${detectedQuestion.language}`
                    : "Waiting"}
              </span>
            </div>

            <div className="rounded-xl border border-[#242936] bg-[#11141a] p-4 min-h-[180px] flex items-center">
              {detectedQuestion ? (
                <div className="space-y-2 w-full">
                  <p className="text-base font-medium leading-relaxed text-gray-100">
                    {detectedQuestion.text}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    Detected at {detectedQuestion.detectedAt}
                  </p>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-gray-400">
                  No question detected yet. Complete spoken questions (with or without
                  explicit question phrasing) will appear here.
                </p>
              )}
            </div>
          </section>

          {/* Live Transcription */}
          <section className="rounded-2xl border border-[#272c38] bg-[#161920] p-5 lg:col-span-7">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <MessageSquareText className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-gray-100">
                  Live Transcription
                </h2>
              </div>
              <span className="text-[11px] text-gray-500">
                {isSpeaking
                  ? "Speech detected..."
                  : isTranscribing
                    ? "Transcribing..."
                    : "Progressive speech-to-text"}
              </span>
            </div>

            <div className="rounded-xl border border-[#242936] bg-[#11141a] p-4 min-h-[180px] max-h-[300px] overflow-y-auto space-y-2.5">
              {transcripts.length === 0 ? (
                <p className="text-xs leading-relaxed text-gray-500">
                  Start Microphone or Browser Audio to stream live speech transcription
                  here. Temporary audio buffers are cleared immediately after processing.
                </p>
              ) : (
                transcripts.map((seg) => (
                  <div
                    key={seg.id}
                    className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                      seg.isFinal
                        ? "border-[#272c38] bg-[#161920] text-gray-100"
                        : "border-indigo-500/25 bg-indigo-500/8 text-indigo-200"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between text-[10px] text-gray-500">
                      <span>
                        {seg.language || "Auto"} · {seg.timestamp}
                      </span>
                      <span>{seg.isFinal ? "Final" : "Listening..."}</span>
                    </div>
                    <p>{seg.text}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
