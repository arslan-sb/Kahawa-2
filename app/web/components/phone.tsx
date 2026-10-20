"use client";
// A farmer's basic phone: a SIMULATED call + SMS. In reality this is a normal voice call, no internet.
// The call flow is driven by the server (app/callflow.py): consent → language → phone type (first call)
// → voice note → [Did you say …?] → trees affected → since when → done. Same flow a real phone line will use.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, Check, CheckCheck, ChevronDown, FileAudio, HelpCircle, ImageIcon, Mail, MessageSquare, Mic, Pause, Phone as PhoneIcon,
  PhoneOff, Play, RotateCcw, Send, Sprout, Square, Type, Upload, WifiOff, Wrench,
} from "lucide-react";
import { api, visualAidUrl, type CallResult, type CallView, type DemoClip, type Farmer, type Sms } from "@/lib/api";
import { LANG_NAME, ago, mmss, outcomeText, outcomeTone, problem } from "@/lib/format";
import { Badge, Button, Card, Linked, Spinner, cn } from "./ui";
import { useFeedback } from "./feedback";

const MAX_SEC = 60;
type Input = { audio?: Blob; filename?: string; text?: string; source?: "synthetic"; lang?: string };
type View =
  | { t: "home" } | { t: "calling" } | { t: "step"; v: CallView; busy?: boolean } | { t: "refused"; v: CallView }
  | { t: "ready"; v?: CallView; note?: string } | { t: "recording" } | { t: "review"; blob: Blob; secs: number }
  | { t: "processing"; audio: boolean; step: 2 | 3 } | { t: "confirm"; r: CallResult; busy?: boolean }
  | { t: "result"; r: CallResult; done?: CallView } | { t: "error"; detail: string } | { t: "ended"; dur: number } | { t: "inbox" };

