// Plain-language problem names and small formatters.
// Luganda names are DRAFTS (native check pending) and match static/common.js.

export const PROBLEMS: Record<string, { en: string; lg: string; color: string }> = {
  coffee_wilt_disease: { en: "Coffee wilt disease", lg: "Obulwadde bw'okukala kw'emmwanyi", color: "#7a2e2e" },
  black_coffee_twig_borer: { en: "Black coffee twig borer", lg: "Akawuka akasima mu matabi", color: "#3d3a36" },
  coffee_red_blister: { en: "Red blister disease", lg: "Amabala amamyufu ku mmwanyi", color: "#c0392b" },
  leaf_caterpillars: { en: "Leaf-eating caterpillars", lg: "Ebisaanyi ebirya ebikoola", color: "#5b6b2f" },
  coffee_berry_borer: { en: "Coffee berry borer", lg: "Akawuka akafumita emmwanyi", color: "#8a5a2b" },
  coffee_leaf_rust: { en: "Coffee leaf rust", lg: "Obuwunga bwa kyenvu ku bikoola", color: "#d9622b" },
  unknown_other: { en: "Not recognised", lg: "Tekitegeerekese", color: "#a1a1aa" },
};

export function problem(k: string | null | undefined) {
  return (k && PROBLEMS[k]) || { en: k ? k.replace(/_/g, " ") : "Not recognised", lg: "Tekitegeerekese", color: "#a1a1aa" };
}

export const LANG_NAME: Record<string, string> = { lg: "Luganda", en: "English", sw: "Swahili (old demo)" };

/** Human label for a dataset / clip source. */
export function sourceName(s: string) {
  if (s === "web") return "Browser phone (people speaking)";
  if (s === "synthetic") return "Synthetic voices (TTS demo clips)";
  if (s.startsWith("external:")) return `Public speech: ${s.slice(9).toUpperCase()}`;
  return s;
}

/** What a demo clip does, from its measured outcome ("answer:<problem>", "confirm:<problem>", "failsafe"). */
export function outcomeText(o: string | null | undefined) {
  if (!o) return "";
  if (o === "failsafe") return "Fail-safe → officer";
  if (o.startsWith("answer:")) return "Answer: " + problem(o.slice(7)).en;
  if (o.startsWith("confirm:")) return `Asks “Did you say ${problem(o.slice(8)).en}?” → 1`;
  return o;
}
export const outcomeTone = (o: string | null | undefined): "green" | "blue" | "amber" =>
  o?.startsWith("answer:") ? "green" : o?.startsWith("confirm:") ? "blue" : "amber";

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "–";
  const d = new Date(iso);
  if (isNaN(+d)) return iso;
  const s = (now - +d) / 1000;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 && new Date(now).toDateString() === d.toDateString())
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = Math.max(1, Math.round(s / 86400));
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((+t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function duration(sec: number) {
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${(sec / 3600).toFixed(1)} h`;
}

/** Make URLs in SMS text tappable (the picture-page link for phones that open links). */
export function splitLinks(text: string): { t: string; href?: string }[] {
  const out: { t: string; href?: string }[] = [];
  const re = /(https?:\/\/[^\s]+)/g;
  let pos = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > pos) out.push({ t: text.slice(pos, m.index) });
    out.push({ t: m[1], href: m[1] });
    pos = m.index + m[1].length;
  }
  if (pos < text.length) out.push({ t: text.slice(pos) });
  return out;
}
