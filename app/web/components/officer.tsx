"use client";
// Officer dashboard. AI sorts and flags; only the officer releases answers. Village only, never farmer names.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, BookOpen, Check, CheckCircle2, ChevronRight, CircleHelp, ClipboardCopy, Database, Download, Inbox, Layers,
  ImageIcon, Loader2, MapPin, Mic, Pencil, Printer, Radio, Send, ShieldCheck, Sprout, Tag, Users, XCircle,
} from "lucide-react";
import {
  api, FAILSAFE, visualAidUrl, type VisualAid, type Answer, type DatasetStats, type EvidenceSpan, type Farmer, type Pattern, type Report, type Source, type Stack,
} from "@/lib/api";
import { LANG_NAME, ago, duration, isoWeek, problem, PROBLEMS, sourceName } from "@/lib/format";
import { Badge, Bilingual, Button, Card, ProblemName, Segmented, Synthetic, cn, type Tone } from "./ui";
import { useFeedback } from "./feedback";

type Tab = "inbox" | "signals" | "library" | "dataset";
const TABS: Tab[] = ["inbox", "signals", "library", "dataset"];
type Filter = "needs" | "done" | "all";
const isNeeds = (r: Report) => r.status === "needs_officer";

/* ---------- plain-language "why is this here" ---------- */
type Why = { tone: "amber" | "red" | "green" | "blue" | "violet"; icon: typeof AlertTriangle; title: string; detail: string };
function why(r: Report): Why {
  const reason = r.reason || "";
  if (r.confirmation === "no") return { tone: "red", icon: XCircle, title: "Farmer said “no” to our guess", detail: "We asked “Did you say …?” and the farmer pressed 2. The fail-safe was sent. Please call." };
  if (r.confirmation === "pending") return { tone: "blue", icon: CircleHelp, title: "Waiting for the farmer to press 1 or 2", detail: "We asked the farmer to confirm a close word match. If the call ended, nothing was sent yet." };
  if (r.status === "answered") return { tone: "green", icon: CheckCircle2, title: "You sent an answer", detail: "An officer-approved answer was released to this farmer by SMS." };
  if (r.priority === "high" && !r.failsafe) return { tone: "red", icon: AlertTriangle, title: "High priority: interim advice sent, please follow up",
    detail: "This problem is always checked by a person (e.g. coffee wilt disease). The farmer got the approved interim advice; call or visit." };
  if (r.status === "auto_answered") return r.confirmation === "yes"
    ? { tone: "green", icon: CheckCircle2, title: "Answered, farmer confirmed", detail: "Close word match; the farmer pressed 1, then the approved answer was sent." }
    : { tone: "green", icon: CheckCircle2, title: "Answered automatically", detail: "Exact problem words and an approved answer, so it was sent right away." };
  if (/^Speech-to-text failed/i.test(reason)) return { tone: "red", icon: AlertTriangle, title: "Speech-to-text failed", detail: "The voice note could not be turned into text (e.g. the speech model for this language is not installed). The fail-safe was sent. Please listen and call." };
  if (/^Low speech/i.test(reason)) return { tone: "amber", icon: Mic, title: "Audio was unclear", detail: "Speech recognition was not confident. The fail-safe was sent. Please listen and call." };
  if (!r.problem || r.problem === "unknown_other") return { tone: "amber", icon: CircleHelp, title: "Problem not recognised", detail: "No known problem words in the message. The fail-safe was sent. Please call." };
  if (/AI guess/i.test(reason)) return { tone: "violet", icon: CircleHelp, title: "AI guess: please check", detail: "The local AI model suggested the problem but no evidence words were found. Not sent automatically." };
  if (/weak near-match/i.test(reason)) return { tone: "amber", icon: CircleHelp, title: "Unsure word match", detail: "The words were only roughly similar to a known problem. Not sent automatically." };
  if (/No officer-approved/i.test(reason)) return { tone: "amber", icon: BookOpen, title: "No approved answer yet", detail: `We recognised “${problem(r.problem).en}”, but its answer is still a draft. Approve it in the library, then send.` };
  return { tone: "amber", icon: AlertTriangle, title: "Needs your check", detail: "" };
}
const WHY_BOX: Record<Why["tone"], string> = {
  amber: "bg-amber-50 ring-amber-200/80 text-amber-950 [&_svg]:text-amber-600",
  red: "bg-red-50 ring-red-200/80 text-red-950 [&_svg]:text-red-600",
  green: "bg-brand-50 ring-brand-100 text-brand-900 [&_svg]:text-brand-600",
  blue: "bg-sky-50 ring-sky-200/80 text-sky-950 [&_svg]:text-sky-600",
  violet: "bg-violet-50 ring-violet-200/80 text-violet-950 [&_svg]:text-violet-600",
};
const SEV: Record<string, [Tone, string]> = { high: ["red", "Severity: high"], medium: ["amber", "Severity: medium"], low: ["green", "Severity: low"] };

