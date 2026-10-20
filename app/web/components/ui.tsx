import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { problem, splitLinks } from "@/lib/format";

export const cn = clsx;

type Variant = "primary" | "secondary" | "ghost" | "danger" | "warn" | "dark";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-800 shadow-sm shadow-brand-900/10",
  secondary: "bg-white text-zinc-800 ring-1 ring-inset ring-zinc-200 hover:bg-zinc-50 hover:ring-zinc-300",
  ghost: "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
  danger: "bg-red-600 text-white hover:bg-red-700",
  warn: "bg-amber-600 text-white hover:bg-amber-700",
  dark: "bg-zinc-900 text-white hover:bg-zinc-800",
};

export function Button({ variant = "primary", size = "md", className, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  return (
    <button
      {...p}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
        size === "sm" && "h-8 px-3 text-[13px]",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-12 px-5 text-[15px]",
        VARIANTS[variant], className)}
    />
  );
}

export type Tone = "zinc" | "green" | "amber" | "red" | "blue" | "violet" | "outline";
const TONES: Record<Tone, string> = {
  zinc: "bg-zinc-100 text-zinc-700",
  green: "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-100",
  amber: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/70",
  red: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200/70",
  blue: "bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200/70",
  violet: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/70",
  outline: "text-zinc-600 ring-1 ring-inset ring-zinc-200",
};
export function Badge({ tone = "zinc", className, title, children }: { tone?: Tone; className?: string; title?: string; children: ReactNode }) {
  return <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium", TONES[tone], className)}>{children}</span>;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-2xl bg-white ring-1 ring-zinc-200/80 shadow-[0_1px_2px_rgba(0,0,0,.04)]", className)}>{children}</div>;
}

export function ProblemName({ k, lang = "en", className }: { k: string | null | undefined; lang?: "en" | "lg"; className?: string }) {
  const p = problem(k);
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold", className)}>
      <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
      {p[lang]}
    </span>
  );
}

export const Synthetic = () => <Badge tone="violet" title="Synthetic demo data, not a real farmer">SYNTHETIC</Badge>;

/** Text with tappable links (SMS picture-page links). */
export function Linked({ text }: { text: string }) {
  return <>{splitLinks(text).map((p, i) => p.href
    ? <a key={i} href={p.href} target="_blank" rel="noopener" className="break-all font-medium text-brand-700 underline underline-offset-2">{p.t}</a>
    : <span key={i}>{p.t}</span>)}</>;
}

/** Farmer-language text with the English below (what the officer reads). */
export function Bilingual({ local, en, lang = "lg", className }: { local: string; en: string; lang?: string | null; className?: string }) {
  const tag = (lang || "lg").toUpperCase();
  return (
    <div className={cn("rounded-xl bg-zinc-50 p-3.5 ring-1 ring-inset ring-zinc-200/70", className)}>
      <p className="text-[14.5px] font-medium leading-relaxed text-zinc-900"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">{tag}</span><Linked text={local} /></p>
      {tag !== "EN" && <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500"><span className="mr-2 text-[10px] font-semibold tracking-wider text-zinc-400">EN</span><Linked text={en} /></p>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, string, number?])[] }) {
  return (
    <div className="flex rounded-lg bg-zinc-200/60 p-0.5">
      {items.map(([k, l, n]) => (
        <button key={k} onClick={() => onChange(k)} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium transition", value === k ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800")}>
          {l}{n !== undefined && <span className="ml-1 text-zinc-400">{n}</span>}
        </button>))}
    </div>
  );
}
