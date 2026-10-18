// Typed client for the Field Voice FastAPI backend (proxied through next.config.ts on localhost).

export type Source = "lexicon" | "lexicon_fuzzy" | "llm" | "registry" | null;

export type EvidenceSpan = { field: string; value: string; text: string; start: number; end: number };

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
  asr: Record<string, unknown> | null;
  confidence: "high" | "low" | null;
  failsafe: boolean;
  reason: string | null;
  status: "needs_officer" | "auto_answered" | "answered" | string;
  answer_id: string | null;
  synthetic: boolean;
  input: "audio" | "typed" | "seed" | string | null;
  confirmation: "pending" | "yes" | "no" | null;
};

export type Answer = {
  id: string;
  problem: string;
  kind: "advice" | "warning" | string;
  status: "approved" | "draft" | string;
  text_sw: string;
  text_en: string;
  source: string | null;
  edited: boolean;
  updated_at: string | null;
};

export type Pattern = { problem: string; village: string; week: string; count: number; report_ids: string[]; label: string };
export type Farmer = { farmer_id: string; name: string; village: string };
export type Sms = { id: number; farmer_id: string; created_at: string; kind: string; text_sw: string; text_en: string; report_id: string | null };

export type CallResult = {
  report_id: string;
  transcript_norm?: string;
  fields?: { crop: string | null; problem: string | null; symptom_tags: string[]; location: string | null; date: string | null };
  evidence_spans?: EvidenceSpan[];
  asr?: { transcript?: string; asr_ok?: boolean; input?: string };
  failsafe: boolean;
  confidence?: string;
  reason?: string;
  answer_id?: string | null;
  reply_sw: string | null;
  reply_en: string | null;
  needs_confirmation?: boolean;
  confirmation?: "pending" | "yes" | "no" | null;
  confirm_sw?: string;
  confirm_en?: string;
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

export const api = {
  farmers: () => call<Farmer[]>("GET", "/api/farmers"),
  callStatus: (fid: string) => call<{ consented: boolean; village: string }>("GET", `/api/call/status/${encodeURIComponent(fid)}`),
  consent: (fid: string) => call<{ ok: boolean }>("POST", "/api/call/consent", { farmer_id: fid }),
  report: (fd: FormData) => call<CallResult>("POST", "/api/call/report", fd),
  confirm: (rid: string, yes: boolean) => call<Partial<CallResult>>("POST", `/api/reports/${encodeURIComponent(rid)}/confirm`, { yes }),
  sms: (fid: string) => call<Sms[]>("GET", `/api/sms/${encodeURIComponent(fid)}`),
  reports: () => call<Report[]>("GET", "/api/reports"),
  patterns: () => call<Pattern[]>("GET", "/api/patterns"),
  answers: () => call<Answer[]>("GET", "/api/answers"),
  editAnswer: (id: string, body: Partial<Pick<Answer, "text_sw" | "text_en" | "status">>) => call<Answer>("PUT", `/api/answers/${encodeURIComponent(id)}`, body),
  release: (rid: string, answerId: string) => call<{ ok: boolean }>("POST", `/api/reports/${encodeURIComponent(rid)}/release`, { answer_id: answerId }),
  warn: (problem: string, village: string, answerId: string) => call<{ ok: boolean; sent: number }>("POST", "/api/warnings", { problem, village, answer_id: answerId }),
  reset: () => call<{ ok: boolean }>("POST", "/api/admin/reset", {}),
};

// Exact fail-safe wording (CLAUDE.md). Shown to the officer as "what the farmer was told".
export const FAILSAFE_SW = "Hakuna jibu lililothibitishwa bado. Afisa atakupigia.";
export const FAILSAFE_EN = "No checked answer yet. The officer will call you.";
