import Link from "next/link";
import { ArrowRight, CheckCheck, Database, Languages, MonitorPlay, Phone, ShieldAlert, ShieldCheck, Sprout, WifiOff } from "lucide-react";

const LINKS = [
  { href: "/demo", icon: MonitorPlay, title: "Full demo", desc: "Farmer phone and officer dashboard side by side", primary: true },
  { href: "/phone", icon: Phone, title: "Farmer’s phone", desc: "Simulated call: consent, language, voice note, checked answer or fail-safe, SMS" },
  { href: "/officer", icon: ShieldCheck, title: "Officer dashboard", desc: "Inbox with evidence words, escalation reports, triage signals, answer library, dataset" },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-white shadow-lg shadow-brand-900/20"><Sprout className="size-7" /></div>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Kahawa</h1>
      <p className="mt-1 text-sm text-zinc-500">powered by Field Voice</p>
      <p className="mt-3 max-w-xl text-lg leading-relaxed text-zinc-500">
        Coffee farmers in central Uganda call from any phone, describe a pest or disease in Luganda or English, and get an officer-approved answer by SMS. Anything uncertain goes to the extension officer.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        {[[WifiOff, "Fully offline"], [Languages, "Luganda + English"], [Phone, "Any basic phone"], [CheckCheck, "Only officer-approved answers"], [ShieldAlert, "Fail-safe when unsure"], [Database, "Every call builds the dataset"]].map(([Icon, t]) => {
          const I = Icon as typeof Phone;
          return <span key={t as string} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-medium text-zinc-700 ring-1 ring-zinc-200"><I className="size-3.5 text-brand-600" />{t as string}</span>;
        })}
      </div>
      <div className="mt-10 space-y-3">
        {LINKS.map(l => (
          <Link key={l.href} href={l.href} className={`group flex items-center gap-4 rounded-2xl p-5 ring-1 transition hover:-translate-y-0.5 ${l.primary ? "bg-zinc-900 text-white ring-zinc-900 hover:shadow-xl" : "bg-white ring-zinc-200 hover:ring-zinc-300 hover:shadow-md"}`}>
            <span className={`grid size-11 place-items-center rounded-xl ${l.primary ? "bg-white/10" : "bg-brand-50 text-brand-700"}`}><l.icon className="size-5" /></span>
            <span className="flex-1"><b className="block font-semibold">{l.title}</b><span className={`text-sm ${l.primary ? "text-zinc-400" : "text-zinc-500"}`}>{l.desc}</span></span>
            <ArrowRight className={`size-5 transition group-hover:translate-x-0.5 ${l.primary ? "text-zinc-400" : "text-zinc-300"}`} />
          </Link>))}
      </div>
      <p className="mt-10 text-[13px] leading-relaxed text-zinc-500">
        The phone call is simulated in the browser (in reality: a normal voice call + SMS). Farmers, villages, seed reports and demo voices are <b className="font-medium text-violet-600">SYNTHETIC</b>; there are no real farmer recordings yet.
        Luganda speech recognition (whisper-small-luganda) and word matching run on this laptop without internet. Luganda text is a draft pending native-speaker review.
      </p>
    </main>
  );
}
