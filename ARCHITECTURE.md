# AI Interview Assistant — Project Architecture

## 1. Overview
A real-time, browser-based AI Interview Assistant built with Next.js (App Router), TypeScript, Tailwind CSS, OpenAI API, and Supabase. The application captures permitted audio exclusively via:
1. **Laptop Microphone** (`navigator.mediaDevices.getUserMedia`)
2. **Browser Tab Audio Sharing** (`navigator.mediaDevices.getDisplayMedia`)

> **Strict Exclusion:** Audio file upload is NOT supported and must never be implemented.

## 2. Directory Structure

```text
src/
├── app/
│   ├── layout.tsx              # Root layout with dark charcoal theme & AppShell
│   ├── globals.css             # Tailwind v4 theme tokens & custom scrollbar
│   ├── page.tsx                # Dashboard
│   ├── workspace/page.tsx      # Live Interview Workspace
│   ├── profile/page.tsx        # Candidate Profile Editor
│   ├── history/page.tsx        # Interview History
│   ├── settings/page.tsx       # Privacy, Consent & Preferences
│   └── api/                    # (Future phases) Server-side OpenAI & Supabase routes
├── components/
│   ├── layout/
│   │   ├── AppShell.tsx        # Responsive sidebar + top bar shell
│   │   └── Sidebar.tsx         # Navigation links & privacy indicator
│   ├── dashboard/
│   │   └── DashboardView.tsx   # Overview metrics, capture launchers & recent sessions
│   └── workspace/
│       └── WorkspaceView.tsx   # Audio status, live transcript, question & answer panels
├── types/
│   └── index.ts                # Core TypeScript domain models
└── lib/                        # (Future phases) Audio capture, STT, QA & DB utilities
```

## 3. Security & Privacy Architecture
- **Server-Side Secrets:** OpenAI API keys and Supabase service keys remain strictly in Next.js Route Handlers (`src/app/api/*`).
- **No Raw Audio Persistence:** Audio chunks are processed in memory and streamed/transcribed transiently; raw audio files are never stored by default.
- **Explicit Consent & Indicators:** Clear active recording/sharing indicators in both the Workspace and Top Bar.

## 4. Phased Delivery Plan
- **Phase 1:** Project inspection, architecture, dark SaaS Dashboard UI + all 5 page shells, browser QA.
- **Phase 2:** Microphone capture (Web Audio API + MediaRecorder + permission/error handling) & browser QA.
- **Phase 3:** Browser tab audio sharing (`getDisplayMedia`, capability detection, safe stop) & browser QA.
- **Phase 4:** OpenAI Speech-to-Text integration, chunking, deduplication, language detection.
- **Phase 5:** Interview question detection (including implicit questions & follow-ups).
- **Phase 6:** AI Answer Generation (2–4 sentences, candidate profile context, multi-language).
- **Phase 7:** Supabase persistence (Candidate Profile & Interview History) + full E2E browser QA.
