// Typed client for the Kahawa FastAPI backend (proxied through next.config.ts on localhost, so it works offline).
// Field names follow the Luganda MVP backend: text_local / reply_local / confirm_local + lang ("lg" | "en").

export type Lang = "lg" | "en";
export type Source = "lexicon" | "lexicon_fuzzy" | "llm" | "registry" | "none" | null;
export type Severity = "low" | "medium" | "high" | "unknown";

export type EvidenceSpan = { field: string; value: string; text: string; start: number; end: number; fuzzy_score?: number };

export type AsrInfo = {
  transcript?: string; asr_ok?: boolean; input?: "audio" | "typed" | string; error?: string;
  avg_logprob?: number; no_speech_prob?: number; duration_s?: number; asr_model?: string;
  lang?: string; speech_lang?: string; p_en?: number | null; lang_switched?: boolean; lang_ok?: boolean; phone_line?: boolean;
};

export type Report = {
  id: string;
  created_at: string;
  obs_date: string | null;
  village: string | null;
  crop: string | null;
  problem: string | null;
  symptom_tags: string[] | null;
  transcript: string;
  transcript_norm: string | null;
  evidence_spans: EvidenceSpan[] | null;
  source: Record<string, Source> | null;
  asr: AsrInfo | null;
  confidence: "high" | "low" | null;
  failsafe: boolean;
  reason: string | null;
  status: "needs_officer" | "auto_answered" | "answered" | string;
  answer_id: string | null;
  synthetic: boolean;
  input: "audio" | "typed" | "seed" | string | null;
  confirmation: "pending" | "yes" | "no" | null;
  lang: Lang | string | null;
  priority: "high" | "normal" | string | null;
  severity: Severity | null;
  severity_why: string[] | null;
  label_problem: string | null;
  label_severity: string | null;
  label_basis: "phone" | "visit" | string | null;
  labelled_at: string | null;
  call_id: string | null;
  transcript_corrected: string | null;
  has_audio: boolean | number | null;
  visual_aid: string | null; // problem of the Visual Aid sent after the answer SMS (null = none)
};

export type Answer = {
  id: string;
  problem: string;
  kind: "advice" | "warning" | string;
  status: "approved" | "draft" | string;
  lang: Lang | string | null;
  text_local: string;
  text_en: string;
  steps_local?: string[] | null;
  steps_en?: string[] | null;
  source: string | null;
  edited: boolean;
  updated_at: string | null;
};

export type Pattern = { problem: string; village: string; week: string; count: number; report_ids: string[]; label: string };
export type Farmer = { farmer_id: string; name: string; village: string };
export type Sms = {
  id: number; farmer_id: string; created_at: string; kind: string; text_local: string; text_en: string;
  lang: Lang | string | null; report_id: string | null;
  channel?: "sms" | "visual_aid" | string | null; media?: string | null; // Visual Aid: media = problem
};

/** Picture guides (app/data/visual_aids/manifest.json). Sent only for approved answers + status "ready". */
export type VisualAid = {
  problem: string | null; answer_id: string | null; status: "ready" | "waiting" | "blocked" | string; answer_status: string | null;
  issues: string[]; steps: string[]; lang: string | null; sent: boolean; url: string | null; thumb_url: string | null;
};
export const visualAidUrl = (problem: string, variant: "full" | "thumb" = "full") => `/api/visual-aids/${encodeURIComponent(problem)}/${variant}.jpg`;

/** One step of the simulated call, decided by the server (app/callflow.py). */
export type CallOption = { key: string; value: string; lg: string; en: string };
export type CallView = {
  call_id: string;
  step: "consent" | "lang" | "phone_type" | "record" | "confirm" | "trees" | "since" | "done" | "refused" | string;
  lang: Lang | null;
  prompt: { lg: string | null; en: string | null };
  options: CallOption[];
  audio_url: string | null;
  report_id: string | null;
  first_call?: boolean;
  invalid?: { lg: string; en: string };
  severity?: unknown;
};

export type CallResult = {
  report_id: string;
  call_id?: string;
  lang?: Lang | string;
  transcript_norm?: string;
  fields?: { crop: string | null; problem: string | null; symptom_tags: string[]; location: string | null; date: string | null };
  evidence_spans?: EvidenceSpan[];
  asr?: AsrInfo;
  failsafe: boolean;
  confidence?: string;
  reason?: string;
  answer_id?: string | null;
  reply_local: string | null;
  reply_en: string | null;
  status?: string;
  priority?: string;
  severity?: string;
  needs_confirmation?: boolean;
  confirmation?: "pending" | "yes" | "no" | null;
  confirm_local?: string;
  confirm_en?: string;
  next?: CallView | null;
};