// Typed samples (presenter tools): same pipeline as speech, without the speech-to-text step.
const SAMPLES: [string, string][] = [
  ["Twig borer (lg)", "Amatabi g'emmwanyi gakala e Kizinga, ndabye obutuli ku matabi."],
  ["Leaf rust (lg)", "Ebikoola biriko obuwunga bwa kyenvu wansi, e Lukolo."],
  ["Coffee wilt (lg)", "Omuti gwonna gukaze, ebikoola biwotoka. Emiti gifa."],
  ["Near-match (asks 1/2)", "Ebikoola biriko obuwunga bwa kyeenvu."],
  ["Vague → fail-safe", "Ennimiro yange erina ekizibu, simanyi kiki."],
  ["Berry borer (en)", "There are small holes in the coffee cherries and many fallen berries."],
];
const SMS_KIND: Record<string, [string, string]> = {
  answer: ["Okuddamu", "Answer"], failsafe: ["Omukozi ajja kukukubira", "Officer will call"],
  warning: ["Okulabula", "Warning"], confirmation: ["Okukakasa", "Confirmation"], visual_aid: ["Visual Aid", "Visual Aid"],
};
const VISUAL_GAP_MS = 2600; // the Visual Aid notification follows the answer SMS, like a second message arriving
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
  const [viewer, setViewer] = useState<string | null>(null); // Visual Aid open full-screen (problem)
  const [last, setLast] = useState<CallResult | null>(null);
  const [toolsOpen, setToolsOpen] = useState(!embed);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [clips, setClips] = useState<DemoClip[] | null>(null);
  const [langKey, setLangKey] = useState("1");
  const [ptKey, setPtKey] = useState("1");
  const [phoneLine, setPhoneLine] = useState(false);

  const viewRef = useRef(view); viewRef.current = view;
  const farmerRef = useRef(farmer); farmerRef.current = farmer;
  const callRef = useRef<CallView | null>(null);
  const lastRef = useRef<CallResult | null>(null);
  const busy = useRef(false);
  const t0Ref = useRef(0);
  const opts = useRef({ phoneLine, langKey, ptKey }); opts.current = { phoneLine, langKey, ptKey };
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; discard: boolean; timer?: ReturnType<typeof setInterval>; raf?: number; ac?: AudioContext } | null>(null);
  const recSecs = useRef(0);
  const meter = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<number>>(new Set());
  const firstPoll = useRef(true);
  const prompt = useRef<HTMLAudioElement | null>(null);
  const stopAudio = useRef<() => void>(() => {});

  const inCall = callT0 > 0;
  const startClock = () => { const t = Date.now(); t0Ref.current = t; setCallT0(t); };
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
        // oldest first: the answer SMS, then its Visual Aid a moment later
        [...neu].reverse().forEach((m, i) => setTimeout(() => {
          setNotif(m);
          setTimeout(() => setNotif(n => (n?.id === m.id ? null : n)), 5500);
        }, i * VISUAL_GAP_MS));
      }
      firstPoll.current = false;
    } catch { /* backend down: keep last list */ }
  }, []);
  useEffect(() => { const t = setInterval(poll, 2500); return () => clearInterval(t); }, [poll]);
  const resetInbox = useCallback(() => {
    seen.current = new Set(); firstPoll.current = true; setSms([]); setUnread(0); setFresh(new Set()); setNotif(null); setViewer(null); poll();
  }, [poll]);
  useEffect(() => {
    api.farmers().then(setFarmers).catch(() => {});
    api.clips().then(setClips);
    resetInbox();
  }, [resetInbox]);

  /* ---------- prompt audio (Luganda prompt files, data/prompts/) ---------- */
  const stopPrompt = useCallback(() => { prompt.current?.pause(); prompt.current = null; }, []);
  const playPrompt = useCallback((v?: CallView | null) => {
    stopPrompt();
    if (!v?.audio_url) return;
    try { const a = new Audio(v.audio_url); prompt.current = a; a.play().catch(() => {}); } catch { /* no audio output */ }
  }, [stopPrompt]);

  /* ---------- call flow ---------- */
  const stopRecording = useCallback((discard: boolean) => {
    const r = rec.current; if (!r) return;
    r.discard = discard; clearInterval(r.timer);
    if (r.mr.state !== "inactive") r.mr.stop();
  }, []);
  const endCall = useCallback((silent = false) => {
    stopRecording(true); stopAudio.current(); stopPrompt();
    callRef.current = null;
    const was = t0Ref.current > 0;
    const dur = was ? Math.floor((Date.now() - t0Ref.current) / 1000) : 0;
    t0Ref.current = 0; setCallT0(0);
    if (!was || silent) return setView({ t: "home" });
    setView({ t: "ended", dur });
    setTimeout(() => setView(v => (v.t === "ended" ? { t: "home" } : v)), 1600);
  }, [stopRecording, stopPrompt]);

  /** Show what the server says the call is at. */
  const stepView = useCallback((v: CallView) => {
    callRef.current = { ...(callRef.current || {}), ...v } as CallView;
    if (v.step === "record") { playPrompt(v); return setView({ t: "ready", v }); }
    if (v.step === "refused") {
      playPrompt(v); setView({ t: "refused", v });
      return void setTimeout(() => { if (viewRef.current.t === "refused") endCall(true); }, 3200);
    }
    if (v.step === "done") {
      playPrompt(v);
      const r = lastRef.current;
      return setView(r ? { t: "result", r, done: v } : { t: "refused", v });
    }
    playPrompt(v);
    setView({ t: "step", v });
  }, [endCall, playPrompt]);

  const pressKey = useCallback(async (step: string, key: string) => {
    const cv = viewRef.current;
    if (cv.t !== "step" || cv.v.step !== step || cv.busy || !callRef.current) return;
    setView({ ...cv, busy: true });
    try { stepView(await api.callKey(callRef.current.call_id, step, key)); }
    catch (e) { setView({ t: "error", detail: (e as Error).message }); }
  }, [stepView]);

  const startCall = useCallback(async () => {
    if (t0Ref.current) return;
    startClock();
    setView({ t: "calling" });
    const [v] = await Promise.all([api.callStart(farmerRef.current).catch((e: Error) => e), wait(1100)]);
    if (viewRef.current.t !== "calling") return;
    if (v instanceof Error) return setView({ t: "error", detail: v.message });
    stepView(v);
  }, [stepView]);

  const send = useCallback(async (p: Input) => {
    if (busy.current) return;
    busy.current = true;
    if (!t0Ref.current) startClock();
    stopPrompt();
    const audio = !!p.audio;
    setView({ t: "processing", audio, step: audio ? 2 : 3 });
    const fd = new FormData();
    fd.append("farmer_id", farmerRef.current);
    if (callRef.current?.step === "record") fd.append("call_id", callRef.current.call_id);
    if (audio && opts.current.phoneLine) fd.append("phone_line", "true");
    if (p.audio) fd.append("audio", p.audio, p.filename || "note.webm"); else fd.append("text", p.text || "");
    if (p.source) fd.append("source", p.source);
    try {
      const r = await api.report(fd);
      if (audio) { setView({ t: "processing", audio, step: 3 }); await wait(500); }
      setLast(r); lastRef.current = r;
      if (r.next && r.next.step !== "confirm") stepView(r.next);
      else setView(r.needs_confirmation ? { t: "confirm", r } : { t: "result", r });
      poll();
    } catch (e) {
      setView({ t: "error", detail: (e as Error).message });
    } finally { busy.current = false; }
  }, [poll, stepView, stopPrompt]);

  const micProblem = useCallback((why: string) => {
    setView(v => ({ t: "ready", v: v.t === "ready" ? v.v : undefined, note: why }));
    setToolsOpen(true);
    toast("Microphone not available. Use a voice clip or typed text in Presenter tools.", "err");
  }, [toast]);

  const startRecording = useCallback(async () => {
    if (viewRef.current.t !== "ready") return;
    stopPrompt();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return micProblem("This browser cannot record here (needs localhost or https).");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return micProblem("The microphone is blocked or missing."); }
    try { // beep, then record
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
      if (!blob.size) return setView({ t: "ready", v: callRef.current ?? undefined, note: "Tewali ddoboozi likwatiddwa · Nothing was recorded, try again." });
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
  }, [micProblem, stopPrompt, stopRecording]);

  const answerConfirm = useCallback(async (yes: boolean) => {
    const v = viewRef.current; if (v.t !== "confirm" || v.busy) return;
    setView({ ...v, busy: true });
    try {
      const c = await api.confirm(v.r.report_id, yes);
      const merged = { ...v.r, ...c, needs_confirmation: false } as CallResult;
      setLast(merged); lastRef.current = merged;
      if (c.next) stepView(c.next); else setView({ t: "result", r: merged });
      poll();
    } catch (e) { setView({ t: "error", detail: (e as Error).message }); }
  }, [poll, stepView]);

  const openInbox = useCallback(() => { if (t0Ref.current) return; setUnread(0); setView({ t: "inbox" }); setTimeout(() => setFresh(new Set()), 4500); }, []);

  /* ---------- presenter ---------- */
  // Presenter input = what the farmer says during a call. If no call is at the voice-note step, start one and
  // press the keys for the presenter (consent 1, language, phone type): the same server flow as a farmer.
  const presenterSend = useCallback(async (p: Input) => {
    const t = viewRef.current.t;
    if (busy.current || ["processing", "calling"].includes(t) || (t === "confirm" && (viewRef.current as { busy?: boolean }).busy))
      return toast("Wait for the current call step to finish.");
    stopRecording(true); stopAudio.current();
    if (callRef.current?.step === "record" && t === "ready") return send(p);
    try {
      if (t0Ref.current) endCall(true);
      startClock();
      setView({ t: "calling" });
      let v = await api.callStart(farmerRef.current);
      callRef.current = v;
      const keyFor: Record<string, string> = { consent: "1", lang: p.lang || opts.current.langKey, phone_type: opts.current.ptKey };
      for (let i = 0; i < 5 && v.step !== "record"; i++) {
        if (!keyFor[v.step]) throw new Error("unexpected call step " + v.step);
        v = await api.callKey(v.call_id, v.step, keyFor[v.step]);
        callRef.current = { ...callRef.current, ...v };
      }
      send(p);
    } catch (e) { setView({ t: "error", detail: (e as Error).message }); }
  }, [endCall, send, stopRecording, toast]);

  const playClip = async (c: DemoClip) => {
    try {
      const r = await fetch(`/data/demo_audio/${c.file}`);
      if (!r.ok) throw new Error(`clip not found (${r.status})`);
      presenterSend({ audio: await r.blob(), filename: c.file.split("/").pop(), source: "synthetic", lang: "1" });
    } catch (e) { toast("Could not load clip: " + (e as Error).message, "err"); }
  };
  const doReset = async () => {
    if (!(await confirm({ title: "Reset demo data?", ok: "Reset", tone: "danger",
      body: "Deletes new reports and SMS, restores the synthetic seed reports, and Nakato will be asked for consent again." }))) return;
    try { await api.reset(); endCall(true); resetInbox(); setLast(null); lastRef.current = null; toast("Demo data reset.", "ok"); }
    catch (e) { toast("Reset failed: " + (e as Error).message, "err"); }
  };

  /* ---------- keypad bindings for the current view ---------- */
  const keys: Partial<Record<string, () => void>> = ((): Partial<Record<string, () => void>> => {
    const end = () => endCall();
    switch (view.t) {
      case "home": return { call: startCall, sms: openInbox };
      case "calling": return { end };
      case "step": return Object.fromEntries([...view.v.options.map(o => [o.key, () => pressKey(view.v.step, o.key)]), ["end", end]]);
      case "refused": return { end: () => endCall(true) };
      case "ready": return { call: startRecording, end };
      case "recording": return { call: () => stopRecording(false), end };
      case "review": return { call: () => { stopAudio.current(); send({ audio: view.blob, filename: "note.webm" }); }, end };
      case "confirm": return { "1": () => answerConfirm(true), "2": () => answerConfirm(false), end };
      case "result": return { call: end, end };
      case "error": return { call: () => setView({ t: "ready", v: callRef.current ?? undefined }), end };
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
  useEffect(() => () => { stopPrompt(); }, [stopPrompt]);

  const changeFarmer = (id: string) => { setFarmer(id); farmerRef.current = id; endCall(true); resetInbox(); setLast(null); lastRef.current = null; };

  /* ---------- render ---------- */
  const callSecs = callT0 ? Math.floor((now - callT0) / 1000) : 0;
  const select = "mt-1.5 h-10 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600";
  const h3 = "mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400";
  return (
    <div className={cn("mx-auto grid items-start gap-8", embed ? "max-w-[420px] grid-cols-1 gap-4 px-3 py-4" : "max-w-6xl grid-cols-1 px-5 py-8 lg:grid-cols-[1fr_400px]")}>
      <div className="flex flex-col items-center gap-4">
        <div className={cn("inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-[12.5px] text-zinc-500 ring-1 ring-zinc-200", embed && "hidden")}>
          <WifiOff className="size-3.5" /><span><b className="font-medium text-zinc-800">Simulated basic-phone call.</b> In reality: a normal voice call + SMS, no internet.</span>
        </div>

        {/* device */}
        <div className="relative w-[340px] max-w-full rounded-[3rem] bg-gradient-to-b from-zinc-700 via-zinc-900 to-black p-3 pb-6 shadow-[0_40px_80px_-20px_rgba(0,0,0,.45),inset_0_1px_0_rgba(255,255,255,.15)]">
          <div className="mx-auto mb-3 mt-1 h-1.5 w-16 rounded-full bg-black/70" />
          <div className="relative h-[480px] overflow-hidden rounded-[1.6rem] bg-[#fbfaf7] ring-4 ring-black">
            <div className="flex h-7 items-center justify-between bg-white/70 px-4 text-[11.5px] font-semibold tabular-nums text-zinc-700">
              <span className="flex items-end gap-[2px]">{[4, 6, 8, 11].map(h => <i key={h} className="w-[3px] rounded-sm bg-zinc-700" style={{ height: h }} />)}<span className="ml-1.5 font-medium">MTN UG</span></span>
              {inCall ? <span className="flex items-center gap-1 text-brand-700"><PhoneIcon className="size-3" />{mmss(callSecs)}</span>
                : <span suppressHydrationWarning>{new Date(now).toTimeString().slice(0, 5)}</span>}
              <span className="flex items-center gap-1">78%<span className="h-2.5 w-5 rounded-[3px] border border-zinc-600 p-[1px]"><span className="block h-full w-3/4 rounded-[1px] bg-zinc-700" /></span></span>
            </div>

            {/* notification: SMS, or the Visual Aid that follows it (opens the picture, the call keeps going) */}
            <button onClick={() => {
                const m = notif; setNotif(null);
                if (m?.kind === "visual_aid" && m.media) { setViewer(m.media); return; }
                if (t0Ref.current) endCall(true); setUnread(0); setView({ t: "inbox" });
              }}
              className={cn("absolute inset-x-2 top-2 z-30 rounded-2xl bg-zinc-900/95 p-3 text-left text-white shadow-2xl backdrop-blur transition-transform duration-500 ease-[cubic-bezier(.2,.9,.3,1.2)]",
                notif ? "translate-y-0" : "-translate-y-[130%]")}>
              {notif?.kind === "visual_aid" && notif.media ? (
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={visualAidUrl(notif.media, "thumb")} alt="" className="size-12 shrink-0 rounded-lg object-cover object-top ring-1 ring-white/10" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300"><ImageIcon className="size-3" />Visual Aid · Kahawa</div>
                    <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug">{problem(notif.media)[notif.lang === "en" ? "en" : "lg"]} · {notif.lang === "en" ? "tap to open" : "kwata okulaba · tap to open"}</p>
                  </div>
                </div>
              ) : (<>
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400"><MessageSquare className="size-3" />SMS · Kahawa · {notif ? (SMS_KIND[notif.kind] || ["SMS"])[notif.lang === "en" ? 1 : 0] : ""}</div>
                <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug">{notif ? (notif.lang === "en" ? notif.text_en : notif.text_local) : ""}</p>
              </>)}
            </button>

            {viewer && <VisualAidViewer problem={viewer} close={() => setViewer(null)} />}

            <div key={view.t + (view.t === "step" ? view.v.step : "")} className="fv-in flex h-[calc(100%-1.75rem)] flex-col gap-3 overflow-y-auto p-4 thin-scroll">
              <Screen view={view} sms={sms} fresh={fresh} unread={unread} recSecs={recSecs.current} meter={meter}
                on={{ startCall, openInbox, pressKey, startRecording, stopRecording: () => stopRecording(false),
                  send: (b: Blob) => { stopAudio.current(); send({ audio: b, filename: "note.webm" }); },
                  again: () => { stopAudio.current(); setView({ t: "ready", v: callRef.current ?? undefined }); }, answer: answerConfirm,
                  end: () => endCall(), retry: () => setView({ t: "ready", v: callRef.current ?? undefined }), openVisual: setViewer }}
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
        <button onClick={() => setToolsOpen(o => !o)} className="flex w-full items-center gap-2.5 px-5 py-4 text-left" aria-expanded={toolsOpen}>
          <span className="grid size-8 place-items-center rounded-lg bg-zinc-100 text-zinc-600"><Wrench className="size-4" /></span>
          <span className="flex-1"><b className="block text-sm font-semibold">Presenter tools</b><span className="text-xs text-zinc-500">Not part of the farmer’s phone. Drive the demo, or use if the mic fails.</span></span>
          <ChevronDown className={cn("size-4 text-zinc-400 transition-transform", toolsOpen && "rotate-180")} />
        </button>
        {toolsOpen && (
          <div className="space-y-6 border-t border-zinc-100 px-5 pb-5 pt-4">
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs font-medium text-zinc-500">Whose phone is this?</span>
                <select value={farmer} onChange={e => changeFarmer(e.target.value)} className={select}>
                  {(farmers.length ? farmers : [{ farmer_id: "F001", name: "Nakato", village: "Lukolo" }]).map(f =>
                    <option key={f.farmer_id} value={f.farmer_id}>{f.name} · {f.village}{f.farmer_id === "F001" ? " (demo)" : ""}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="text-xs font-medium text-zinc-500">Call language (key)</span>
                  <select value={langKey} onChange={e => setLangKey(e.target.value)} className={select}><option value="1">1 · Luganda</option><option value="2">2 · English</option></select></label>
                <label className="block"><span className="text-xs font-medium text-zinc-500">Phone type (1st call)</span>
                  <select value={ptKey} onChange={e => setPtKey(e.target.value)} className={select}><option value="1">1 · Shows pictures</option><option value="2">2 · Basic phone</option></select></label>
              </div>
              <label className="flex items-start gap-2.5 text-[13px] text-zinc-600">
                <input type="checkbox" checked={phoneLine} onChange={e => setPhoneLine(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
                <span><b className="font-medium text-zinc-800">Phone-line quality.</b> Transcribe an 8 kHz copy, like a real call (more errors, more fail-safes).</span>
              </label>
              <p className="flex gap-2 rounded-lg bg-emerald-50/70 p-2.5 text-[12px] leading-relaxed text-emerald-900 ring-1 ring-emerald-100">
                <ImageIcon className="mt-0.5 size-3.5 shrink-0" />
                <span><b className="font-semibold">Visual Aid:</b> phones that show pictures get the picture guide right after an approved answer SMS (never with the fail-safe). Shown here on the phone; in the pilot it goes out via WhatsApp or a similar channel. Basic phones: text only.</span>
              </p>
            </div>

            <section>
              <h3 className={h3}><FileAudio className="size-3.5" />Luganda voice clips</h3>
              <div className="space-y-1.5">
                {clips === null ? <p className="text-[12.5px] text-zinc-400">Loading…</p>
                  : !clips.length ? <p className="rounded-lg bg-zinc-50 p-3 text-[12.5px] text-zinc-500 ring-1 ring-zinc-200/70">No clips yet. Run <code>scripts/make_lg_audio.py</code>, then <code>scripts/check_demo_lg.py</code>.</p>
                  : clips.map(c => (
                    <button key={c.role} onClick={() => playClip(c)} title={c.text}
                      className="group flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 ring-zinc-200/70 transition hover:bg-zinc-50 hover:ring-zinc-300">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{c.role}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium">{c.title}</span>
                        <span className="mt-0.5 flex flex-wrap gap-1"><Badge tone={outcomeTone(c.clean)}>{outcomeText(c.clean)}</Badge>
                          {c.phone_line && c.phone_line !== c.clean && <Badge tone="outline">8 kHz: {outcomeText(c.phone_line)}</Badge>}</span>
                      </span>
                      <Play className="mr-1 size-4 shrink-0 text-zinc-300 group-hover:text-brand-700" />
                    </button>))}
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-violet-600">SYNTHETIC voices (Sunbird TTS), not real farmers. Saved with source “synthetic”. Outcomes measured offline by <code>check_demo_lg.py</code>.</p>
            </section>

            <section>
              <h3 className={h3}><Type className="size-3.5" />Type what the farmer says</h3>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {SAMPLES.map(([l, t]) => <button key={l} onClick={() => setText(t)} className="rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-zinc-200 hover:bg-zinc-50 hover:ring-brand-600">{l}</button>)}
              </div>
              <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder="What the farmer says (Luganda or English)…"
                className="w-full resize-y rounded-lg p-3 text-sm ring-1 ring-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-600" />
              <Button className="mt-2 w-full" onClick={() => text.trim() ? presenterSend({ text: text.trim() }) : toast("Type something first, or pick a sample.")}><Send className="size-4" />Send as a call</Button>
            </section>

            <section>
              <h3 className={h3}><Upload className="size-3.5" />Upload an audio file</h3>
              <div className="flex gap-2">
                <input type="file" accept="audio/*" onChange={e => setFile(e.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium" />
                <Button variant="secondary" size="sm" onClick={() => file ? presenterSend({ audio: file, filename: file.name }) : toast("Choose an audio file first.")}>Send</Button>
              </div>
            </section>

            {last && <LastReport r={last} />}

            <Button variant="ghost" size="sm" onClick={doReset}><RotateCcw className="size-3.5" />Reset demo data</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function LastReport({ r }: { r: CallResult }) {
  const a = r.asr || {};
  const outcome = r.needs_confirmation && !r.confirmation ? "Asked the farmer to confirm (1/2)"
    : r.failsafe ? "Fail-safe → officer queue" : r.priority === "high" ? "Checked answer sent · high priority for the officer" : "Checked answer sent";
  const rows: [string, string][] = [
    ["Report", r.report_id],
    ["Heard", a.transcript || r.transcript_norm || "–"],
    ["Problem", r.fields?.problem ? problem(r.fields.problem).en : "–"],
    ["Language", a.lang_switched ? `Speech was ${LANG_NAME[a.speech_lang || ""] || a.speech_lang} (pressed ${LANG_NAME[a.lang || ""] || a.lang})` : LANG_NAME[r.lang || ""] || r.lang || "–"],
    ["Village", r.fields?.location || "–"],
    ["Outcome", outcome],
    ["Why", r.reason || "–"],
  ];
  return (
    <section className="rounded-xl bg-zinc-50 p-3.5 ring-1 ring-zinc-200/70">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Last report · what the officer sees</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-zinc-400">{k}</dt><dd className="break-words text-zinc-700">{v}</dd></div>)}
      </dl>
    </section>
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
/** Farmer-language line with English below; English callers read English only. */
function Bi({ local, en, lang, size = "md" }: { local?: string | null; en?: string | null; lang?: string | null; size?: "sm" | "md" | "lg" }) {
  const main = lang === "en" ? (en || local || "") : (local || en || "");
  const sub = lang === "en" ? "" : (en && en !== main ? en : "");
  return (
    <div>
      <p className={cn("leading-snug tracking-tight text-zinc-900", size === "lg" ? "text-[20px] font-semibold" : size === "md" ? "text-[16.5px] font-semibold" : "text-[14.5px] font-medium leading-relaxed")}><Linked text={main} /></p>
      {sub && <p className="mt-1 text-[12.5px] leading-snug text-zinc-500"><Linked text={sub} /></p>}
    </div>
  );
}
function Ivr({ local, en, lang }: { local?: string | null; en?: string | null; lang?: string | null }) {
  const long = ((local || "") + (en || "")).length > 170;
  return (
    <div className="rounded-2xl bg-white p-3.5 ring-1 ring-zinc-200/80">
      <div className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
        <span className="fv-wave flex h-3 items-center gap-[2px]"><i /><i /><i /><i /></span>{lang === "en" ? "Kahawa · speaking" : "Kahawa eyogera · speaking"}
      </div>
      <Bi local={local} en={en} lang={lang} size={long ? "sm" : "md"} />
    </div>
  );
}
function PBtn({ onClick, tone = "brand", k, children, disabled }: { onClick?: () => void; tone?: "brand" | "grey" | "light"; k?: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={cn("flex min-h-13 w-full items-center gap-3 rounded-2xl px-4 py-2 text-left font-semibold transition active:scale-[.99] disabled:opacity-50",
      tone === "brand" && "bg-brand-700 text-white hover:bg-brand-800", tone === "grey" && "bg-zinc-600 text-white hover:bg-zinc-700",
      tone === "light" && "bg-white text-zinc-800 ring-1 ring-zinc-200 hover:bg-zinc-50")}>
      {k && <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg text-base", tone === "light" ? "bg-zinc-100" : "bg-white/20")}>{k}</span>}
      <span className="flex-1 leading-tight">{children}</span>
    </button>
  );
}
const Sub = ({ children }: { children: React.ReactNode }) => <small className="block text-[12px] font-normal opacity-80">{children}</small>;

type On = {
  startCall: () => void; openInbox: () => void; pressKey: (step: string, key: string) => void; startRecording: () => void; stopRecording: () => void;
  send: (b: Blob) => void; again: () => void; answer: (yes: boolean) => void; end: () => void; retry: () => void;
  openVisual: (problem: string) => void;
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
          <p className="text-[12.5px] leading-snug text-zinc-500">Layini y&apos;abalimi b&apos;emmwanyi<br />Coffee farmers’ hotline</p>
        </div>
        <div className="flex-1" />
        <PBtn onClick={on.startCall}><span className="flex items-center gap-2.5"><PhoneIcon className="size-5" /><span>Kuba Kahawa<Sub>Call Kahawa · free</Sub></span></span></PBtn>
        <button onClick={on.openInbox} className="flex items-center gap-2.5 rounded-2xl bg-white p-3.5 text-left text-[15px] font-semibold ring-1 ring-zinc-200 hover:bg-zinc-50">
          <MessageSquare className="size-4.5 text-zinc-500" />Obubaka <span className="font-normal text-zinc-400">· Messages</span>
          {unread > 0 && <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{unread}</span>}
        </button>
      </>);
    case "calling": return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <div className="relative grid size-28 place-items-center">
          <span className="fv-ring absolute inset-0 rounded-full border-2 border-brand-600" /><span className="fv-ring absolute inset-0 rounded-full border-2 border-brand-600 [animation-delay:.9s]" />
          <span className="grid size-[72px] place-items-center rounded-full bg-brand-700 text-white"><PhoneIcon className="size-7" /></span>
        </div>
        <div className="text-center"><Bi local="Tukuba Kahawa…" en="Calling Kahawa…" size="lg" /></div>
      </div>);
    case "step": {
      const v = view.v, en = v.lang === "en";
      return (
        <>
          <Ivr local={v.prompt.lg} en={v.prompt.en} lang={v.lang} />
          {v.invalid && <div className="rounded-xl bg-red-50 p-2.5 ring-1 ring-red-200"><Bi local={v.invalid.lg} en={v.invalid.en} lang={v.lang} size="sm" /></div>}
          <div className="flex-1" />
          <div className={cn("grid gap-2.5", v.options.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
            {v.options.map((o, i) => (
              <PBtn key={o.key} k={o.key} tone={i ? "grey" : "brand"} disabled={view.busy} onClick={() => on.pressKey(v.step, o.key)}>
                {en ? o.en : o.lg}{!en && o.en !== o.lg && <Sub>{o.en}</Sub>}
              </PBtn>))}
          </div>
        </>);
    }
    case "refused": return <div className="flex flex-1 items-center justify-center text-center"><Bi local={view.v.prompt.lg} en={view.v.prompt.en} lang={view.v.lang} size="lg" /></div>;
    case "ready": return (
      <>
        {view.v ? <Ivr local={view.v.prompt.lg} en={view.v.prompt.en} lang={view.v.lang} />
          : <Ivr local="Oluvannyuma lw'eddoboozi, nnyonnyola ky'olabye ku mmwanyi zo." en="After the beep, describe what you see on your coffee." />}
        {view.note && <div className="rounded-xl bg-red-50 p-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{view.note} Use the presenter tools → voice clip or typed text.</div>}
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <button onClick={on.startRecording} className="grid size-32 place-items-center rounded-full bg-brand-700 text-white shadow-xl shadow-brand-900/30 transition hover:bg-brand-800 active:scale-95">
            <span className="flex flex-col items-center gap-1"><Mic className="size-9" /><span className="text-sm font-semibold">{view.v?.lang === "en" ? "Record" : "Kwata"}</span>{view.v?.lang !== "en" && <span className="-mt-1 text-[11px] opacity-80">Record</span>}</span>
          </button>
          <p className="text-[12px] text-zinc-500">{view.v?.lang === "en" ? "Up to 1 minute" : "Eddakiika emu · Up to 1 minute"}</p>
        </div>
      </>);
    case "recording": {
      const C = 2 * Math.PI * 70, p = Math.min(recSecs / MAX_SEC, 1);
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <Bi local="Tukwata… yogera kati" en="Recording… speak now" />
          <div className="relative size-40">
            <svg viewBox="0 0 160 160" className="absolute inset-0 -rotate-90"><circle cx="80" cy="80" r="70" fill="none" stroke="#e4e4e7" strokeWidth="7" />
              <circle cx="80" cy="80" r="70" fill="none" stroke="#dc2626" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - p)} className="transition-[stroke-dashoffset] duration-200" /></svg>
            <button onClick={on.stopRecording} className="fv-pulse absolute inset-4 grid place-items-center rounded-full bg-red-600 text-white">
              <span className="flex flex-col items-center gap-1"><Square className="size-8 fill-white" /><span className="text-sm font-semibold">Yimiriza</span><span className="-mt-1 text-[11px] opacity-80">Stop</span></span>
            </button>
          </div>
          <p className="text-[28px] font-bold tabular-nums">{mmss(recSecs)} <span className="text-sm font-medium text-zinc-400">/ 1:00</span></p>
          <div ref={meter} className="flex h-8 items-center gap-[3px]">{Array.from({ length: 18 }, (_, i) => <i key={i} className="block h-1 w-1 rounded-full bg-red-500 transition-[height] duration-75" />)}</div>
        </div>);
    }
    case "review": return <Review blob={view.blob} secs={view.secs} on={on} stopAudio={stopAudio} />;
    case "processing": {
      const steps: [string, string, "done" | "doing" | "todo"][] = [
        ["Obubaka bufunyiddwa", "Message received", "done"],
        ["Tuwuliriza", view.audio ? "Turning speech into text, offline" : "Typed text, no speech step", view.audio ? (view.step === 2 ? "doing" : "done") : "done"],
        ["Tunoonya okuddamu", "Checking approved answers", view.step === 3 ? "doing" : "todo"],
      ];
      return (
        <>
          <div className="mt-2"><Bi local="Webale. Lindako katono…" en="Thank you. Please wait…" /></div>
          <ol className="mt-2 space-y-4">
            {steps.map(([lg, en, st]) => (
              <li key={lg} className={cn("flex items-start gap-3", st === "todo" && "opacity-40")}>
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", st === "done" ? "bg-brand-700 text-white" : "ring-2 ring-brand-600 text-brand-700")}>
                  {st === "done" ? <Check className="size-4" /> : st === "doing" ? <Spinner className="size-3.5" /> : null}
                </span>
                <span className="leading-tight"><b className="block text-[15px] font-semibold">{lg}</b><span className="text-[12.5px] text-zinc-500">{en}</span></span>
              </li>))}
          </ol>
        </>);
    }
    case "confirm": {
      const en = view.r.lang === "en";
      return (
        <>
          <div className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-200">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-700"><HelpCircle className="size-3.5" />{en ? "Question" : "Ekibuuzo · Question"}</div>
            <Bi local={view.r.confirm_local} en={view.r.confirm_en} lang={view.r.lang} size="lg" />
          </div>
          <div className="flex-1" />
          <div className="grid grid-cols-2 gap-2.5">
            <PBtn k="1" onClick={() => on.answer(true)} disabled={view.busy}>{en ? "Yes" : <>Yee<Sub>Yes</Sub></>}</PBtn>
            <PBtn k="2" tone="grey" onClick={() => on.answer(false)} disabled={view.busy}>{en ? "No" : <>Nedda<Sub>No</Sub></>}</PBtn>
          </div>
        </>);
    }
    case "result": {
      const r = view.r, fs = r.failsafe, en = r.lang === "en";
      return (
        <>
          <div className={cn("rounded-2xl p-4 ring-1", fs ? "bg-amber-50 ring-amber-200" : "bg-brand-50 ring-brand-100")}>
            <div className={cn("mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider", fs ? "text-amber-700" : "text-brand-700")}>
              {fs ? <><AlertTriangle className="size-3.5" />{en ? "Officer will call" : "Omukozi ajja kukukubira · Officer will call"}</>
                : <><CheckCheck className="size-3.5" />{en ? "Checked answer" : "Okuddamu okukakasiddwa · Checked answer"}</>}
            </div>
            <Bi local={r.reply_local} en={r.reply_en} lang={r.lang} size={fs ? "lg" : "sm"} />
          </div>
          {fs && <p className="text-center text-[12.5px] text-zinc-500">{en ? "Your message is saved for the officer." : <>Obubaka bwo buterekeddwa omukozi w&apos;ebyobulimi.<br />Your message is saved for the officer.</>}</p>}
          {view.done && <p className="text-center text-[13px] font-medium text-zinc-700">{en ? view.done.prompt.en : view.done.prompt.lg}</p>}
          <p className="flex items-center justify-center gap-1.5 text-[12px] text-zinc-400"><MessageSquare className="size-3.5" />{en ? "Also sent by SMS" : "Era kiweerezeddwa ku SMS · Also sent by SMS"}</p>
          <div className="flex-1" />
          <PBtn tone="grey" onClick={on.end}>{en ? "End call" : <>Komya essimu<Sub>End call</Sub></>}</PBtn>
        </>);
    }
    case "error": return (
      <>
        <div className="rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-red-700"><AlertTriangle className="size-3.5" />Ekisobu · Problem</div>
          <Bi local="Waliwo ekisobu. Gezaako nate." en="Sorry, something went wrong. Please try again." />
        </div>
        <p className="break-words text-[12px] text-zinc-500">{view.detail}</p>
        <div className="flex-1" />
        <PBtn onClick={on.retry}>Gezaako nate<Sub>Try again</Sub></PBtn>
        <PBtn tone="light" onClick={on.end}>Komya<Sub>End call</Sub></PBtn>
      </>);
    case "ended": return <div className="flex flex-1 items-center justify-center text-center"><Bi local="Essimu ekomye" en={`Call ended · ${mmss(view.dur)}`} size="lg" /></div>;
    case "inbox": return (
      <>
        <h2 className="flex items-center gap-2 text-[17px] font-bold"><MessageSquare className="size-4.5" />Obubaka <span className="text-sm font-normal text-zinc-400">· Messages</span></h2>
        {!sms.length ? <div className="flex flex-1 flex-col items-center justify-center text-center text-zinc-400"><Mail className="mb-2 size-8" /><b className="text-zinc-700">Tewali bubaka</b><span className="text-sm">No messages yet</span></div>
          : sms.map(m => {
            const k = SMS_KIND[m.kind] || ["SMS", "SMS"];
            if (m.kind === "visual_aid" && m.media) return (
              <button key={m.id} onClick={() => on.openVisual(m.media!)} className={cn("shrink-0 overflow-hidden rounded-2xl bg-white text-left ring-1 ring-zinc-200/80 transition hover:ring-brand-600", fresh.has(m.id) && "fv-flash")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={visualAidUrl(m.media, "thumb")} alt={`Visual Aid: ${problem(m.media).en}`} className="h-28 w-full object-cover object-top" />
                <div className="p-3">
                  <div className="mb-1 flex justify-between text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
                    <span className="flex items-center gap-1"><ImageIcon className="size-3" />Visual Aid</span><span className="text-zinc-400" suppressHydrationWarning>{ago(m.created_at, now)}</span></div>
                  <p className="text-[13.5px] font-medium leading-snug text-zinc-900">{problem(m.media)[m.lang === "en" ? "en" : "lg"]}</p>
                  <p className="mt-0.5 text-[12px] text-zinc-500">{m.lang === "en" ? "Picture guide · tap to open" : "Ebifaananyi · kwata okulaba · tap to open"}</p>
                </div>
              </button>);
            return (
              <div key={m.id} className={cn("shrink-0 rounded-2xl border-l-4 bg-white p-3 ring-1 ring-zinc-200/80", fresh.has(m.id) && "fv-flash",
                m.kind === "answer" ? "border-l-brand-600" : m.kind === "failsafe" ? "border-l-amber-500" : m.kind === "warning" ? "border-l-red-500 bg-red-50/40" : "border-l-sky-500")}>
                <div className="mb-1.5 flex justify-between text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                  <span>{m.kind === "warning" && "⚠ "}{m.lang === "en" ? k[1] : `${k[0]} · ${k[1]}`}</span><span suppressHydrationWarning>{ago(m.created_at, now)}</span></div>
                <Bi local={m.text_local} en={m.text_en} lang={m.lang} size="sm" />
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
      <Bi local="Wuliriza oba weereza" en="Listen back, or send" />
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-zinc-200">
        <button onClick={() => (el.current?.paused ? el.current.play() : el.current?.pause())} className="grid size-11 place-items-center rounded-full bg-brand-700 text-white" aria-label="Play">
          {playing ? <Pause className="size-5 fill-white" /> : <Play className="ml-0.5 size-5 fill-white" />}
        </button>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-brand-600" style={{ width: `${pos * 100}%` }} /></div>
        <span className="text-xs tabular-nums text-zinc-500">{mmss(secs)}</span>
      </div>
      <div className="flex-1" />
      <PBtn onClick={() => on.send(blob)}><span className="flex items-center gap-2.5"><Send className="size-5" /><span>Weereza<Sub>Send to the cooperative</Sub></span></span></PBtn>
      <PBtn tone="light" onClick={on.again}><span className="flex items-center gap-2.5"><Mic className="size-5" /><span>Kwata nate<Sub>Record again</Sub></span></span></PBtn>
    </>
  );
}

/** Visual Aid full-screen inside the phone frame: the picture scrolls, Back returns to where the farmer was. */
function VisualAidViewer({ problem: pb, close }: { problem: string; close: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); close(); } };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [close]);
  return (
    <div className="fv-in absolute inset-0 z-20 flex flex-col bg-zinc-950" role="dialog" aria-label="Visual Aid">
      <div className="flex h-11 shrink-0 items-center gap-2 bg-zinc-900 px-2 text-white">
        <button onClick={close} className="grid size-8 place-items-center rounded-full hover:bg-white/10" aria-label="Back"><ArrowLeft className="size-4.5" /></button>
        <span className="min-w-0 flex-1 leading-tight"><b className="block text-[13px] font-semibold">Visual Aid</b><span className="block truncate text-[11px] text-zinc-400">{problem(pb).en}</span></span>
        <ImageIcon className="mr-1 size-4 text-emerald-300" />
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={visualAidUrl(pb)} alt={`Visual Aid: ${problem(pb).en}`} className="block w-full" />
      </div>
    </div>
  );
}
