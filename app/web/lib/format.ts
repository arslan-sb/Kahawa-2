// Plain-language problem names (Swahili matches app/pipeline.py PROBLEM_NAMES) and small formatters.

export const PROBLEMS: Record<string, { en: string; sw: string; color: string }> = {
  coffee_leaf_rust: { en: "Coffee leaf rust", sw: "Kutu ya majani ya kahawa", color: "#ea580c" },
  coffee_berry_disease: { en: "Coffee berry disease", sw: "Ugonjwa wa matunda ya kahawa", color: "#9f1239" },
  coffee_berry_borer: { en: "Coffee berry borer", sw: "Kipekecha (mashimo kwenye matunda)", color: "#92400e" },
  antestia_bug: { en: "Antestia bug", sw: "Kunguni wa kahawa", color: "#4d7c0f" },
  drought_stress: { en: "Drought stress", sw: "Ukame", color: "#ca8a04" },
  waterlogging: { en: "Waterlogging", sw: "Maji kujaa shambani", color: "#0369a1" },
  nutrient_deficiency: { en: "Nutrient deficiency", sw: "Upungufu wa mbolea", color: "#65a30d" },
  unknown_other: { en: "Not recognised", sw: "Haijatambuliwa", color: "#a1a1aa" },
};

export function problem(k: string | null | undefined) {
  return (k && PROBLEMS[k]) || { en: k ? k.replace(/_/g, " ") : "Not recognised", sw: "Haijatambuliwa", color: "#a1a1aa" };
}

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