const fcls = (f: string) => { f = f.toLowerCase(); if (f.startsWith("symptom")) return "symptom"; if (f === "village" || f === "location") return "location"; return ["problem", "crop", "date"].includes(f) ? f : "other"; };
function Highlighted({ text, spans }: { text: string; spans: EvidenceSpan[] }) {
  const ok = spans.filter(s => Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= text.length && s.end > s.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out: React.ReactNode[] = []; let pos = 0;
  ok.forEach((s, i) => {
    if (s.start < pos) return;
    out.push(text.slice(pos, s.start));
    out.push(<mark key={i} className={`hl hl-${fcls(s.field)} text-inherit`} title={`${s.field}: ${s.value}`}>{text.slice(s.start, s.end)}</mark>);
    pos = s.end;
  });
  out.push(text.slice(pos));
  return <>{out}</>;
}
function SourceBadge({ s }: { s: Source | undefined }) {
  if (s === "lexicon") return <Badge tone="green">Exact words</Badge>;
  if (s === "lexicon_fuzzy") return <Badge tone="amber">Close word match</Badge>;
  if (s === "llm") return <Badge tone="violet">AI guess</Badge>;
  if (s === "registry") return <Badge tone="blue">Registered village</Badge>;
  return <Badge tone="outline">Not found</Badge>;
}
const INPUT: Record<string, string> = { audio: "Voice note", typed: "Typed", seed: "Seed report" };
const LangBadge = ({ r }: { r: Report }) => { const l = r.lang || r.asr?.lang; return l ? <Badge tone="outline" title="Language the farmer chose on the call">{LANG_NAME[l] || l}</Badge> : null; };
const ReportTags = ({ r, compact = false }: { r: Report; compact?: boolean }) => (
  <>
    {r.priority === "high" && !(compact && why(r).title.startsWith("High priority")) && <Badge tone="red" title="Always checked by the officer (e.g. coffee wilt disease)">High priority</Badge>}
    {r.severity && SEV[r.severity] && <Badge tone={SEV[r.severity][0]} title={(r.severity_why || []).join("; ")}>{SEV[r.severity][1]}</Badge>}
    <LangBadge r={r} />
  </>
);

export default function OfficerApp() {
  const { toast, confirm, dialogOpen } = useFeedback();
  const [tab, setTab] = useState<Tab>("inbox");
  const [filter, setFilter] = useState<Filter>("needs");
  const [reports, setReports] = useState<Report[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [stacks, setStacks] = useState<Stack[]>([]);
  const [stats, setStats] = useState<DatasetStats | null>(null);
  const [visuals, setVisuals] = useState<VisualAid[]>([]);
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [now, setNow] = useState(Date.now());
  const [warned, setWarned] = useState<Record<string, { n: number; at: string }>>({});
  const dialogRef = useRef(dialogOpen); dialogRef.current = dialogOpen;

  const load = useCallback(async () => {
    if (dialogRef.current) return; // don't shift the screen under an open confirm dialog
    const [r, a, p, s, d] = await Promise.allSettled([api.reports(), api.answers(), api.patterns(), api.stacks(), api.datasetStats()]);
    if (r.status === "fulfilled") setReports(r.value);
    if (a.status === "fulfilled") setAnswers(a.value);
    if (p.status === "fulfilled") setPatterns(p.value);
    if (s.status === "fulfilled") setStacks(s.value);
    if (d.status === "fulfilled") setStats(d.value);
    api.visualAids().then(setVisuals).catch(() => {});
    setOnline(r.status === "fulfilled" && a.status === "fulfilled" && p.status === "fulfilled");
    setUpdated(new Date()); setNow(Date.now());
  }, []);
  useEffect(() => {
    const h = location.hash.slice(1) as Tab; if (TABS.includes(h)) setTab(h);
    const onHash = () => { const x = location.hash.slice(1) as Tab; if (TABS.includes(x)) setTab(x); };
    window.addEventListener("hashchange", onHash);
    api.farmers().then(setFarmers).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => { clearInterval(t); window.removeEventListener("hashchange", onHash); };
  }, [load]);
  const go = (t: Tab) => { setTab(t); history.replaceState(null, "", "#" + t); };

  const needs = reports.filter(isNeeds).length;
  const drafts = answers.filter(a => a.status !== "approved").length;
  const openReport = (id: string) => {
    const r = reports.find(x => x.id === id);
    if (r && filter !== "all" && (filter === "needs") !== isNeeds(r)) setFilter("all");
    setSel(id); go("inbox");
  };

  const nav: [Tab, string, typeof Inbox, string | number, boolean][] = [
    ["inbox", "Inbox", Inbox, needs, needs > 0],
    ["signals", "Triage signals", Radio, patterns.length, patterns.length > 0],
    ["library", "Answer library", BookOpen, drafts ? `${drafts} draft${drafts > 1 ? "s" : ""}` : answers.length, false],
    ["dataset", "Dataset", Database, stats?.total.clips ?? 0, false],
  ];

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      {/* sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200/80 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 pb-6 pt-5">
          <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-600 to-brand-800 text-white shadow-sm"><Sprout className="size-5" /></div>
          <div className="leading-tight"><p className="text-[15px] font-semibold tracking-tight">Kahawa · Officer</p><p className="text-[11.5px] text-zinc-500">Central Uganda coffee co-op (demo)</p></div>
        </div>
        <nav className="space-y-0.5 px-3">
          {nav.map(([t, label, Icon, n, hot]) => (
            <button key={t} onClick={() => go(t)} className={cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition",
              tab === t ? "bg-zinc-100 text-zinc-900" : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800")}>
              <Icon className="size-4" />{label}
              <span className={cn("ml-auto min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold",
                hot ? "bg-orange-500 text-white" : "bg-zinc-100 text-zinc-500")}>{n}</span>
            </button>))}
        </nav>
        <div className="mt-auto space-y-3 p-4">
          <div className="rounded-xl bg-zinc-50 p-3.5 ring-1 ring-zinc-200/70">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold"><ShieldCheck className="size-4 text-brand-600" />Human in the loop</p>
            <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">AI sorts and flags. Only you release answers. Farmers only ever get texts from the approved library.</p>
          </div>
          <p className="flex items-center gap-2 px-1 text-[11.5px] text-zinc-500">
            <span className={cn("size-2 rounded-full", online === false ? "bg-red-500" : "bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,.2)]")} />
            {online === false ? "Backend not reachable, retrying…" : updated ? `Live · ${updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "Connecting…"}
          </p>
          <p className="px-1 text-[11px] leading-relaxed text-zinc-400">Runs offline on this laptop. Seed reports and demo voices are <span className="font-medium text-violet-600">SYNTHETIC</span>. Luganda text is a draft pending native review.</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* mobile tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-3 py-2 lg:hidden no-scrollbar">
          {nav.map(([t, label, Icon, n]) => (
            <button key={t} onClick={() => go(t)} className={cn("flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium", tab === t ? "bg-zinc-900 text-white" : "text-zinc-600")}>
              <Icon className="size-3.5" />{label} <span className="opacity-60">{n}</span></button>))}
        </div>

        {tab === "inbox" && <InboxView {...{ reports, answers, patterns, filter, setFilter, sel, setSel, now, go, reload: load, toast, confirm }} />}
        {tab === "signals" && <SignalsView {...{ patterns, answers, reports, farmers, stacks, warned, setWarned, openReport, reload: load, toast, confirm }} />}
        {tab === "library" && <LibraryView {...{ answers, visuals, reload: load, toast, confirm }} />}
        {tab === "dataset" && <DatasetView stats={stats} />}
      </div>
    </div>
  );
}

type FB = ReturnType<typeof useFeedback>;

/* ================= INBOX ================= */
function InboxView({ reports, answers, patterns, filter, setFilter, sel, setSel, now, go, reload, toast, confirm }: {
  reports: Report[]; answers: Answer[]; patterns: Pattern[]; filter: Filter; setFilter: (f: Filter) => void; sel: string | null; setSel: (s: string | null) => void;
  now: number; go: (t: Tab) => void; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const list = useMemo(() => reports.filter(r => filter === "all" || (filter === "needs" ? isNeeds(r) : !isNeeds(r)))
    .sort((a, b) => Number(b.priority === "high" && isNeeds(b)) - Number(a.priority === "high" && isNeeds(a)) || b.created_at.localeCompare(a.created_at)), [reports, filter]);
  const needs = reports.filter(isNeeds).length;
  const r = reports.find(x => x.id === sel) || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-end gap-4 px-6 pb-4 pt-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Farmer reports</h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">Village only, never names. “Needs you” got the fail-safe, is high priority, or is waiting for your decision.</p>
        </div>
        <div className="ml-auto"><Segmented value={filter} onChange={setFilter} items={[["needs", "Needs you", needs], ["done", "Answered", reports.length - needs], ["all", "All", reports.length]] as const} /></div>
      </header>

      {patterns.length > 0 && (
        <button onClick={() => go("signals")} className="mx-6 mb-4 flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-left text-[13.5px] text-amber-950 ring-1 ring-amber-200 transition hover:ring-amber-400">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700"><Radio className="size-4" /></span>
          <span className="min-w-0 flex-1"><b className="font-semibold">{patterns.length} early-warning triage signal{patterns.length > 1 ? "s" : ""}</b>
            <span className="text-amber-800"> · {patterns.slice(0, 2).map(p => `${problem(p.problem).en} in ${p.village} (${p.count} reports)`).join(" · ")}</span></span>
          <span className="flex items-center gap-1 font-medium text-amber-800">Review<ChevronRight className="size-4" /></span>
        </button>
      )}

      <div className="flex min-h-0 flex-1 gap-5 px-6 pb-6">
        <div className={cn("thin-scroll w-full shrink-0 space-y-2 overflow-y-auto pr-1 md:w-[320px] xl:w-[360px]", r && "hidden md:block")}>
          {!list.length && (
            <Card className="px-6 py-14 text-center">
              <CheckCircle2 className="mx-auto mb-3 size-8 text-brand-600" />
              <p className="font-semibold">{filter === "needs" ? "All caught up" : "No reports yet"}</p>
              <p className="mt-1 text-sm text-zinc-500">{filter === "needs" ? "No report is waiting for you." : "Reports appear here when farmers call."}</p>
            </Card>)}
          {list.map(x => {
            const w = why(x);
            return (
              <button key={x.id} data-report={x.id} onClick={() => setSel(x.id)} className={cn("w-full rounded-xl bg-white p-3.5 text-left ring-1 transition",
                x.id === sel ? "ring-2 ring-brand-600 shadow-md shadow-brand-900/5" : x.priority === "high" && isNeeds(x) ? "ring-red-200 hover:ring-red-300" : "ring-zinc-200/80 hover:ring-zinc-300 hover:shadow-sm")}>
                <div className="flex items-center gap-2"><ProblemName k={x.problem} className="text-[14.5px]" /><span className="ml-auto shrink-0 text-[12px] text-zinc-400" suppressHydrationWarning>{ago(x.created_at, now)}</span></div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-zinc-500"><MapPin className="size-3.5" />{x.village || "Unknown village"}<span className="text-zinc-300">·</span>#{x.id}{x.synthetic && <Synthetic />}</div>
                <p className="mt-2 line-clamp-1 text-[13px] text-zinc-600">{x.transcript ? `“${x.transcript}”` : <i className="text-zinc-400">No speech heard</i>}</p>
                <div className="mt-2.5 flex flex-wrap gap-1"><Badge tone={w.tone}><w.icon className="size-3" />{w.title}</Badge><ReportTags r={x} compact /></div>
              </button>);
          })}
        </div>

        <div className={cn("thin-scroll min-w-0 flex-1 overflow-y-auto", !r && "hidden md:block")}>
          {r ? <Detail key={r.id} r={r} answers={answers} now={now} back={() => setSel(null)} go={go} reload={reload} toast={toast} confirm={confirm} />
            : <Card className="flex h-full min-h-80 flex-col items-center justify-center p-10 text-center">
                <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-zinc-100 text-zinc-400"><Inbox className="size-6" /></span>
                <p className="font-semibold">Pick a report</p>
                <p className="mt-1 max-w-sm text-sm text-zinc-500">See what the farmer said, what we understood from it, and send a checked answer.</p>
              </Card>}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, className }: { title: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={cn("border-t border-zinc-100 px-6 py-5", className)}><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{title}</h3>{children}</section>;
}

function Detail({ r, answers, now, back, go, reload, toast, confirm }: {
  r: Report; answers: Answer[]; now: number; back: () => void; go: (t: Tab) => void; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const w = why(r), src = r.source || {}, spans = r.evidence_spans || [];
  const ev = (f: string) => spans.filter(s => fcls(s.field) === f).map(s => `“${s.text}”`).join(", ");
  const used = r.answer_id ? answers.find(a => a.id === r.answer_id) : null;
  const syms = r.symptom_tags || [];
  const done = !isNeeds(r);
  const a = r.asr || {};
  const en = r.lang === "en";

  const advice = answers.filter(x => x.kind !== "warning"); // village warnings are sent from the Signals tab
  const same = advice.filter(x => x.problem === r.problem);
  const others = advice.filter(x => x.problem !== r.problem && x.status === "approved");
  const [choice, setChoice] = useState<string | null>(() => same.find(x => x.status === "approved")?.id ?? null);
  const [sending, setSending] = useState(false);
  const [showAll, setShowAll] = useState(!same.some(x => x.status === "approved"));
  const [open, setOpen] = useState(!done);
  const chosen = answers.find(x => x.id === choice);
  const draftOnly = same.length > 0 && !same.some(x => x.status === "approved");

  const tech = [
    a.lang_switched ? `speech was ${LANG_NAME[a.speech_lang || ""] || a.speech_lang} (farmer pressed ${LANG_NAME[a.lang || ""] || a.lang}; P(English) ${a.p_en})` : "",
    a.asr_model ? `speech model: ${a.asr_model}` : "",
    a.phone_line ? "8 kHz phone-line copy" : "",
    a.avg_logprob != null && a.input === "audio" ? `confidence ${Number(a.avg_logprob).toFixed(2)}` : "",
  ].filter(Boolean);

  const doSend = async () => {
    if (!chosen) return;
    const ok = await confirm({ title: "Send this answer?", ok: "Send SMS",
      body: <><p>To the farmer of report #{r.id} in <b className="text-zinc-900">{r.village || "unknown village"}</b>. The name stays hidden.{en && " This farmer reads English."}</p><Bilingual className="mt-3" local={en ? chosen.text_en : chosen.text_local} en={chosen.text_en} lang={en ? "en" : chosen.lang} /></> });
    if (!ok) return;
    setSending(true);
    try { await api.release(r.id, chosen.id); toast(`Answer sent by SMS to the farmer in ${r.village || "the village"}.`, "ok"); await reload(); }
    catch (e) { toast("Could not send: " + (e as Error).message, "err"); }
    finally { setSending(false); }
  };

  const Opt = ({ a: ans }: { a: Answer }) => {
    const off = ans.status !== "approved";
    return (
      <label className={cn("flex gap-3 rounded-xl p-3.5 ring-1 transition", off ? "cursor-not-allowed bg-zinc-50 opacity-70 ring-zinc-200" : "cursor-pointer",
        !off && choice === ans.id ? "bg-brand-50/50 ring-2 ring-brand-600" : !off && "ring-zinc-200 hover:ring-zinc-300")}>
        <input type="radio" name={`ans-${r.id}`} className="mt-1 size-4 accent-brand-700" disabled={off} checked={choice === ans.id} onChange={() => setChoice(ans.id)} />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5"><ProblemName k={ans.problem} className="text-[13.5px]" />
            {off ? <Badge>Draft: approve in library first</Badge> : <Badge tone="green"><Check className="size-3" />Approved</Badge>}</div>
          <p className="text-[14px] font-medium leading-relaxed text-zinc-900"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">{(ans.lang || "lg").toUpperCase()}</span>{ans.text_local}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-500"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">EN</span>{ans.text_en}</p>
        </div>
      </label>);
  };

  return (
    <Card className="fv-in overflow-hidden">
      <div className="flex flex-col items-start gap-3 px-6 pb-5 pt-6 md:flex-row">
        <Button variant="secondary" size="sm" className="md:hidden" onClick={back}><ArrowLeft className="size-4" />Back</Button>
        <div className="min-w-0 flex-1">
          <h2 className="text-[22px] tracking-tight"><ProblemName k={r.problem} /></h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-zinc-500">
            <span className="flex items-center gap-1 font-medium text-zinc-800"><MapPin className="size-3.5" />{r.village || "Unknown village"}</span>
            <span>·</span><span suppressHydrationWarning>{ago(r.created_at, now)}</span><span>·</span>{INPUT[r.input || ""] || r.input}<span>·</span>#{r.id}
            {r.synthetic && <Synthetic />}<ReportTags r={r} />
          </p>
          {tech.length > 0 && <p className="mt-1 text-[12px] text-zinc-400">{tech.join(" · ")}</p>}
        </div>
      </div>

      <div className="px-6 pb-5">
        <div className={cn("flex gap-3 rounded-xl p-4 ring-1", WHY_BOX[w.tone])}>
          <w.icon className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0"><p className="font-semibold">{w.title}</p><p className="mt-0.5 text-[13.5px] opacity-80">{w.detail}</p>
            {r.reason && <p className="mt-2 break-words font-mono text-[11.5px] opacity-60">{r.reason}</p>}</div>
        </div>
      </div>

      <Section title="What the farmer said">
        <p className="rounded-xl bg-zinc-50 p-4 text-[17px] leading-[2] ring-1 ring-inset ring-zinc-200/70">
          {r.transcript_norm || r.transcript ? <Highlighted text={r.transcript_norm || r.transcript || ""} spans={spans} /> : <i className="text-base text-zinc-400">No speech heard in the recording.</i>}</p>
        <div className="mt-2.5 flex flex-wrap gap-3 text-[11.5px] text-zinc-500">
          {[["problem", "Problem"], ["symptom", "Symptom"], ["crop", "Crop"], ["location", "Village"], ["date", "Date"]].map(([c, l]) =>
            <span key={c} className="flex items-center gap-1.5"><i className={`hl hl-${c} inline-block size-3 p-0`} />{l}</span>)}
          <span className="text-zinc-400">Normalised text. Highlights are the exact evidence words.</span>
        </div>
      </Section>

      <Section title="What we understood">
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-3">
          {([["Problem", problem(r.problem).en, <SourceBadge key="s" s={src.problem} />, ev("problem")],
            ["Village", r.village || "–", <SourceBadge key="s" s={src.location} />, ev("location")],
            ["Crop", r.crop && r.crop !== "unknown" ? r.crop : "–", <SourceBadge key="s" s={src.crop} />, ev("crop")],
            ["Seen on", r.obs_date ? new Date(r.obs_date).toLocaleDateString([], { day: "numeric", month: "short" }) : "–", src.date ? <SourceBadge key="s" s={src.date} /> : <Badge key="s" tone="outline">Call date</Badge>, ev("date")],
            ["Symptoms", syms.map(s => s.replace(/_/g, " ")).join(", ") || "–", <SourceBadge key="s" s={syms.length ? "lexicon" : null} />, ev("symptom")],
            ["How bad", (r.severity || "unknown").replace(/^./, c => c.toUpperCase()), r.severity && SEV[r.severity] ? <Badge key="s" tone={SEV[r.severity][0]}>{r.severity}</Badge> : <Badge key="s" tone="outline">Unknown</Badge>, (r.severity_why || []).join("; ")],
          ] as [string, string, React.ReactNode, string][]).map(([k, v, s, e]) => (
            <div key={k} className="rounded-xl p-3 ring-1 ring-zinc-200/80">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">{k}</p>
              <p className="mb-2 mt-1 text-[14.5px] font-semibold">{v}</p>
              {s}
              {e && <p className="mt-1.5 text-[11.5px] text-zinc-500">{k === "How bad" ? e : `Heard ${e}`}</p>}
            </div>))}
        </div>
      </Section>

      <Section title="What the farmer has been told">
        {r.confirmation === "pending" ? <p className="text-sm text-zinc-500">Asked “Did you say: {problem(r.problem).en}?” (1 yes / 2 no). No answer sent yet.</p>
          : r.failsafe ? <Bilingual local={en ? FAILSAFE.en : FAILSAFE.lg} en={FAILSAFE.en} lang={en ? "en" : "lg"} />
          : used ? <Bilingual local={en ? used.text_en : used.text_local} en={used.text_en} lang={en ? "en" : used.lang} /> : <p className="text-sm text-zinc-500">Nothing sent yet.</p>}
        {r.visual_aid && !r.failsafe && (
          <a href={visualAidUrl(r.visual_aid)} target="_blank" rel="noopener" className="mt-3 flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-zinc-200 transition hover:ring-brand-600">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={visualAidUrl(r.visual_aid, "thumb")} alt="" className="size-14 shrink-0 rounded-lg object-cover object-top" />
            <span className="min-w-0"><span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand-700"><ImageIcon className="size-3.5" />Visual Aid sent after the SMS</span>
              <span className="block text-[13px] text-zinc-600">{problem(r.visual_aid).en} · picture guide (phone shows pictures). Open ↗</span></span>
          </a>)}
      </Section>

      <EscalationBlock r={r} toast={toast} />
      {!!r.has_audio && r.call_id && <DatasetBlock r={r} reload={reload} toast={toast} />}

      <section className="border-t border-zinc-100 bg-zinc-50/60 px-6 py-5">
        <button onClick={() => setOpen(o => !o)} disabled={!done} className="mb-3 flex w-full items-center text-[11px] font-semibold uppercase tracking-wider text-zinc-400 disabled:cursor-default">
          {done ? "Send another answer (optional)" : "Send a checked answer"}{done && <ChevronRight className={cn("ml-1 size-3.5 transition", open && "rotate-90")} />}
        </button>
        {open && (
          <>
            <div className="space-y-2">
              {same.length ? same.map(x => <Opt key={x.id} a={x} />)
                : <p className="text-sm text-zinc-500">No library answer for “{problem(r.problem).en}”. Call the farmer, or pick another approved answer below.</p>}
            </div>
            {draftOnly && <button onClick={() => go("library")} className="mt-2.5 text-[13px] font-medium text-brand-700 hover:underline">Open the answer library to review and approve it →</button>}
            {others.length > 0 && (
              <div className="mt-3">
                <button onClick={() => setShowAll(s => !s)} className="flex items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-zinc-900">
                  <ChevronRight className={cn("size-4 transition", showAll && "rotate-90")} />Other approved answers ({others.length})</button>
                {showAll && <div className="mt-2 space-y-2">{others.map(x => <Opt key={x.id} a={x} />)}</div>}
              </div>)}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={doSend} disabled={!chosen || sending}>{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Send to farmer by SMS</Button>
              <span className="text-[12.5px] text-zinc-500">{chosen ? `To the farmer of #${r.id} in ${r.village || "unknown village"}. Name stays hidden.` : "Select an approved answer."}</span>
            </div>
          </>)}
      </section>
    </Card>
  );
}

/** Escalation report for the agronomist / district officer: copy, print, listen. */
function EscalationBlock({ r, toast }: { r: Report; toast: FB["toast"] }) {
  const [audio, setAudio] = useState<string | null>(null);
  useEffect(() => {
    if (r.input !== "audio") return;
    let live = true;
    api.escalation(r.id).then(e => { if (live) setAudio(e.audio_url); }).catch(() => {});
    return () => { live = false; };
  }, [r.id, r.input]);
  const copy = async () => {
    try { const e = await api.escalation(r.id); await navigator.clipboard.writeText(e.markdown); toast("Escalation report copied.", "ok"); }
    catch (e) { toast("Could not copy: " + (e as Error).message, "err"); }
  };
  const print = async () => {
    try {
      const e = await api.escalation(r.id);
      const w = window.open("", "_blank"); if (!w) throw new Error("pop-up blocked");
      const doc = w.document;
      doc.title = `Kahawa escalation #${r.id}`;
      const pre = doc.createElement("pre");
      pre.style.cssText = "white-space:pre-wrap;font:15px/1.5 system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 16px";
      pre.textContent = e.markdown; // textContent: never interpreted as HTML
      doc.body.appendChild(pre);
      w.focus(); w.print();
    } catch (e) { toast("Could not open the report: " + (e as Error).message, "err"); }
  };
  return (
    <Section title="Escalation report">
      <p className="mb-3 text-[13px] text-zinc-500">For the agronomist or district officer: village (never the name), what, how bad, since when, why the AI was unsure, transcript{r.input === "audio" ? " and the voice note" : ""}.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={copy}><ClipboardCopy className="size-3.5" />Copy report</Button>
        <Button variant="secondary" size="sm" onClick={print}><Printer className="size-3.5" />Print</Button>
        {audio && <audio controls preload="none" src={audio} className="h-8 max-w-full" />}
      </div>
    </Section>
  );
}

/** Dataset: the officer corrects the transcript and gives the true label (ground truth). */
function DatasetBlock({ r, reload, toast }: { r: Report; reload: () => Promise<void>; toast: FB["toast"] }) {
  const [text, setText] = useState(r.transcript_corrected || r.transcript || "");
  const [prob, setProb] = useState(r.label_problem || r.problem || "unknown_other");
  const [sev, setSev] = useState(r.label_severity || "");
  const [basis, setBasis] = useState(r.label_basis === "visit" ? "visit" : "phone");
  const [busy, setBusy] = useState<"t" | "l" | null>(null);
  const sel = "h-9 rounded-lg bg-white px-2.5 text-[13px] ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600";
  const saveText = async () => {
    if (!text.trim()) return toast("The transcript cannot be empty.");
    setBusy("t");
    try { await api.correctTranscript(r.call_id!, text.trim()); toast("Transcript saved to the dataset.", "ok"); await reload(); }
    catch (e) { toast("Could not save: " + (e as Error).message, "err"); } finally { setBusy(null); }
  };
  const saveLabel = async () => {
    setBusy("l");
    try { await api.label(r.id, { problem: prob, severity: sev || null, label_basis: basis }); toast("Label saved.", "ok"); await reload(); }
    catch (e) { toast("Could not save: " + (e as Error).message, "err"); } finally { setBusy(null); }
  };
  return (
    <Section title={<span className="flex items-center gap-1.5"><Tag className="size-3.5" />Dataset: correct and label</span>}>
      <p className="mb-2 text-[13px] text-zinc-500">Fix what the farmer really said (the machine transcript stays saved too), then give the true problem.</p>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
        className="w-full resize-y rounded-lg p-3 text-[14px] ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={saveText} disabled={busy !== null}>{busy === "t" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}Save transcript</Button>
        <span className="text-[12px] text-zinc-500">{r.transcript_corrected ? "Corrected ✓" : "Machine transcript, not corrected yet"}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select value={prob} onChange={e => setProb(e.target.value)} className={sel} aria-label="True problem">
          {Object.keys(PROBLEMS).map(k => <option key={k} value={k}>{problem(k).en}</option>)}
        </select>
        <select value={sev} onChange={e => setSev(e.target.value)} className={sel} aria-label="Severity">
          <option value="">Severity –</option>{["low", "medium", "high"].map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <select value={basis} onChange={e => setBasis(e.target.value)} className={sel} aria-label="Checked how">
          <option value="phone">checked by phone</option><option value="visit">confirmed on a visit</option>
        </select>
        <Button size="sm" variant="secondary" onClick={saveLabel} disabled={busy !== null}>{busy === "l" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}Save label</Button>
        <span className="text-[12px] text-zinc-500">{r.label_problem ? `Labelled: ${problem(r.label_problem).en} (${r.label_basis || ""})` : "Not labelled yet"}</span>
      </div>
    </Section>
  );
}

/* ================= SIGNALS (+ stacked reply) ================= */
function SignalsView({ patterns, answers, reports, farmers, stacks, warned, setWarned, openReport, reload, toast, confirm }: {
  patterns: Pattern[]; answers: Answer[]; reports: Report[]; farmers: Farmer[]; stacks: Stack[]; warned: Record<string, { n: number; at: string }>;
  setWarned: React.Dispatch<React.SetStateAction<Record<string, { n: number; at: string }>>>; openReport: (id: string) => void;
  reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const thisWeek = isoWeek();
  const warnFor = (p: string) => answers.find(a => a.kind === "warning" && a.problem === p && a.status === "approved");
  const send = async (p: Pattern) => {
    const w = warnFor(p.problem); if (!w) return;
    const farms = farmers.filter(f => f.village === p.village).length;
    const ok = await confirm({ title: `Warn all farms in ${p.village}?`, ok: `Send to ${farms || "all"} farms`, tone: "warn",
      body: <><p>Every registered farm in <b className="text-zinc-900">{p.village}</b> gets this SMS. Only send after you have checked the reports.</p><Bilingual className="mt-3" local={w.text_local} en={w.text_en} lang={w.lang} /></> });
    if (!ok) return;
    const key = `${p.problem}|${p.village}|${p.week}`;
    setBusy(key);
    try {
      const r = await api.warn(p.problem, p.village, w.id);
      setWarned(x => ({ ...x, [key]: { n: r.sent, at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) } }));
      toast(`Warning sent to ${r.sent} farm${r.sent === 1 ? "" : "s"} in ${p.village}.`, "ok");
    } catch (e) { toast("Could not send warning: " + (e as Error).message, "err"); }
    finally { setBusy(null); }
  };
  return (
    <div className="thin-scroll flex-1 overflow-y-auto px-6 pb-8 pt-6">
      <h1 className="text-[22px] font-semibold tracking-tight">Early-warning triage signals</h1>
      <p className="mt-0.5 text-[13px] text-zinc-500">3 or more reports of the same problem, in the same village, in the same ISO week.</p>
      <div className="mt-4 flex gap-3 rounded-xl bg-white p-4 text-[13.5px] text-zinc-600 ring-1 ring-zinc-200/80">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <p>These are <b className="text-zinc-900">signals for you to check</b>, not a diagnosis and not outbreak detection. Open the reports, call a farmer or visit before warning a village. Only approved warnings from the library can be sent.</p>
      </div>
      {!patterns.length ? (
        <Card className="mt-5 px-6 py-16 text-center"><Radio className="mx-auto mb-3 size-8 text-zinc-300" /><p className="font-semibold">No signals this week</p>
          <p className="mt-1 text-sm text-zinc-500">A signal appears when 3 or more reports share a problem and a village in the same week.</p></Card>
      ) : (
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          {patterns.map(p => {
            const w = warnFor(p.problem), key = `${p.problem}|${p.village}|${p.week}`, sent = warned[key];
            const farms = farmers.filter(f => f.village === p.village).length;
            return (
              <Card key={key} className="fv-in overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-amber-400 to-orange-500" />
                <div className="space-y-5 p-6">
                  <div className="flex items-start gap-4">
                    <div className="grid size-16 shrink-0 place-items-center rounded-2xl bg-amber-50 ring-1 ring-amber-200/80">
                      <span className="text-center leading-none"><b className="block text-[26px] font-bold text-amber-700">{p.count}</b><span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700/70">reports</span></span>
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[19px] tracking-tight"><ProblemName k={p.problem} /></h2>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-zinc-500">
                        <span className="flex items-center gap-1 font-medium text-zinc-800"><MapPin className="size-3.5" />{p.village}</span>·<span>{p.week === thisWeek ? "this week" : `week ${p.week}`}</span>
                        <Badge tone="amber">triage signal · not a diagnosis</Badge></p>
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Check the reports</p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.report_ids.map(id => {
                        const r = reports.find(x => x.id === id);
                        return <button key={id} onClick={() => openReport(id)} className="rounded-full bg-zinc-50 px-2.5 py-1 text-[12.5px] font-medium ring-1 ring-zinc-200 hover:text-brand-700 hover:ring-brand-600">#{id}{r?.synthetic && <span className="ml-1 text-violet-600">· synthetic</span>}</button>;
                      })}
                    </div>
                  </div>
                  {w ? <div><p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Approved village warning</p><Bilingual local={w.text_local} en={w.text_en} lang={w.lang} /></div>
                    : <div className="flex gap-3 rounded-xl bg-amber-50 p-3.5 text-[13px] text-amber-900 ring-1 ring-amber-200"><BookOpen className="mt-0.5 size-4 shrink-0" />No approved warning for this problem. Write and approve one in the answer library first.</div>}
                  <div className="flex flex-wrap items-center gap-3">
                    {w && <Button variant={sent ? "secondary" : "warn"} onClick={() => send(p)} disabled={busy === key}>
                      {busy === key ? <Loader2 className="size-4 animate-spin" /> : <Users className="size-4" />}{sent ? "Send again" : `Warn ${farms || "all"} farm${farms === 1 ? "" : "s"} in ${p.village}`}</Button>}
                    {sent && <span className="flex items-center gap-1.5 text-[13px] font-medium text-brand-700"><CheckCircle2 className="size-4" />Sent to {sent.n} farm{sent.n === 1 ? "" : "s"} at {sent.at}</span>}
                  </div>
                </div>
              </Card>);
          })}
        </div>
      )}

      <h2 className="mt-10 flex items-center gap-2 text-[19px] font-semibold tracking-tight"><Layers className="size-5 text-zinc-400" />Stacked reply</h2>
      <p className="mt-0.5 max-w-3xl text-[13px] text-zinc-500">Answer many open reports of one problem at once. Only reports with exact evidence words or a farmer’s “yes” can be ticked; everything else stays with you, with the reason shown.</p>
      <StacksView stacks={stacks} answers={answers} openReport={openReport} reload={reload} toast={toast} confirm={confirm} />
    </div>
  );
}

function StacksView({ stacks, answers, openReport, reload, toast, confirm }: {
  stacks: Stack[]; answers: Answer[]; openReport: (id: string) => void; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const [untick, setUntick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const list = stacks.filter(s => s.items.length);
  if (!list.length) return <Card className="mt-4 px-6 py-10 text-center"><p className="font-semibold">No open reports to stack</p><p className="mt-1 text-sm text-zinc-500">Open reports with a known problem appear here.</p></Card>;
  const toggle = (id: string) => setUntick(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const send = async (st: Stack) => {
    const a = answers.find(x => x.id === st.approved_answer_id); if (!a) return;
    const picked = st.items.filter(it => it.eligible && !untick.has(it.id));
    const farms = new Set(picked.map(it => it.farm)).size;
    const ok = await confirm({ title: `Send to ${farms} farmer${farms === 1 ? "" : "s"}?`, ok: "Send SMS",
      body: <><p>{picked.length} report{picked.length === 1 ? "" : "s"} ({picked.map(it => "#" + it.id).join(", ")}). Each farmer gets their own SMS; excluded reports stay in your inbox.</p><Bilingual className="mt-3" local={a.text_local} en={a.text_en} lang={a.lang} /></> });
    if (!ok) return;
    setBusy(st.problem);
    try {
      const r = await api.sendStack(a.id, picked.map(it => it.id));
      toast(`Sent to ${r.sent_farmers} farmer${r.sent_farmers === 1 ? "" : "s"}${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}.`, "ok");
      await reload();
    } catch (e) { toast("Could not send: " + (e as Error).message, "err"); }
    finally { setBusy(null); }
  };
  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-2">
      {list.map(st => {
        const a = answers.find(x => x.id === st.approved_answer_id);
        const picked = st.items.filter(it => it.eligible && !untick.has(it.id));
        const farms = new Set(picked.map(it => it.farm)).size;
        return (
          <Card key={st.problem} className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <ProblemName k={st.problem} className="text-[15px]" />
              <span className="text-[12.5px] text-zinc-500">{st.items.length} open · {st.farms} farm{st.farms === 1 ? "" : "s"} · {st.eligible} eligible</span>
              <span className="ml-auto">{a ? <Button size="sm" onClick={() => send(st)} disabled={!picked.length || busy === st.problem}>
                {busy === st.problem ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}Send to {farms} farmer{farms === 1 ? "" : "s"}</Button>
                : <Badge>No approved answer: approve one in the library</Badge>}</span>
            </div>
            <ul className="mt-3 divide-y divide-zinc-100">
              {st.items.map(it => (
                <li key={it.id} className={cn("flex items-start gap-2.5 py-2 text-[13px]", !it.eligible && "opacity-60")}>
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" disabled={!it.eligible} checked={it.eligible && !untick.has(it.id)} onChange={() => toggle(it.id)} aria-label={`include #${it.id}`} />
                  <span className="min-w-0">
                    <button onClick={() => openReport(it.id)} className="font-semibold hover:text-brand-700">#{it.id}</button> · {it.village || "–"} ·{" "}
                    {it.eligible ? <span className="text-brand-700">{it.reason}</span> : <span className="text-amber-700">{it.reason}</span>}
                    {it.evidence.length > 0 && <span className="block truncate text-[12px] text-zinc-400">evidence: “{[...new Set(it.evidence)].join("”, “")}”</span>}
                  </span>
                </li>))}
            </ul>
          </Card>);
      })}
    </div>
  );
}

/* ================= LIBRARY ================= */
function LibraryView({ answers, visuals, reload, toast, confirm }: { answers: Answer[]; visuals: VisualAid[]; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"] }) {
  const [f, setF] = useState<"all" | "draft" | "approved">("all");
  const order = Object.keys(PROBLEMS);
  const drafts = answers.filter(a => a.status !== "approved").length;
  const list = answers.filter(a => f === "all" || (f === "approved" ? a.status === "approved" : a.status !== "approved"))
    .sort((a, b) => Number(a.status === "approved") - Number(b.status === "approved") || order.indexOf(a.problem) - order.indexOf(b.problem) || a.kind.localeCompare(b.kind));
  return (
    <div className="thin-scroll flex-1 overflow-y-auto px-6 pb-8 pt-6">
      <div className="flex flex-wrap items-end gap-4">
        <div><h1 className="text-[22px] font-semibold tracking-tight">Answer library</h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">The only texts Kahawa can ever send to farmers. Nothing is generated. Drafts are never sent. Luganda text pending native review.</p></div>
        <div className="ml-auto"><Segmented value={f} onChange={setF} items={[["all", "All", answers.length], ["draft", "Drafts", drafts], ["approved", "Approved", answers.length - drafts]] as const} /></div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        {list.map(a => <AnswerCard key={a.id} a={a} visual={a.kind === "warning" ? undefined : visuals.find(v => v.answer_id === a.id)} reload={reload} toast={toast} confirm={confirm} />)}
      </div>
    </div>
  );
}

function AnswerCard({ a, visual, reload, toast, confirm }: { a: Answer; visual?: VisualAid; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"] }) {
  const [edit, setEdit] = useState(false);
  const [local, setLocal] = useState(a.text_local);
  const [en, setEn] = useState(a.text_en);
  const [busy, setBusy] = useState(false);
  const appr = a.status === "approved";
  const tag = (a.lang || "lg").toUpperCase();
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try { await fn(); toast(msg, "ok"); setEdit(false); await reload(); }
    catch (e) { toast("Could not save: " + (e as Error).message, "err"); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!(await confirm({ title: "Approve this answer?", ok: "Approve",
      body: <><p>After approval, Kahawa may send it <b className="text-zinc-900">automatically</b> to farmers who clearly report “{problem(a.problem).en}”.</p><Bilingual className="mt-3" local={a.text_local} en={a.text_en} lang={a.lang} /></> }))) return;
    run(() => api.editAnswer(a.id, { status: "approved" }), "Approved. It can now be sent to farmers.");
  };
  const toDraft = async () => {
    if (!(await confirm({ title: "Move back to draft?", ok: "Move to draft", tone: "danger",
      body: <p>Kahawa will stop sending this answer. Farmers reporting “{problem(a.problem).en}” will get the fail-safe and appear in your inbox.</p> }))) return;
    run(() => api.editAnswer(a.id, { status: "draft" }), "Moved to draft. It will not be sent.");
  };
  const ta = "mt-1.5 w-full rounded-lg p-3 text-sm font-normal normal-case tracking-normal text-zinc-900 ring-1 ring-zinc-300 focus:outline-none focus:ring-2 focus:ring-brand-600";
  return (
    <Card className={cn("flex flex-col gap-3 p-5", !appr && "bg-white/70 ring-zinc-300 [border-style:dashed]")}>
      <div className="flex flex-wrap items-center gap-2">
        <ProblemName k={a.problem} className="text-[15px]" />
        <Badge tone="outline">{a.kind === "warning" ? "Village warning" : "Advice"}</Badge>
        {appr ? <Badge tone="green"><Check className="size-3" />Approved</Badge> : <Badge>Draft · never sent</Badge>}
        {a.edited && <Badge tone="blue">Edited by officer</Badge>}
        {a.kind !== "warning" && (a.steps_local?.length ?? 0) > 0 && appr && <a href={`/i/${PICTURE[a.problem] || ""}`} target="_blank" rel="noopener" className="ml-auto text-[12px] font-medium text-brand-700 hover:underline">Picture page ↗</a>}
      </div>
      <VisualAidRow visual={visual} kind={a.kind} />
      {edit ? (
        <>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{tag === "LG" ? "Luganda" : tag} · sent to farmers
            <textarea value={local} onChange={e => setLocal(e.target.value)} rows={4} className={ta} /></label>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">English · for English callers and the officer
            <textarea value={en} onChange={e => setEn(e.target.value)} rows={3} className={ta} /></label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || !local.trim()} onClick={() => run(() => api.editAnswer(a.id, { text_local: local.trim(), text_en: en.trim() }), "Answer saved.")}><Check className="size-3.5" />Save</Button>
            <Button size="sm" variant="secondary" onClick={() => { setEdit(false); setLocal(a.text_local); setEn(a.text_en); }}>Cancel</Button>
            {appr && <span className="text-xs text-zinc-500">Stays approved after saving. SMS must stay within 2 segments (GSM-7).</span>}
          </div>
        </>
      ) : (
        <>
          <p className="text-[14.5px] font-medium leading-relaxed text-zinc-900"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">{tag}</span>{a.text_local}</p>
          <p className="text-[13px] leading-relaxed text-zinc-500"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">EN</span>{a.text_en}</p>
          {a.source && <p className="text-[11.5px] text-zinc-400">Source: {a.source}</p>}
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            {!appr && <Button size="sm" onClick={approve} disabled={busy}><Check className="size-3.5" />Approve</Button>}
            <Button size="sm" variant="secondary" onClick={() => { setLocal(a.text_local); setEn(a.text_en); setEdit(true); }}><Pencil className="size-3.5" />Edit</Button>
            {appr && <Button size="sm" variant="ghost" onClick={toDraft} disabled={busy}>Move back to draft</Button>}
          </div>
        </>
      )}
    </Card>
  );
}
// Picture-page codes (app/infographic.py CODES).
const PICTURE: Record<string, string> = {
  coffee_wilt_disease: "cwd", black_coffee_twig_borer: "bctb", coffee_red_blister: "blister",
  leaf_caterpillars: "cat", coffee_berry_borer: "cbb", coffee_leaf_rust: "rust",
};

/* ================= DATASET ================= */
function DatasetView({ stats }: { stats: DatasetStats | null }) {
  const th = "px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400";
  const td = "px-3 py-2.5";
  return (
    <div className="thin-scroll flex-1 overflow-y-auto px-6 pb-8 pt-6">
      <h1 className="text-[22px] font-semibold tracking-tight">Dataset</h1>
      <p className="mt-0.5 max-w-3xl text-[13px] text-zinc-500">Every voice note is kept (after consent) with its transcript and your label. This is how the Luganda speech model gets better. Every clip carries its source and licence.</p>
      {!stats ? <Card className="mt-5 px-6 py-16 text-center"><Database className="mx-auto mb-3 size-8 text-zinc-300" /><p className="font-semibold">Dataset not reachable</p><p className="mt-1 text-sm text-zinc-500">Retrying…</p></Card> : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-5">
            {([["Clips", stats.total.clips], ["Audio", duration(stats.total.seconds)], ["Speakers", stats.total.speakers], ["Transcript checked", stats.total.corrected], ["Labelled", stats.total.labelled]] as [string, string | number][]).map(([k, v]) => (
              <Card key={k} className="p-4"><p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">{k}</p><p className="mt-1 text-[24px] font-semibold tabular-nums tracking-tight">{v}</p></Card>))}
          </div>
          <Card className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13.5px]">
              <thead className="bg-zinc-50 text-left"><tr>
                <th className={th}>Source</th><th className={th}>Language</th><th className={cn(th, "text-right")}>Clips</th><th className={cn(th, "text-right")}>Audio</th>
                <th className={cn(th, "text-right")}>Speakers</th><th className={cn(th, "text-right")}>Checked</th><th className={cn(th, "text-right")}>Labelled</th><th className={cn(th, "text-right")}>Train / dev / test</th>
              </tr></thead>
              <tbody className="divide-y divide-zinc-100">
                {!stats.groups.length && <tr><td colSpan={8} className={cn(td, "text-zinc-400")}>No audio yet. Voice notes from the phone appear here.</td></tr>}
                {stats.groups.map(g => (
                  <tr key={g.source + g.lang}>
                    <td className={td}><span className="flex items-center gap-2">{sourceName(g.source)}{g.source === "synthetic" && <Synthetic />}</span></td>
                    <td className={td}>{LANG_NAME[g.lang] || g.lang}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{g.clips}</td><td className={cn(td, "text-right tabular-nums")}>{duration(g.seconds)}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{g.speakers || "–"}</td><td className={cn(td, "text-right tabular-nums")}>{g.corrected}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{g.labelled}</td><td className={cn(td, "text-right tabular-nums")}>{g.split.train} / {g.split.dev} / {g.split.test}</td>
                  </tr>))}
                <tr className="bg-zinc-50 font-semibold">
                  <td className={td}>Total</td><td className={td} /><td className={cn(td, "text-right tabular-nums")}>{stats.total.clips}</td><td className={cn(td, "text-right tabular-nums")}>{duration(stats.total.seconds)}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{stats.total.speakers}</td><td className={cn(td, "text-right tabular-nums")}>{stats.total.corrected}</td><td className={cn(td, "text-right tabular-nums")}>{stats.total.labelled}</td><td className={td} />
                </tr>
              </tbody>
            </table>
          </Card>
          <p className="mt-3 text-[12.5px] leading-relaxed text-zinc-500">{stats.note} Typed reports (no audio, not in the dataset): {stats.typed_reports_without_audio}. Public speech is read speech or picture descriptions, not farm calls; its transcripts come from the dataset authors. There are no real farmer calls yet.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <a href="/api/dataset/export" download className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-700 px-3.5 text-[13px] font-medium text-white hover:bg-brand-800"><Download className="size-4" />Export all (zip)</a>
            <a href="/api/dataset/export?source=web" download className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-[13px] font-medium ring-1 ring-zinc-200 hover:bg-zinc-50">Our calls only</a>
            <a href="/api/dataset/export?licence=CC-BY" download className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-[13px] font-medium ring-1 ring-zinc-200 hover:bg-zinc-50">Openly licensed only (CC-BY)</a>
            <span className="text-[12px] text-zinc-500">Hugging Face audiofolder layout: metadata.jsonl + audio/. Our calls are consent-based: do not redistribute.</span>
          </div>
        </>)}
    </div>
  );
}

/** Answer library: the Visual Aid picture that goes with this answer, and whether it is sent today. */
function VisualAidRow({ visual: v, kind }: { visual?: VisualAid; kind: string }) {
  if (kind === "warning") return null;
  if (!v) return <p className="flex items-center gap-1.5 text-[12px] text-zinc-400"><ImageIcon className="size-3.5" />No Visual Aid: text only.</p>;
  const tone = v.sent ? "green" : v.status === "blocked" ? "red" : "amber";
  const label = v.sent ? "Visual Aid: sent after this answer (phones that show pictures)"
    : v.status === "blocked" ? "Visual Aid: blocked" : v.answer_status !== "approved" ? "Visual Aid: waits for this answer’s approval" : "Visual Aid: waiting";
  return (
    <div className="flex gap-3 rounded-xl bg-zinc-50 p-2.5 ring-1 ring-inset ring-zinc-200/70">
      {v.thumb_url && <a href={v.url || "#"} target="_blank" rel="noopener" className="shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={v.thumb_url} alt="" className="size-16 rounded-lg object-cover object-top ring-1 ring-zinc-200" /></a>}
      <div className="min-w-0 text-[12px]">
        <span className={cn("inline-flex items-start gap-1 rounded-lg px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset",
          tone === "green" ? "bg-brand-50 text-brand-800 ring-brand-100" : tone === "red" ? "bg-red-50 text-red-700 ring-red-200/70" : "bg-amber-50 text-amber-800 ring-amber-200/70")}>
          <ImageIcon className="mt-0.5 size-3 shrink-0" />{label}</span>
        {v.issues.length > 0 && <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-zinc-500">{v.issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      </div>
    </div>
  );
}
