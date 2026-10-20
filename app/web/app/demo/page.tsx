import { Phone, ShieldCheck, WifiOff } from "lucide-react";

export const metadata = { title: "Demo · Kahawa" };

// Farmer phone and officer dashboard side by side: one screen recording shows the whole journey.
export default function Page() {
  return (
    <div className="flex h-dvh flex-col bg-zinc-950">
      <header className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[12.5px] text-zinc-300">
        <b className="text-[13.5px] font-semibold text-white">Kahawa · full journey</b>
        <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1"><WifiOff className="size-3.5" />Runs offline on one laptop</span>
        <span className="rounded-full bg-violet-500/20 px-2.5 py-1 text-violet-200">Seed data and demo voices are SYNTHETIC</span>
        <span className="ml-auto flex gap-4"><a className="hover:text-white" href="/phone" target="_blank">Phone only ↗</a><a className="hover:text-white" href="/officer" target="_blank">Officer only ↗</a></span>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-px bg-zinc-800 lg:grid-cols-[440px_1fr]">
        <section className="flex min-h-[90dvh] flex-col bg-canvas lg:min-h-0">
          <p className="flex items-center gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500"><Phone className="size-3.5" />Farmer · basic phone (simulated call + SMS)</p>
          <iframe src="/phone?embed=1" title="Farmer phone" allow="microphone; autoplay" className="min-h-0 w-full flex-1" />
        </section>
        <section className="flex min-h-[90dvh] flex-col bg-canvas lg:min-h-0">
          <p className="flex items-center gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500"><ShieldCheck className="size-3.5" />Extension officer · cooperative laptop</p>
          <iframe src="/officer" title="Officer dashboard" className="min-h-0 w-full flex-1" />
        </section>
      </div>
    </div>
  );
}
