"use client";
// Noor's basic phone: a SIMULATED GSM call + SMS. In reality this is a normal voice call, no internet.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Check, CheckCheck, ChevronDown, FileAudio, HelpCircle, Mail, MessageSquare, Mic, Pause, Phone as PhoneIcon,
  PhoneOff, Play, RotateCcw, Send, Sprout, Square, Type, WifiOff, Wrench,
} from "lucide-react";
import { api, type CallResult, type Farmer, type Sms } from "@/lib/api";
import { ago, mmss, problem } from "@/lib/format";
import { Badge, Button, Card, Spinner, cn } from "./ui";
import { useFeedback } from "./feedback";

const MAX_SEC = 60;
type Input = { audio?: Blob; filename?: string; text?: string };
type View =
  | { t: "home" } | { t: "calling" } | { t: "consent" } | { t: "consenting" } | { t: "declined" }
  | { t: "ready"; note?: string } | { t: "recording" } | { t: "review"; blob: Blob; secs: number }
  | { t: "processing"; audio: boolean; step: 2 | 3 } | { t: "confirm"; r: CallResult } | { t: "confirming"; r: CallResult }
  | { t: "result"; r: CallResult } | { t: "error"; detail: string } | { t: "ended"; dur: number } | { t: "inbox" };

// Outcomes measured with the real offline ASR on these synthetic clips.
const CLIPS = [
  { id: "D5", title: "Leaf rust, Ondera Juu", out: "Checked answer right away", tone: "green" as const },
  { id: "D1", title: "Leaf rust, Noor speaking", out: "Asks “Did you say…?” → press 1", tone: "blue" as const },
  { id: "D2", title: "Holes in berries", out: "Fail-safe, officer checks", tone: "amber" as const },
  { id: "D3", title: "Drought", out: "Fail-safe, officer queue", tone: "amber" as const },
  { id: "D4", title: "Vague, unknown problem", out: "Fail-safe, officer queue", tone: "amber" as const },
];
const SAMPLES = [
  ["Leaf rust", "Jana nimeona kutu ya kahawa na madoa ya njano kwenye majani ya kahawa huko Ondera Juu."],
  ["Near-match (1/2)", "Kahawa yangu inakutu ye kahawa."],
  ["Vague → fail-safe", "Shamba langu lina shida fulani, sijui ni nini."],
  ["Berry borer", "Kuna mashimo kwenye matunda ya kahawa, na wadudu wadogo ndani."],
];
const SMS_KIND: Record<string, [string, string]> = {
  answer: ["Jibu", "Answer"], failsafe: ["Afisa atakupigia", "Officer will call"], warning: ["Tahadhari", "Warning"], confirmation: ["Uthibitisho", "Confirmation"],
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export default function PhoneApp({ embed = false }: { embed?: boolean }) {
  const { toast, confirm } = useFeedback();
  const [farmer, setFarmer] = useState("F001");
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [view, setView] = useState<View>({ t: "home" });
  const [callT0, setCallT0] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [sms, setSms] = useState<Sms[]>([]);
  const [unread, setUnread] = useState(0);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [notif, setNotif] = useState<Sms | null>(null);
  const [last, setLast] = useState<CallResult | null>(null);
  const [toolsOpen, setToolsOpen] = useState(!embed);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const viewRef = useRef(view); viewRef.current = view;
  const farmerRef = useRef(farmer); farmerRef.current = farmer;
  const pending = useRef<Input | null>(null);
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; discard: boolean; timer?: ReturnType<typeof setInterval>; raf?: number; ac?: AudioContext } | null>(null);
  const recSecs = useRef(0);
  const meter = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<number>>(new Set());
  const firstPoll = useRef(true);

  const inCall = callT0 > 0;
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  /* ---------- SMS polling ---------- */
  const poll = useCallback(async () => {
    const fid = farmerRef.current;
    try {
      const list = await api.sms(fid);
      if (fid !== farmerRef.current) return;
      const neu = list.filter(m => !seen.current.has(m.id));
      neu.forEach(m => seen.current.add(m.id));
      setSms(list);
      if (!firstPoll.current && neu.length) {
        setFresh(f => new Set([...f, ...neu.map(m => m.id)]));
        if (viewRef.current.t !== "inbox") setUnread(u => u + neu.length);
        setNotif(neu[0]);
        setTimeout(() => setNotif(n => (n?.id === neu[0].id ? null : n)), 5500);
      }
      firstPoll.current = false;
    } catch { /* backend down: keep last list */ }
  }, []);
  useEffect(() => { const t = setInterval(poll, 2500); return () => clearInterval(t); }, [poll]);
  const resetInbox = useCallback(() => {
    seen.current = new Set(); firstPoll.current = true; setSms([]); setUnread(0); setFresh(new Set()); setNotif(null); poll();
  }, [poll]);
  useEffect(() => {
    api.farmers().then(setFarmers).catch(() => {});
    resetInbox();
  }, [resetInbox]);

  /* ---------- call flow ---------- */
  const stopAudio = useRef<() => void>(() => {});
  const stopRecording = useCallback((discard: boolean) => {
    const r = rec.current; if (!r) return;
    r.discard = discard; clearInterval(r.timer);
    if (r.mr.state !== "inactive") r.mr.stop();
  }, []);
  const endCall = useCallback((silent = false) => {
    stopRecording(true); stopAudio.current();
    pending.current = null;
    const dur = callT0 ? Math.floor((Date.now() - callT0) / 1000) : 0;
    const was = callT0 > 0;
    setCallT0(0);
    if (!was || silent) return setView({ t: "home" });
    setView({ t: "ended", dur });
    setTimeout(() => setView(v => (v.t === "ended" ? { t: "home" } : v)), 1600);
  }, [callT0, stopRecording]);

  const send = useCallback(async (p: Input) => {
    if (!callT0) setCallT0(Date.now());
    const audio = !!p.audio;
    setView({ t: "processing", audio, step: audio ? 2 : 3 });
    const fd = new FormData();
    fd.append("farmer_id", farmerRef.current);
    if (p.audio) fd.append("audio", p.audio, p.filename || "note.webm"); else fd.append("text", p.text || "");
    try {
      const r = await api.report(fd);
      if (audio) { setView({ t: "processing", audio, step: 3 }); await wait(550); }
      setLast(r);
      setView(r.needs_confirmation ? { t: "confirm", r } : { t: "result", r });
      poll();
    } catch (e) {
      const err = e as { status?: number; message: string };
      if (err.status === 403) { pending.current = p; return setView({ t: "consent" }); }
      setView({ t: "error", detail: err.message });
    }
  }, [callT0, poll]);

  const startCall = useCallback(async () => {
    if (callT0) return;
    setCallT0(Date.now());
    setView({ t: "calling" });
    const [st] = await Promise.all([api.callStatus(farmerRef.current).catch(() => null), wait(1100)]);
    if (viewRef.current.t !== "calling") return;
    setView(st?.consented ? { t: "ready" } : { t: "consent" });
  }, [callT0]);

  const agree = useCallback(async () => {
    if (viewRef.current.t !== "consent") return;
    setView({ t: "consenting" });
    try { await api.consent(farmerRef.current); }
    catch (e) { return setView({ t: "error", detail: "Consent could not be saved: " + (e as Error).message }); }
    if (pending.current) { const p = pending.current; pending.current = null; return send(p); }
    setView({ t: "ready" });
  }, [send]);
  const decline = useCallback(() => {
    setView({ t: "declined" });
    setTimeout(() => { if (viewRef.current.t === "declined") { setCallT0(0); setView({ t: "home" }); } }, 2600);
  }, []);

  const micProblem = useCallback((why: string) => {
    setView({ t: "ready", note: why });
    setToolsOpen(true);
    toast("Microphone not available. Use a voice clip or typed text in Presenter tools.", "err");
  }, [toast]);

  const startRecording = useCallback(async () => {
    if (viewRef.current.t !== "ready") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return micProblem("This browser cannot record here (needs localhost or https).");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return micProblem("The microphone is blocked or missing."); }
    // beep, then record
    try {
      const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain();
      o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.35);
      await wait(450); ac.close();
    } catch { /* no audio output */ }
    if (viewRef.current.t !== "ready") { stream.getTracks().forEach(t => t.stop()); return; }
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find(m => MediaRecorder.isTypeSupported?.(m));
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    const ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 256; ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    const t0 = Date.now();
    rec.current = { mr, stream, discard: false, ac };
    mr.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    mr.onstop = () => {
      const r = rec.current; rec.current = null;
      if (r?.raf) cancelAnimationFrame(r.raf);
      clearInterval(r?.timer); stream.getTracks().forEach(t => t.stop()); ac.close();
      if (r?.discard) return;
      const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
      if (!blob.size) return setView({ t: "ready", note: "Nothing was recorded. Try again. · Hakuna sauti iliyorekodiwa." });
      setView({ t: "review", blob, secs: (Date.now() - t0) / 1000 });
    };
    mr.start();
    recSecs.current = 0;
    setView({ t: "recording" });
    const draw = () => {
      an.getByteFrequencyData(buf);
      meter.current?.querySelectorAll("i").forEach((b, i) => { (b as HTMLElement).style.height = Math.max(4, (buf[2 + i * 3] / 255) * 30) + "px"; });
      if (rec.current) rec.current.raf = requestAnimationFrame(draw);
    };
    draw();
    rec.current.timer = setInterval(() => {
      recSecs.current = (Date.now() - t0) / 1000;
      setNow(Date.now());
      if (recSecs.current >= MAX_SEC) stopRecording(false);
    }, 200);
  }, [micProblem, stopRecording]);

  const answerConfirm = useCallback(async (yes: boolean) => {
    const v = viewRef.current; if (v.t !== "confirm") return;
    setView({ t: "confirming", r: v.r });
    try {
      const c = await api.confirm(v.r.report_id, yes);
      const merged = { ...v.r, ...c, needs_confirmation: false } as CallResult;
      setLast(merged); setView({ t: "result", r: merged }); poll();
    } catch (e) { setView({ t: "error", detail: (e as Error).message }); }
  }, [poll]);

  const openInbox = useCallback(() => { if (callT0) return; setUnread(0); setView({ t: "inbox" }); setTimeout(() => setFresh(new Set()), 4500); }, [callT0]);

  /* ---------- presenter ---------- */
  const presenterSend = useCallback(async (p: Input) => {
    const t = viewRef.current.t;
    if (["processing", "consenting", "confirming", "calling"].includes(t)) return toast("Wait for the current call step to finish.");
    stopRecording(true); stopAudio.current();
    if (!callT0) setCallT0(Date.now());
    const st = await api.callStatus(farmerRef.current).catch(() => ({ consented: true }));
    if (!st.consented) { pending.current = p; return setView({ t: "consent" }); }
    send(p);
  }, [callT0, send, stopRecording, toast]);
  const playClip = async (id: string) => {
    try {
      const r = await fetch(`/data/demo_audio/SYNTHETIC_${id}.wav`);
      if (!r.ok) throw new Error(`clip not found (${r.status})`);
      presenterSend({ audio: await r.blob(), filename: `SYNTHETIC_${id}.wav` });
    } catch (e) { toast("Could not load clip: " + (e as Error).message, "err"); }
  };
  const doReset = async () => {
    if (!(await confirm({ title: "Reset demo data?", ok: "Reset", tone: "danger",
      body: "Deletes new reports and SMS, restores the synthetic seed reports, and Noor will be asked for consent again." }))) return;
    try { await api.reset(); endCall(true); resetInbox(); setLast(null); toast("Demo data reset.", "ok"); }
    catch (e) { toast("Reset failed: " + (e as Error).message, "err"); }
  };

  /* ---------- keypad bindings for the current view ---------- */
  const keys: Partial<Record<string, () => void>> = ((): Partial<Record<string, () => void>> => {
    const end = () => endCall();
    switch (view.t) {
      case "home": return { call: startCall, sms: openInbox };
      case "calling": return { end };
      case "consent": return { "1": agree, "2": decline, end };
      case "ready": return { call: startRecording, end };
      case "recording": return { call: () => stopRecording(false), end };
      case "review": return { call: () => { stopAudio.current(); send({ audio: view.blob, filename: "note.webm" }); }, end };
      case "confirm": return { "1": () => answerConfirm(true), "2": () => answerConfirm(false), end };
      case "result": return { call: end, end };
      case "error": return { call: () => setView({ t: "ready" }), end };
      case "inbox": return { end: () => setView({ t: "home" }), sms: () => setView({ t: "home" }) };
      default: return {};
    }
  })();
  const keysRef = useRef(keys); keysRef.current = keys;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("textarea,input,select,[role=dialog]")) return;
      const k = e.key === "Enter" ? "call" : e.key === "Escape" ? "end" : /^[0-9*#]$/.test(e.key) ? e.key : null;
      const fn = k ? keysRef.current[k] : undefined; if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const changeFarmer = (id: string) => { setFarmer(id); farmerRef.current = id; endCall(true); resetInbox(); setLast(null); };

  /* ---------- render ---------- */
  const callSecs = callT0 ? Math.floor((now - callT0) / 1000) : 0;
  return (
    <div className={cn("mx-auto grid items-start gap-8", embed ? "max-w-[420px] grid-cols-1 gap-4 px-3 py-4" : "max-w-6xl grid-cols-1 px-5 py-8 lg:grid-cols-[1fr_400px]")}>
      <div className="flex flex-col items-center gap-4">
        <div className={cn("inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-[12.5px] text-zinc-500 ring-1 ring-zinc-200", embed && "hidden")}>
          <WifiOff className="size-3.5" /><span><b className="font-medium text-zinc-800">Simulated basic-phone call.</b> In reality: a normal voice call + SMS.</span>
        </div>

        {/* device */}
        <div className="relative w-[340px] max-w-full rounded-[3rem] bg-gradient-to-b from-zinc-700 via-zinc-900 to-black p-3 pb-6 shadow-[0_40px_80px_-20px_rgba(0,0,0,.45),inset_0_1px_0_rgba(255,255,255,.15)]">
          <div className="mx-auto mb-3 mt-1 h-1.5 w-16 rounded-full bg-black/70" />
          <div className="relative h-[470px] overflow-hidden rounded-[1.6rem] bg-[#fbfaf7] ring-4 ring-black">
            <div className="flex h-7 items-center justify-between bg-white/70 px-4 text-[11.5px] font-semibold tabular-nums text-zinc-700">
              <span className="flex items-end gap-[2px]">{[4, 6, 8, 11].map(h => <i key={h} className="w-[3px] rounded-sm bg-zinc-700" style={{ height: h }} />)}<span className="ml-1.5 font-medium">Safaricom</span></span>
              {inCall ? <span className="flex items-center gap-1 text-brand-700"><PhoneIcon className="size-3" />{mmss(callSecs)}</span>
                : <span>{new Date(now).toTimeString().slice(0, 5)}</span>}
              <span className="flex items-center gap-1">78%<span className="h-2.5 w-5 rounded-[3px] border border-zinc-600 p-[1px]"><span className="block h-full w-3/4 rounded-[1px] bg-zinc-700" /></span></span>
            </div>

            {/* SMS notification */}
            <button onClick={() => { setNotif(null); if (inCall) endCall(true); setUnread(0); setView({ t: "inbox" }); }}
              className={cn("absolute inset-x-2 top-2 z-10 rounded-2xl bg-zinc-900/95 p-3 text-left text-white shadow-2xl backdrop-blur transition-transform duration-500 ease-[cubic-bezier(.2,.9,.3,1.2)]",
                notif ? "translate-y-0" : "-translate-y-[130%]")}>
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400"><MessageSquare className="size-3" />SMS · Kahawa · {notif ? (SMS_KIND[notif.kind] || ["SMS"])[0] : ""}</div>
              <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug">{notif?.text_sw}</p>
            </button>

            <div key={view.t} className="fv-in flex h-[calc(100%-1.75rem)] flex-col gap-3 overflow-y-auto p-4 thin-scroll">
              <Screen view={view} sms={sms} fresh={fresh} unread={unread} recSecs={recSecs.current} meter={meter}
                on={{ startCall, openInbox, agree, decline, startRecording, stopRecording: () => stopRecording(false),
                  send: (b: Blob) => { stopAudio.current(); send({ audio: b, filename: "note.webm" }); },
                  again: () => { stopAudio.current(); setView({ t: "ready" }); }, answer: answerConfirm, end: () => endCall(), retry: () => setView({ t: "ready" }) }}
                stopAudio={stopAudio} now={now} />
            </div>
          </div>

          {/* keypad */}
          <div className="mt-4 px-2">
            <div className="mb-2.5 grid grid-cols-3 items-center gap-2.5">
              <Key k="call" live={!!keys.call} onPress={keys.call} className="bg-emerald-600 text-white hover:bg-emerald-500"><PhoneIcon className="size-4" /></Key>
              <Key k="sms" live={false} onPress={keys.sms ?? (!inCall ? openInbox : undefined)} className="mx-auto w-14 bg-zinc-700 text-zinc-200 hover:bg-zinc-600"><Mail className="size-4" /></Key>
              <Key k="end" live={!!keys.end} onPress={keys.end} className="bg-red-600 text-white hover:bg-red-500"><PhoneOff className="size-4" /></Key>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "+"], ["#", ""]].map(([d, l]) => (
                <Key key={d} k={d} live={!!keys[d]} onPress={keys[d]} className="bg-zinc-800 text-zinc-100 hover:bg-zinc-700">
                  <span className="text-[15px] font-semibold leading-none">{d}</span>
                  {l && <span className="text-[8px] font-semibold tracking-widest text-zinc-500">{l}</span>}
                </Key>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* presenter tools */}
      <Card className={cn("overflow-hidden", !embed && "lg:sticky lg:top-6")}>
        <button onClick={() => setToolsOpen(o => !o)} className="flex w-full items-center gap-2.5 px-5 py-4 text-left">
          <span className="grid size-8 place-items-center rounded-lg bg-zinc-100 text-zinc-600"><Wrench className="size-4" /></span>
          <span className="flex-1"><b className="block text-sm font-semibold">Presenter tools</b><span className="text-xs text-zinc-500">Not part of Noor’s phone. Drive the demo, or use if the mic fails.</span></span>
          <ChevronDown className={cn("size-4 text-zinc-400 transition-transform", toolsOpen && "rotate-180")} />
        </button>
        {toolsOpen && (
          <div className="space-y-6 border-t border-zinc-100 px-5 pb-5 pt-4">
            <label className="block">
              <span className="text-xs font-medium text-zinc-500">Whose phone is this?</span>
              <select value={farmer} onChange={e => changeFarmer(e.target.value)} className="mt-1.5 h-10 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600">
                {(farmers.length ? farmers : [{ farmer_id: "F001", name: "Noor", village: "Ondera Juu" }]).map(f =>
                  <option key={f.farmer_id} value={f.farmer_id}>{f.name} · {f.village}{f.farmer_id === "F001" ? " (demo)" : ""}</option>)}
              </select>
            </label>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"><FileAudio className="size-3.5" />Synthetic voice clips</h3>
              <div className="space-y-1.5">
                {CLIPS.map(c => (
                  <button key={c.id} onClick={() => playClip(c.id)} className="group flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 ring-zinc-200/70 transition hover:bg-zinc-50 hover:ring-zinc-300">
                    <span className="grid size-9 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{c.id}</span>
                    <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{c.title}</span><Badge tone={c.tone} className="mt-0.5">{c.out}</Badge></span>
                    <Play className="mr-1 size-4 text-zinc-300 group-hover:text-brand-700" />
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11.5px] text-violet-600">SYNTHETIC voices (Meta MMS-TTS). Not real farmers.</p>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"><Type className="size-3.5" />Type what the farmer says</h3>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {SAMPLES.map(([l, t]) => <button key={l} onClick={() => setText(t)} className="rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-zinc-200 hover:bg-zinc-50 hover:ring-brand-600">{l}</button>)}
              </div>
              <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder="Kahawa yangu ina kutu ya kahawa…"
                className="w-full resize-y rounded-lg p-3 text-sm ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600" />
              <Button className="mt-2 w-full" onClick={() => text.trim() ? presenterSend({ text: text.trim() }) : toast("Type something first, or pick a sample.")}><Send className="size-4" />Send as a call</Button>
            </section>

            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Upload an audio file</h3>
              <div className="flex gap-2">
                <input type="file" accept="audio/*" onChange={e => setFile(e.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium" />
                <Button variant="secondary" size="sm" onClick={() => file ? presenterSend({ audio: file, filename: file.name }) : toast("Choose an audio file first.")}>Send</Button>
              </div>
            </section>

            {last && (
              <section className="rounded-xl bg-zinc-50 p-3.5 ring-1 ring-zinc-200/70">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Last report · what the officer sees</h3>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
                  {[["Report", last.report_id], ["Heard", last.asr?.transcript || last.transcript_norm || "–"], ["Problem", problem(last.fields?.problem).en],
                    ["Village", last.fields?.location || "–"],
                    ["Outcome", last.needs_confirmation && !last.confirmation ? "asked farmer to confirm" : last.failsafe ? "fail-safe → officer inbox" : "checked answer sent"],
                    ["Why", last.reason || "–"]].map(([k, v]) => (
                    <div key={k} className="contents"><dt className="text-zinc-400">{k}</dt><dd className="break-words text-zinc-700">{v}</dd></div>))}
                </dl>
              </section>
            )}

            <Button variant="ghost" size="sm" onClick={doReset}><RotateCcw className="size-3.5" />Reset demo data</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function Key({ k, live, onPress, className, children }: { k: string; live: boolean; onPress?: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button aria-label={`key ${k}`} onClick={onPress} disabled={!onPress}
      className={cn("flex h-10 flex-col items-center justify-center gap-0.5 rounded-2xl shadow-[inset_0_-2px_0_rgba(0,0,0,.35)] transition active:translate-y-px disabled:cursor-default",
        live && "ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-900", className)}>
      {children}
    </button>
  );
}

/* ---------- screens ---------- */
function Bi({ sw, en, size = "md" }: { sw: string; en: string; size?: "sm" | "md" | "lg" }) {
  return (
    <div>
      <p className={cn("leading-snug tracking-tight text-zinc-900", size === "lg" ? "text-[21px] font-semibold" : size === "md" ? "text-[17px] font-semibold" : "text-[14.5px] font-medium leading-relaxed")}>{sw}</p>
      <p className="mt-1 text-[12.5px] leading-snug text-zinc-500">{en}</p>
    </div>
  );
}
function Ivr({ sw, en }: { sw: string; en: string }) {
  return (
    <div className="rounded-2xl bg-white p-3.5 ring-1 ring-zinc-200/80">
      <div className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
        <span className="fv-wave flex h-3 items-center gap-[2px]"><i /><i /><i /><i /></span>Kahawa · speaking
      </div>
      <Bi sw={sw} en={en} />
    </div>
  );
}
function PBtn({ onClick, tone = "brand", k, children, disabled }: { onClick?: () => void; tone?: "brand" | "grey" | "light"; k?: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left font-semibold transition active:scale-[.99] disabled:opacity-50",
      tone === "brand" && "bg-brand-700 text-white hover:bg-brand-800", tone === "grey" && "bg-zinc-600 text-white hover:bg-zinc-700",
      tone === "light" && "bg-white text-zinc-800 ring-1 ring-zinc-200 hover:bg-zinc-50")}>
      {k && <span className={cn("grid size-8 place-items-center rounded-lg text-base", tone === "light" ? "bg-zinc-100" : "bg-white/20")}>{k}</span>}
      <span className="flex-1 leading-tight">{children}</span>
    </button>
  );
}
const Sub = ({ children }: { children: React.ReactNode }) => <small className="block text-[12px] font-normal opacity-80">{children}</small>;

type On = {
  startCall: () => void; openInbox: () => void; agree: () => void; decline: () => void; startRecording: () => void; stopRecording: () => void;
  send: (b: Blob) => void; again: () => void; answer: (yes: boolean) => void; end: () => void; retry: () => void;
};
function Screen({ view, sms, fresh, unread, recSecs, meter, on, stopAudio, now }: {
  view: View; sms: Sms[]; fresh: Set<number>; unread: number; recSecs: number; meter: React.RefObject<HTMLDivElement | null>;
  on: On; stopAudio: React.RefObject<() => void>; now: number;
}) {
  switch (view.t) {
    case "home": return (
      <>
        <div className="mt-8 flex flex-col items-center text-center">
          <div className="grid size-16 place-items-center rounded-[1.25rem] bg-gradient-to-br from-brand-600 to-brand-800 text-white shadow-lg shadow-brand-900/25"><Sprout className="size-8" /></div>
          <h2 className="mt-4 text-[23px] font-bold tracking-tight">Kahawa</h2>
          <p className="text-[12.5px] leading-snug text-zinc-500">Ushirika wa Kahawa wa Ondera<br />Coffee cooperative hotline</p>
        </div>
        <div className="flex-1" />
        <PBtn onClick={on.startCall}><span className="flex items-center gap-2.5"><PhoneIcon className="size-5" /><span>Piga Kahawa<Sub>Call Kahawa · free</Sub></span></span></PBtn>
        <button onClick={on.openInbox} className="flex items-center gap-2.5 rounded-2xl bg-white p-3.5 text-left text-[15px] font-semibold ring-1 ring-zinc-200 hover:bg-zinc-50">
          <MessageSquare className="size-4.5 text-zinc-500" />Ujumbe <span className="font-normal text-zinc-400">· Messages</span>
          {unread > 0 && <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{unread}</span>}
        </button>
      </>);
    case "calling": return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <div className="relative grid size-28 place-items-center">
          <span className="fv-ring absolute inset-0 rounded-full border-2 border-brand-600" /><span className="fv-ring absolute inset-0 rounded-full border-2 border-brand-600 [animation-delay:.9s]" />
          <span className="grid size-[72px] place-items-center rounded-full bg-brand-700 text-white"><PhoneIcon className="size-7" /></span>
        </div>
        <div className="text-center"><Bi sw="Inapiga Kahawa…" en="Calling Kahawa…" size="lg" /></div>
      </div>);
    case "consent": case "consenting": return (
      <>
        <Ivr sw="Karibu Kahawa, huduma ya Ushirika wa Kahawa wa Ondera. Ujumbe wako utarekodiwa na kusikilizwa na afisa wa ugani. Jina lako halitaonyeshwa, kijiji tu. Bonyeza 1 kukubali."
          en="Welcome to Kahawa, the Ondera Coffee Cooperative's voice service. Your message will be recorded and heard by an extension officer. Your name will not be shown, only your village. Press 1 to agree." />
        <div className="flex-1" />
        <div className="grid grid-cols-2 gap-2.5">
          <PBtn k="1" onClick={on.agree} disabled={view.t === "consenting"}>Kubali<Sub>Agree</Sub></PBtn>
          <PBtn k="2" tone="grey" onClick={on.decline} disabled={view.t === "consenting"}>Hapana<Sub>No</Sub></PBtn>
        </div>
      </>);
    case "declined": return <div className="flex flex-1 items-center justify-center text-center"><Bi sw="Sawa. Hakuna kilichorekodiwa. Kwaheri." en="OK. Nothing was recorded. Goodbye." size="lg" /></div>;
    case "ready": return (
      <>
        <Ivr sw="Eleza ulichoona shambani baada ya mlio." en="After the beep, describe what you saw on your farm." />
        {view.note && <div className="rounded-xl bg-red-50 p-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{view.note} Use the presenter tools → voice clip or typed text.</div>}
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <button onClick={on.startRecording} className="grid size-32 place-items-center rounded-full bg-brand-700 text-white shadow-xl shadow-brand-900/30 transition hover:bg-brand-800 active:scale-95">
            <span className="flex flex-col items-center gap-1"><Mic className="size-9" /><span className="text-sm font-semibold">Rekodi</span><span className="-mt-1 text-[11px] opacity-80">Record</span></span>
          </button>
          <p className="text-[12px] text-zinc-500">Up to 1 minute · Hadi dakika 1</p>
        </div>
      </>);
    case "recording": {
      const C = 2 * Math.PI * 70, p = Math.min(recSecs / MAX_SEC, 1);
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <Bi sw="Inarekodi… ongea sasa" en="Recording… speak now" />
          <div className="relative size-40">
            <svg viewBox="0 0 160 160" className="absolute inset-0 -rotate-90"><circle cx="80" cy="80" r="70" fill="none" stroke="#e4e4e7" strokeWidth="7" />
              <circle cx="80" cy="80" r="70" fill="none" stroke="#dc2626" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - p)} className="transition-[stroke-dashoffset] duration-200" /></svg>
            <button onClick={on.stopRecording} className="fv-pulse absolute inset-4 grid place-items-center rounded-full bg-red-600 text-white">
              <span className="flex flex-col items-center gap-1"><Square className="size-8 fill-white" /><span className="text-sm font-semibold">Simamisha</span><span className="-mt-1 text-[11px] opacity-80">Stop</span></span>
            </button>
          </div>
          <p className="text-[28px] font-bold tabular-nums">{mmss(recSecs)} <span className="text-sm font-medium text-zinc-400">/ 1:00</span></p>
          <div ref={meter} className="flex h-8 items-center gap-[3px]">{Array.from({ length: 18 }, (_, i) => <i key={i} className="block h-1 w-1 rounded-full bg-red-500 transition-[height] duration-75" />)}</div>
        </div>);
    }
    case "review": return <Review blob={view.blob} secs={view.secs} on={on} stopAudio={stopAudio} />;
    case "processing": {
      const steps: [string, string, "done" | "doing" | "todo"][] = [
        ["Ujumbe umepokelewa", "Message received", "done"],
        ["Tunasikiliza", view.audio ? "Turning speech into text, offline" : "Typed text, no speech step", view.audio ? (view.step === 2 ? "doing" : "done") : "done"],
        ["Tunaangalia majibu", "Checking approved answers", view.step === 3 ? "doing" : "todo"],
      ];
      return (
        <>
          <div className="mt-2"><Bi sw="Asante. Tafadhali subiri…" en="Thank you. Please wait…" /></div>
          <ol className="mt-2 space-y-4">
            {steps.map(([sw, en, st]) => (
              <li key={sw} className={cn("flex items-start gap-3", st === "todo" && "opacity-40")}>
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", st === "done" ? "bg-brand-700 text-white" : "ring-2 ring-brand-600 text-brand-700")}>
                  {st === "done" ? <Check className="size-4" /> : st === "doing" ? <Spinner className="size-3.5" /> : null}
                </span>
                <span className="leading-tight"><b className="block text-[15px] font-semibold">{sw}</b><span className="text-[12.5px] text-zinc-500">{en}</span></span>
              </li>))}
          </ol>
        </>);
    }
    case "confirm": case "confirming": return (
      <>
        <div className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-200">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-700"><HelpCircle className="size-3.5" />Swali · Question</div>
          <Bi sw={view.r.confirm_sw || ""} en={view.r.confirm_en || ""} size="lg" />
        </div>
        <div className="flex-1" />
        <div className="grid grid-cols-2 gap-2.5">
          <PBtn k="1" onClick={() => on.answer(true)} disabled={view.t === "confirming"}>Ndiyo<Sub>Yes</Sub></PBtn>
          <PBtn k="2" tone="grey" onClick={() => on.answer(false)} disabled={view.t === "confirming"}>Hapana<Sub>No</Sub></PBtn>
        </div>
      </>);
    case "result": {
      const fs = view.r.failsafe;
      return (
        <>
          <div className={cn("rounded-2xl p-4 ring-1", fs ? "bg-amber-50 ring-amber-200" : "bg-brand-50 ring-brand-100")}>
            <div className={cn("mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider", fs ? "text-amber-700" : "text-brand-700")}>
              {fs ? <><AlertTriangle className="size-3.5" />Afisa atakupigia · Officer will call</> : <><CheckCheck className="size-3.5" />Jibu lililothibitishwa · Checked answer</>}
            </div>
            <Bi sw={view.r.reply_sw || ""} en={view.r.reply_en || ""} size={fs ? "lg" : "sm"} />
          </div>
          {fs && <p className="text-center text-[12.5px] text-zinc-500">Ujumbe wako umehifadhiwa kwa afisa.<br />Your message is saved for the officer.</p>}
          <p className="flex items-center justify-center gap-1.5 text-[12px] text-zinc-400"><MessageSquare className="size-3.5" />Pia imetumwa kwa SMS · Also sent by SMS</p>
          <div className="flex-1" />
          <PBtn tone="grey" onClick={on.end}>Maliza simu<Sub>End call</Sub></PBtn>
        </>);
    }
    case "error": return (
      <>
        <div className="rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-red-700"><AlertTriangle className="size-3.5" />Tatizo · Problem</div>
          <Bi sw="Samahani, kuna tatizo. Jaribu tena." en="Sorry, something went wrong. Please try again." />
        </div>
        <p className="break-words text-[12px] text-zinc-500">{view.detail}</p>
        <div className="flex-1" />
        <PBtn onClick={on.retry}>Jaribu tena<Sub>Try again</Sub></PBtn>
        <PBtn tone="light" onClick={on.end}>Maliza<Sub>End call</Sub></PBtn>
      </>);
    case "ended": return <div className="flex flex-1 items-center justify-center text-center"><Bi sw="Simu imekatika" en={`Call ended · ${mmss(view.dur)}`} size="lg" /></div>;
    case "inbox": return (
      <>
        <h2 className="flex items-center gap-2 text-[17px] font-bold"><MessageSquare className="size-4.5" />Ujumbe <span className="text-sm font-normal text-zinc-400">· Messages</span></h2>
        {!sms.length ? <div className="flex flex-1 flex-col items-center justify-center text-center text-zinc-400"><Mail className="mb-2 size-8" /><b className="text-zinc-700">Hakuna ujumbe bado</b><span className="text-sm">No messages yet</span></div>
          : sms.map(m => {
            const k = SMS_KIND[m.kind] || ["SMS", "SMS"];
            return (
              <div key={m.id} className={cn("rounded-2xl border-l-4 bg-white p-3 ring-1 ring-zinc-200/80", fresh.has(m.id) && "fv-flash",
                m.kind === "answer" ? "border-l-brand-600" : m.kind === "failsafe" ? "border-l-amber-500" : m.kind === "warning" ? "border-l-red-500 bg-red-50/40" : "border-l-sky-500")}>
                <div className="mb-1.5 flex justify-between text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400"><span>{m.kind === "warning" && "⚠ "}{k[0]} · {k[1]}</span><span>{ago(m.created_at, now)}</span></div>
                <Bi sw={m.text_sw} en={m.text_en} size="sm" />
              </div>);
          })}
      </>);
  }
}

function Review({ blob, secs, on, stopAudio }: { blob: Blob; secs: number; on: On; stopAudio: React.RefObject<() => void> }) {
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const el = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    const a = new Audio(url); el.current = a;
    a.onplay = () => setPlaying(true); a.onpause = a.onended = () => setPlaying(false);
    a.ontimeupdate = () => isFinite(a.duration) && a.duration && setPos(a.currentTime / a.duration);
    stopAudio.current = () => a.pause();
    return () => { a.pause(); URL.revokeObjectURL(url); };
  }, [blob, stopAudio]);
  return (
    <>
      <Bi sw="Sikiliza au tuma" en="Listen back, or send" />
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-zinc-200">
        <button onClick={() => (el.current?.paused ? el.current.play() : el.current?.pause())} className="grid size-11 place-items-center rounded-full bg-brand-700 text-white">
          {playing ? <Pause className="size-5 fill-white" /> : <Play className="ml-0.5 size-5 fill-white" />}
        </button>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-brand-600" style={{ width: `${pos * 100}%` }} /></div>
        <span className="text-xs tabular-nums text-zinc-500">{mmss(secs)}</span>
      </div>
      <div className="flex-1" />
      <PBtn onClick={() => on.send(blob)}><span className="flex items-center gap-2.5"><Send className="size-5" /><span>Tuma<Sub>Send to the cooperative</Sub></span></span></PBtn>
      <PBtn tone="light" onClick={on.again}><span className="flex items-center gap-2.5"><Mic className="size-5" /><span>Rekodi tena<Sub>Record again</Sub></span></span></PBtn>
    </>
  );
}
