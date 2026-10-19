/* Field Voice – shared helpers for phone.html, officer.html, demo.html. Plain JS, no build, works offline. */
"use strict";
const FV = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  // Plain-language problem names (Luganda `lg` DRAFT names match app/pipeline.py PROBLEM_NAMES).
  const PROBLEMS = {
    coffee_wilt_disease:     {en: "Coffee wilt disease",      lg: "Obulwadde bw'okukala kw'emmwanyi", color: "#7a2e2e"},
    black_coffee_twig_borer: {en: "Black coffee twig borer",  lg: "Akawuka akasima mu matabi", color: "#3d3a36"},
    coffee_red_blister:      {en: "Red blister disease",      lg: "Amabala amamyufu ku mmwanyi", color: "#c0392b"},
    leaf_caterpillars:       {en: "Leaf-eating caterpillars", lg: "Ebisaanyi ebirya ebikoola", color: "#5b6b2f"},
    coffee_berry_borer:      {en: "Coffee berry borer",       lg: "Akawuka akafumita emmwanyi", color: "#8a5a2b"},
    coffee_leaf_rust:        {en: "Coffee leaf rust",         lg: "Obuwunga bwa kyenvu ku bikoola", color: "#d9622b"},
    unknown_other:           {en: "Not recognised",           lg: "Tekitegeerekese", color: "#9a9d98"},
  };
  const problem = (k) => PROBLEMS[k] || {en: k ? String(k).replace(/_/g, " ") : "Not recognised", lg: "Tekitegeerekese", color: "#9a9d98"};
  const pchip = (k, lang = "en") => `<span class="pchip" style="--pc:${problem(k).color}">${esc(problem(k)[lang])}</span>`;

  // Minimal inline icons (stroke SVG).
  const P = {
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    play: '<polygon points="7 4 20 12 7 20 7 4"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
    signal: '<path d="M12 2 2 20h20z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="16.5" x2="12.01" y2="16.5"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    back: '<polyline points="15 18 9 12 15 6"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    wifiOff: '<line x1="1" y1="1" x2="23" y2="23"/><path d="M16.7 11.1A10.9 10.9 0 0 1 19 12.5M5 12.5a11 11 0 0 1 5.2-2.5M10.7 5A16 16 0 0 1 22.6 9M1.4 9a16 16 0 0 1 4.7-2.9M8.5 16.1a6 6 0 0 1 7 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  };
  const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ""}</svg>`;

  class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
  async function api(method, path, body) {
    const opt = {method, headers: {}};
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    let r;
    try { r = await fetch(path, opt); }
    catch { throw new ApiError("The Kahawa server is not reachable. Is it running?", 0); }
    let data = null;
    try { data = await r.json(); } catch {}
    if (!r.ok) {
      const d = data && data.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : r.statusText;
      throw new ApiError(d || `Request failed (${r.status})`, r.status);
    }
    return data;
  }

  function toast(msg, kind = "", ms = 3800) {
    let box = $("fv-toasts");
    if (!box) { box = document.createElement("div"); box.id = "fv-toasts"; box.setAttribute("role", "status"); document.body.appendChild(box); }
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.innerHTML = (kind === "ok" ? icon("check") : kind === "err" || kind === "warn" ? icon("alert") : "") + `<div>${msg}</div>`;
    box.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 260); }, ms);
  }

  // Promise-based confirm dialog. bodyHtml is trusted HTML (callers escape their data).
  function confirmDialog({title, bodyHtml = "", ok = "Confirm", cancel = "Cancel", kind = ""}) {
    return new Promise(resolve => {
      const d = document.createElement("dialog");
      d.className = "fv-dialog";
      d.innerHTML = `<div class="dh">${esc(title)}</div><div class="db">${bodyHtml}</div>
        <div class="df"><button class="btn ghost" value="0">${esc(cancel)}</button><button class="btn ${kind}" value="1">${esc(ok)}</button></div>`;
      document.body.appendChild(d);
      FV.dialogOpen = true;
      const done = (v) => { FV.dialogOpen = false; d.close(); d.remove(); resolve(v); };
      d.querySelectorAll("button").forEach(b => b.onclick = () => done(b.value === "1"));
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
      d.showModal();
      d.querySelector('button[value="1"]').focus();
    });
  }

  const bilingual = (local, en, lang = "lg") => `<div class="quote"><div class="sw"><span class="lang">${esc(String(lang).toUpperCase())}</span>${esc(local)}</div><div class="en"><span class="lang">EN</span>${esc(en)}</div></div>`;

  function ago(iso) {
    if (!iso) return "–";
    const d = new Date(iso); if (isNaN(d)) return esc(iso);
    const s = (Date.now() - d) / 1000;
    if (s < 45) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400 && new Date().toDateString() === d.toDateString()) return d.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    const days = Math.round(s / 86400);
    return days <= 1 ? "yesterday" : days + " days ago";
  }
  function isoWeek(d = new Date()) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
    return `${y}-W${String(w).padStart(2, "0")}`;
  }

  return {$, esc, PROBLEMS, problem, pchip, icon, api, ApiError, toast, confirmDialog, bilingual, ago, isoWeek, dialogOpen: false};
})();
