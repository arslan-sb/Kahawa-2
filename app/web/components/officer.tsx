"use client";
// Officer dashboard. AI sorts and flags; only the officer releases answers. Village only, never farmer names.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, BookOpen, Check, CheckCircle2, ChevronRight, CircleHelp, Inbox, Loader2, MapPin, Mic, Pencil,
  Radio, Send, ShieldCheck, Sprout, Users, XCircle,
} from "lucide-react";
import { api, FAILSAFE_EN, FAILSAFE_SW, type Answer, type EvidenceSpan, type Farmer, type Pattern, type Report, type Source } from "@/lib/api";
import { ago, isoWeek, problem, PROBLEMS } from "@/lib/format";
import { Badge, Bilingual, Button, Card, ProblemName, Synthetic, cn } from "./ui";
import { useFeedback } from "./feedback";

type Tab = "inbox" | "signals" | "library";
type Filter = "needs" | "done" | "all";
const isNeeds = (r: Report) => r.status === "needs_officer";

/* ---------- plain-language "why is this here" ---------- */
type Why = { tone: "amber" | "red" | "green" | "blue" | "violet"; icon: typeof AlertTriangle; title: string; detail: string };
function why(r: Report): Why {
  const reason = r.reason || "";
  if (r.confirmation === "no") return { tone: "red", icon: XCircle, title: "Farmer said “no” to our guess", detail: "We asked “Did you say …?” and the farmer pressed 2. The fail-safe was sent. Please call." };
  if (r.confirmation === "pending") return { tone: "blue", icon: CircleHelp, title: "Waiting for the farmer to press 1 or 2", detail: "We asked the farmer to confirm a close word match. If the call ended, nothing was sent yet." };
  if (r.status === "answered") return { tone: "green", icon: CheckCircle2, title: "You sent an answer", detail: "An officer-approved answer was released to this farmer by SMS." };
  if (r.status === "auto_answered") return r.confirmation === "yes"
    ? { tone: "green", icon: CheckCircle2, title: "Answered, farmer confirmed", detail: "Close word match; the farmer pressed 1, then the approved answer was sent." }
    : { tone: "green", icon: CheckCircle2, title: "Answered automatically", detail: "Exact problem words and an approved answer, so it was sent right away." };
  // Language gate (master 2e68714): not clearly Swahili -> extraction skipped, fail-safe, officer calls.
  const a = (r.asr || {}) as { lang_ok?: boolean; language?: string; language_name?: string; sw_prob?: number };
  if (a.lang_ok === false) {
    const p = Number(a.sw_prob ?? 0).toFixed(2);
    return a.language === "sw"
      ? { tone: "red", icon: AlertTriangle, title: `Language unclear (Swahili p=${p})`, detail: "The voice note was not clearly Swahili, so no words were matched. The fail-safe was sent. Please call." }
      : { tone: "red", icon: AlertTriangle, title: `Other language: ${a.language_name || a.language || "?"}`, detail: `Not Swahili (Swahili p=${p}), so no words were matched. The fail-safe was sent. Please call.` };
  }
  if (/^Low speech/i.test(reason)) return { tone: "amber", icon: Mic, title: "Audio was unclear", detail: "Speech recognition was not confident. The fail-safe was sent. Please call." };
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

export default function OfficerApp() {
  const { toast, confirm, dialogOpen } = useFeedback();
  const [tab, setTab] = useState<Tab>("inbox");
  const [filter, setFilter] = useState<Filter>("needs");
  const [reports, setReports] = useState<Report[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [now, setNow] = useState(Date.now());
  const [warned, setWarned] = useState<Record<string, { n: number; at: string }>>({});
  const dialogRef = useRef(dialogOpen); dialogRef.current = dialogOpen;

  const load = useCallback(async () => {
    if (dialogRef.current) return; // don't shift the screen under an open confirm dialog
    const [r, a, p] = await Promise.allSettled([api.reports(), api.answers(), api.patterns()]);
    if (r.status === "fulfilled") setReports(r.value);
    if (a.status === "fulfilled") setAnswers(a.value);
    if (p.status === "fulfilled") setPatterns(p.value);
    setOnline(r.status === "fulfilled" && a.status === "fulfilled" && p.status === "fulfilled");
    setUpdated(new Date()); setNow(Date.now());
  }, []);
  useEffect(() => {
    const h = location.hash.slice(1); if (h === "signals" || h === "library") setTab(h);
    api.farmers().then(setFarmers).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);
  const go = (t: Tab) => { setTab(t); history.replaceState(null, "", "#" + t); };

  const needs = reports.filter(isNeeds).length;
  const drafts = answers.filter(a => a.status !== "approved").length;
  const openReport = (id: string) => {
    const r = reports.find(x => x.id === id);
    if (r && filter !== "all" && (filter === "needs") !== isNeeds(r)) setFilter("all");
    setSel(id); go("inbox");
  };

  const nav: [Tab, string, typeof Inbox, number, boolean][] = [
    ["inbox", "Inbox", Inbox, needs, needs > 0],
    ["signals", "Triage signals", Radio, patterns.length, patterns.length > 0],
    ["library", "Answer library", BookOpen, drafts, false],
  ];

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      {/* sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200/80 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 pb-6 pt-5">
          <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-600 to-brand-800 text-white shadow-sm"><Sprout className="size-5" /></div>
          <div className="leading-tight"><p className="text-[15px] font-semibold tracking-tight">Kahawa</p><p className="text-[11.5px] text-zinc-500">Ondera Coffee Cooperative</p></div>
        </div>
        <nav className="space-y-0.5 px-3">
          {nav.map(([t, label, Icon, n, hot]) => (
            <button key={t} onClick={() => go(t)} className={cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition",
              tab === t ? "bg-zinc-100 text-zinc-900" : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800")}>
              <Icon className="size-4" />{label}
              <span className={cn("ml-auto min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold",
                hot ? "bg-orange-500 text-white" : "bg-zinc-100 text-zinc-500")}>{t === "library" && n ? `${n} draft${n > 1 ? "s" : ""}` : n}</span>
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
          <p className="px-1 text-[11px] leading-relaxed text-zinc-400">Runs offline on this laptop. Seed data is <span className="font-medium text-violet-600">SYNTHETIC</span>.</p>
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
        {tab === "signals" && <SignalsView {...{ patterns, answers, reports, farmers, warned, setWarned, openReport, toast, confirm }} />}
        {tab === "library" && <LibraryView {...{ answers, reload: load, toast, confirm }} />}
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
    .sort((a, b) => b.created_at.localeCompare(a.created_at)), [reports, filter]);
  const needs = reports.filter(isNeeds).length;
  const r = reports.find(x => x.id === sel) || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-end gap-4 px-6 pb-4 pt-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Farmer reports</h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">Village only, never names. “Needs you” got the fail-safe or is waiting for your decision.</p>
        </div>
        <div className="ml-auto flex rounded-lg bg-zinc-200/60 p-0.5">
          {([["needs", "Needs you", needs], ["done", "Answered", reports.length - needs], ["all", "All", reports.length]] as const).map(([f, l, n]) => (
            <button key={f} onClick={() => setFilter(f)} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium transition", filter === f ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800")}>
              {l} <span className="ml-0.5 text-zinc-400">{n}</span></button>))}
        </div>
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
              <button key={x.id} onClick={() => setSel(x.id)} className={cn("w-full rounded-xl bg-white p-3.5 text-left ring-1 transition",
                x.id === sel ? "ring-2 ring-brand-600 shadow-md shadow-brand-900/5" : "ring-zinc-200/80 hover:ring-zinc-300 hover:shadow-sm")}>
                <div className="flex items-center gap-2"><ProblemName k={x.problem} className="text-[14.5px]" /><span className="ml-auto shrink-0 text-[12px] text-zinc-400">{ago(x.created_at, now)}</span></div>
                <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-zinc-500"><MapPin className="size-3.5" />{x.village || "Unknown village"}<span className="text-zinc-300">·</span>#{x.id}{x.synthetic && <Synthetic />}</div>
                <p className="mt-2 line-clamp-1 text-[13px] text-zinc-600">{x.transcript ? `“${x.transcript}”` : <i className="text-zinc-400">No speech heard</i>}</p>
                <div className="mt-2.5"><Badge tone={w.tone}><w.icon className="size-3" />{w.title}</Badge></div>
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-t border-zinc-100 px-6 py-5"><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{title}</h3>{children}</section>;
}

function Detail({ r, answers, now, back, go, reload, toast, confirm }: {
  r: Report; answers: Answer[]; now: number; back: () => void; go: (t: Tab) => void; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const w = why(r), src = r.source || {}, spans = r.evidence_spans || [];
  const ev = (f: string) => spans.filter(s => fcls(s.field) === f).map(s => `“${s.text}”`).join(", ");
  const used = r.answer_id ? answers.find(a => a.id === r.answer_id) : null;
  const syms = r.symptom_tags || [];
  const done = !isNeeds(r);

  const advice = answers.filter(a => a.kind !== "warning"); // village warnings are sent from the Signals tab
  const same = advice.filter(a => a.problem === r.problem);
  const others = advice.filter(a => a.problem !== r.problem && a.status === "approved");
  const [choice, setChoice] = useState<string | null>(() => same.find(a => a.status === "approved")?.id ?? null);
  const [sending, setSending] = useState(false);
  const [showAll, setShowAll] = useState(!same.some(a => a.status === "approved"));
  const [open, setOpen] = useState(!done);
  const chosen = answers.find(a => a.id === choice);
  const draftOnly = same.length > 0 && !same.some(a => a.status === "approved");

  const doSend = async () => {
    if (!chosen) return;
    const ok = await confirm({ title: "Send this answer?", ok: "Send SMS",
      body: <><p>To the farmer of report #{r.id} in <b className="text-zinc-900">{r.village || "unknown village"}</b>. The name stays hidden.</p><Bilingual className="mt-3" sw={chosen.text_sw} en={chosen.text_en} /></> });
    if (!ok) return;
    setSending(true);
    try { await api.release(r.id, chosen.id); toast(`Answer sent by SMS to the farmer in ${r.village || "the village"}.`, "ok"); await reload(); }
    catch (e) { toast("Could not send: " + (e as Error).message, "err"); }
    finally { setSending(false); }
  };

  const Opt = ({ a }: { a: Answer }) => {
    const off = a.status !== "approved";
    return (
      <label className={cn("flex gap-3 rounded-xl p-3.5 ring-1 transition", off ? "cursor-not-allowed bg-zinc-50 opacity-70 ring-zinc-200" : "cursor-pointer",
        !off && choice === a.id ? "bg-brand-50/50 ring-2 ring-brand-600" : !off && "ring-zinc-200 hover:ring-zinc-300")}>
        <input type="radio" name={`ans-${r.id}`} className="mt-1 size-4 accent-brand-700" disabled={off} checked={choice === a.id} onChange={() => setChoice(a.id)} />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5"><ProblemName k={a.problem} className="text-[13.5px]" />
            {off ? <Badge>Draft: approve in library first</Badge> : <Badge tone="green"><Check className="size-3" />Approved</Badge>}</div>
          <p className="text-[14px] font-medium leading-relaxed text-zinc-900">{a.text_sw}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">{a.text_en}</p>
        </div>
      </label>);
  };

  return (
    <Card className="fv-in overflow-hidden">
      <div className="flex items-start gap-3 px-6 pb-5 pt-6">
        <Button variant="secondary" size="sm" className="md:hidden" onClick={back}><ArrowLeft className="size-4" />Back</Button>
        <div className="min-w-0 flex-1">
          <h2 className="text-[22px] tracking-tight"><ProblemName k={r.problem} /></h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-zinc-500">
            <span className="flex items-center gap-1 font-medium text-zinc-800"><MapPin className="size-3.5" />{r.village || "Unknown village"}</span>
            <span>·</span>{ago(r.created_at, now)}<span>·</span>{INPUT[r.input || ""] || r.input}<span>·</span>#{r.id}{r.synthetic && <Synthetic />}
          </p>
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
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-5">
          {[["Problem", problem(r.problem).en, src.problem, ev("problem")],
            ["Village", r.village || "–", src.location, ev("location")],
            ["Crop", r.crop && r.crop !== "unknown" ? r.crop : "–", src.crop, ev("crop")],
            ["Seen on", r.obs_date ? new Date(r.obs_date).toLocaleDateString([], { day: "numeric", month: "short" }) : "–", src.date, ev("date")],
            ["Symptoms", syms.map(s => s.replace(/_/g, " ")).join(", ") || "–", syms.length ? "lexicon" : null, ev("symptom")],
          ].map(([k, v, s, e]) => (
            <div key={k as string} className="rounded-xl p-3 ring-1 ring-zinc-200/80">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">{k as string}</p>
              <p className="mb-2 mt-1 text-[14.5px] font-semibold">{v as string}</p>
              {k === "Seen on" && !s ? <Badge tone="outline">Call date</Badge> : <SourceBadge s={s as Source} />}
              {e && <p className="mt-1.5 text-[11.5px] text-zinc-500">Heard {e as string}</p>}
            </div>))}
        </div>
      </Section>

      <Section title="What the farmer has been told">
        {r.confirmation === "pending" ? <p className="text-sm text-zinc-500">Asked “Did you say: {problem(r.problem).sw}? Press 1 yes / 2 no.” No answer sent yet.</p>
          : r.failsafe ? <Bilingual sw={FAILSAFE_SW} en={FAILSAFE_EN} />
          : used ? <Bilingual sw={used.text_sw} en={used.text_en} /> : <p className="text-sm text-zinc-500">Nothing sent yet.</p>}
      </Section>

      <section className="border-t border-zinc-100 bg-zinc-50/60 px-6 py-5">
        <button onClick={() => setOpen(o => !o)} disabled={!done} className="mb-3 flex w-full items-center text-[11px] font-semibold uppercase tracking-wider text-zinc-400 disabled:cursor-default">
          {done ? "Send another answer (optional)" : "Send a checked answer"}{done && <ChevronRight className={cn("ml-1 size-3.5 transition", open && "rotate-90")} />}
        </button>
        {open && (
          <>
            <div className="space-y-2">
              {same.length ? same.map(a => <Opt key={a.id} a={a} />)
                : <p className="text-sm text-zinc-500">No library answer for “{problem(r.problem).en}”. Call the farmer, or pick another approved answer below.</p>}
            </div>
            {draftOnly && <button onClick={() => go("library")} className="mt-2.5 text-[13px] font-medium text-brand-700 hover:underline">Open the answer library to review and approve it →</button>}
            {others.length > 0 && (
              <div className="mt-3">
                <button onClick={() => setShowAll(s => !s)} className="flex items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-zinc-900">
                  <ChevronRight className={cn("size-4 transition", showAll && "rotate-90")} />Other approved answers ({others.length})</button>
                {showAll && <div className="mt-2 space-y-2">{others.map(a => <Opt key={a.id} a={a} />)}</div>}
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

/* ================= SIGNALS ================= */
function SignalsView({ patterns, answers, reports, farmers, warned, setWarned, openReport, toast, confirm }: {
  patterns: Pattern[]; answers: Answer[]; reports: Report[]; farmers: Farmer[]; warned: Record<string, { n: number; at: string }>;
  setWarned: React.Dispatch<React.SetStateAction<Record<string, { n: number; at: string }>>>; openReport: (id: string) => void; toast: FB["toast"]; confirm: FB["confirm"];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const thisWeek = isoWeek();
  const warnFor = (p: string) => answers.find(a => a.kind === "warning" && a.problem === p && a.status === "approved");
  const send = async (p: Pattern) => {
    const w = warnFor(p.problem); if (!w) return;
    const farms = farmers.filter(f => f.village === p.village).length;
    const ok = await confirm({ title: `Warn all farms in ${p.village}?`, ok: `Send to ${farms || "all"} farms`, tone: "warn",
      body: <><p>Every registered farm in <b className="text-zinc-900">{p.village}</b> gets this SMS. Only send after you have checked the reports.</p><Bilingual className="mt-3" sw={w.text_sw} en={w.text_en} /></> });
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
                        return <button key={id} onClick={() => openReport(id)} className="rounded-full bg-zinc-50 px-2.5 py-1 text-[12.5px] font-medium ring-1 ring-zinc-200 hover:ring-brand-600 hover:text-brand-700">#{id}{r?.synthetic && <span className="ml-1 text-violet-600">· synthetic</span>}</button>;
                      })}
                    </div>
                  </div>
                  {w ? <div><p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Approved village warning</p><Bilingual sw={w.text_sw} en={w.text_en} /></div>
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
    </div>
  );
}

/* ================= LIBRARY ================= */
function LibraryView({ answers, reload, toast, confirm }: { answers: Answer[]; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"] }) {
  const [f, setF] = useState<"all" | "draft" | "approved">("all");
  const order = Object.keys(PROBLEMS);
  const drafts = answers.filter(a => a.status !== "approved").length;
  const list = answers.filter(a => f === "all" || (f === "approved" ? a.status === "approved" : a.status !== "approved"))
    .sort((a, b) => Number(a.status === "approved") - Number(b.status === "approved") || order.indexOf(a.problem) - order.indexOf(b.problem) || a.kind.localeCompare(b.kind));
  return (
    <div className="thin-scroll flex-1 overflow-y-auto px-6 pb-8 pt-6">
      <div className="flex flex-wrap items-end gap-4">
        <div><h1 className="text-[22px] font-semibold tracking-tight">Answer library</h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">The only texts Kahawa can ever send to farmers. Nothing is generated. Drafts are never sent.</p></div>
        <div className="ml-auto flex rounded-lg bg-zinc-200/60 p-0.5">
          {([["all", "All", answers.length], ["draft", "Drafts", drafts], ["approved", "Approved", answers.length - drafts]] as const).map(([k, l, n]) => (
            <button key={k} onClick={() => setF(k)} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium transition", f === k ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800")}>
              {l} <span className="ml-0.5 text-zinc-400">{n}</span></button>))}
        </div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        {list.map(a => <AnswerCard key={a.id} a={a} reload={reload} toast={toast} confirm={confirm} />)}
      </div>
    </div>
  );
}

function AnswerCard({ a, reload, toast, confirm }: { a: Answer; reload: () => Promise<void>; toast: FB["toast"]; confirm: FB["confirm"] }) {
  const [edit, setEdit] = useState(false);
  const [sw, setSw] = useState(a.text_sw);
  const [en, setEn] = useState(a.text_en);
  const [busy, setBusy] = useState(false);
  const appr = a.status === "approved";
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try { await fn(); toast(msg, "ok"); setEdit(false); await reload(); }
    catch (e) { toast("Could not save: " + (e as Error).message, "err"); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!(await confirm({ title: "Approve this answer?", ok: "Approve",
      body: <><p>After approval, Kahawa may send it <b className="text-zinc-900">automatically</b> to farmers who clearly report “{problem(a.problem).en}”.</p><Bilingual className="mt-3" sw={a.text_sw} en={a.text_en} /></> }))) return;
    run(() => api.editAnswer(a.id, { status: "approved" }), "Approved. It can now be sent to farmers.");
  };
  const toDraft = async () => {
    if (!(await confirm({ title: "Move back to draft?", ok: "Move to draft", tone: "danger",
      body: <p>Kahawa will stop sending this answer. Farmers reporting “{problem(a.problem).en}” will get the fail-safe and appear in your inbox.</p> }))) return;
    run(() => api.editAnswer(a.id, { status: "draft" }), "Moved to draft. It will not be sent.");
  };
  return (
    <Card className={cn("flex flex-col gap-3 p-5", !appr && "bg-white/70 ring-zinc-300 [border-style:dashed]")}>
      <div className="flex flex-wrap items-center gap-2">
        <ProblemName k={a.problem} className="text-[15px]" />
        <Badge tone="outline">{a.kind === "warning" ? "Village warning" : "Advice"}</Badge>
        {appr ? <Badge tone="green"><Check className="size-3" />Approved</Badge> : <Badge>Draft · never sent</Badge>}
        {a.edited && <Badge tone="blue">Edited by officer</Badge>}
      </div>
      {edit ? (
        <>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Swahili · sent to farmers
            <textarea value={sw} onChange={e => setSw(e.target.value)} rows={4} className="mt-1.5 w-full rounded-lg p-3 text-sm font-normal normal-case tracking-normal text-zinc-900 ring-1 ring-zinc-300 focus:outline-none focus:ring-2 focus:ring-brand-600" /></label>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">English · for the officer
            <textarea value={en} onChange={e => setEn(e.target.value)} rows={3} className="mt-1.5 w-full rounded-lg p-3 text-sm font-normal normal-case tracking-normal text-zinc-900 ring-1 ring-zinc-300 focus:outline-none focus:ring-2 focus:ring-brand-600" /></label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || !sw.trim()} onClick={() => run(() => api.editAnswer(a.id, { text_sw: sw.trim(), text_en: en.trim() }), "Answer saved.")}><Check className="size-3.5" />Save</Button>
            <Button size="sm" variant="secondary" onClick={() => { setEdit(false); setSw(a.text_sw); setEn(a.text_en); }}>Cancel</Button>
            {appr && <span className="text-xs text-zinc-500">Stays approved after saving.</span>}
          </div>
        </>
      ) : (
        <>
          <p className="text-[14.5px] font-medium leading-relaxed text-zinc-900"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">SW</span>{a.text_sw}</p>
          <p className="text-[13px] leading-relaxed text-zinc-500"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">EN</span>{a.text_en}</p>
          {a.source && <p className="text-[11.5px] text-zinc-400">Source: {a.source}</p>}
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            {!appr && <Button size="sm" onClick={approve} disabled={busy}><Check className="size-3.5" />Approve</Button>}
            <Button size="sm" variant="secondary" onClick={() => { setSw(a.text_sw); setEn(a.text_en); setEdit(true); }}><Pencil className="size-3.5" />Edit</Button>
            {appr && <Button size="sm" variant="ghost" onClick={toDraft} disabled={busy}>Move back to draft</Button>}
          </div>
        </>
      )}
    </Card>
  );
}