export type StackItem = { id: string; farm: string; village: string | null; eligible: boolean; reason: string; evidence: string[]; created_at: string };
export type Stack = { problem: string; farms: number; eligible: number; items: StackItem[]; approved_answer_id: string | null };

export type DatasetGroup = {
  source: string; lang: string; clips: number; seconds: number; hours: number; corrected: number; labelled: number;
  machine_transcript: number; speakers: number; split: { train: number; dev: number; test: number };
};
export type DatasetStats = {
  total: { clips: number; seconds: number; hours: number; corrected: number; labelled: number; speakers: number };
  groups: DatasetGroup[]; typed_reports_without_audio: number; note: string;
};

export type Escalation = { report_id: string; markdown: string; audio_url: string | null; [k: string]: unknown };

/** Presenter clip buttons: written by scripts/check_demo_lg.py (measured with the real offline ASR). */
export type DemoClip = {
  role: string; id: string; eval_id: string; title: string; file: string; text: string;
  expect: string[] | string; clean: string; phone_line: string | null; runs: number;
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, cache: "no-store" };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers = { "Content-Type": "application/json" }; init.body = JSON.stringify(body); }
  let r: Response;
  try { r = await fetch(path, init); }
  catch { throw new ApiError("The Kahawa server is not reachable. Is the backend running on port 8000?", 0); }
  let data: unknown = null;
  try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) {
    const d = (data as { detail?: unknown } | null)?.detail;
    throw new ApiError(typeof d === "string" ? d : d ? JSON.stringify(d) : `Request failed (${r.status})`, r.status);
  }
  return data as T;
}

const enc = encodeURIComponent;
export const api = {
  farmers: () => call<Farmer[]>("GET", "/api/farmers"),
  // call flow
  callStart: (fid: string) => call<CallView>("POST", "/api/call/start", { farmer_id: fid }),
  callKey: (callId: string, step: string, key: string) => call<CallView>("POST", "/api/call/key", { call_id: callId, step, key }),
  report: (fd: FormData) => call<CallResult>("POST", "/api/call/report", fd),
  confirm: (rid: string, yes: boolean) => call<Partial<CallResult>>("POST", `/api/reports/${enc(rid)}/confirm`, { yes }),
  sms: (fid: string) => call<Sms[]>("GET", `/api/sms/${enc(fid)}`),
  clips: async (): Promise<DemoClip[]> => {
    try { const r = await fetch("/data/demo_audio/lg/clips.json", { cache: "no-store" }); return r.ok ? ((await r.json()).clips ?? []) : []; }
    catch { return []; }
  },
  // officer
  reports: () => call<Report[]>("GET", "/api/reports"),
  patterns: () => call<Pattern[]>("GET", "/api/patterns"),
  answers: () => call<Answer[]>("GET", "/api/answers"),
  stacks: () => call<Stack[]>("GET", "/api/stacks"),
  sendStack: (answerId: string, reportIds: string[]) =>
    call<{ sent_farmers: number; report_ids: string[]; skipped: { id: string; reason: string }[] }>("POST", "/api/stacks/send", { answer_id: answerId, report_ids: reportIds }),
  editAnswer: (id: string, body: Partial<Pick<Answer, "text_local" | "text_en" | "status">>) => call<Answer>("PUT", `/api/answers/${enc(id)}`, body),
  release: (rid: string, answerId: string) => call<{ ok: boolean }>("POST", `/api/reports/${enc(rid)}/release`, { answer_id: answerId }),
  warn: (problem: string, village: string, answerId: string) => call<{ ok: boolean; sent: number }>("POST", "/api/warnings", { problem, village, answer_id: answerId }),
  escalation: (rid: string) => call<Escalation>("GET", `/api/reports/${enc(rid)}/escalation`),
  correctTranscript: (callId: string, text: string) => call<{ ok: boolean }>("PUT", `/api/calls/${enc(callId)}/transcript`, { text }),
  label: (rid: string, body: { problem: string; severity: string | null; label_basis: string }) => call<{ ok: boolean }>("PUT", `/api/reports/${enc(rid)}/label`, body),
  datasetStats: () => call<DatasetStats>("GET", "/api/dataset/stats"),
  visualAids: () => call<VisualAid[]>("GET", "/api/visual-aids"),
  reset: () => call<{ ok: boolean }>("POST", "/api/admin/reset", {}),
};

// Exact fail-safe wording sent by the backend (app/pipeline.py FAILSAFE_LOCAL). Luganda is a DRAFT (native check pending).
export const FAILSAFE: Record<Lang, string> = {
  lg: "Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu.",
  en: "No checked answer yet. The officer will call you.",
};
