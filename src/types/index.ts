export type AudioSourceMode = "none" | "microphone" | "tab";

export type AudioConnectionStatus =
  | "idle"
  | "requesting"
  | "active"
  | "error"
  | "unsupported";

export interface TranscriptSegment {
  id: string;
  text: string;
  timestamp: string;
  language?: string;
  isFinal: boolean;
}

export interface DetectedQuestion {
  id: string;
  text: string;
  language: string;
  detectedAt: string;
  isFollowUp?: boolean;
}

export interface SuggestedAnswer {
  id: string;
  questionId: string;
  text: string;
  language: string;
  needsVerification?: boolean;
  createdAt: string;
}
