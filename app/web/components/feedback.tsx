"use client";
// Toasts + a promise-based confirm dialog (no window.confirm/alert: they look bad on video and block automation).
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { Button, cn } from "./ui";

type ToastKind = "ok" | "err" | "info";
type Toast = { id: number; kind: ToastKind; text: string };
type ConfirmOpts = { title: string; body?: ReactNode; ok?: string; cancel?: string; tone?: "primary" | "danger" | "warn" };

const Ctx = createContext<{ toast: (text: string, kind?: ToastKind) => void; confirm: (o: ConfirmOpts) => Promise<boolean>; dialogOpen: boolean } | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dlg, setDlg] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: ToastKind = "info") => {
    const id = ++seq.current;
    setToasts(t => [...t, { id, kind, text }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>(res => { resolver.current = res; setDlg(o); }), []);
  const close = (v: boolean) => { resolver.current?.(v); resolver.current = null; setDlg(null); };

  return (
    <Ctx.Provider value={{ toast, confirm, dialogOpen: !!dlg }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4" role="status">
        {toasts.map(t => (
          <div key={t.id} className={cn("fv-in pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-xl px-4 py-3 text-sm text-white shadow-xl",
            t.kind === "ok" ? "bg-brand-900" : t.kind === "err" ? "bg-red-800" : "bg-zinc-900")}>
            {t.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : t.kind === "err" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {dlg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[2px]" onMouseDown={e => e.target === e.currentTarget && close(false)}
          onKeyDown={e => e.key === "Escape" && close(false)}>
          <div className="fv-in w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label={dlg.title}>
            <h2 className="text-lg font-semibold tracking-tight">{dlg.title}</h2>
            <div className="mt-2 text-sm text-zinc-600">{dlg.body}</div>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => close(false)}>{dlg.cancel ?? "Cancel"}</Button>
              <Button variant={dlg.tone ?? "primary"} onClick={() => close(true)} autoFocus>{dlg.ok ?? "Confirm"}</Button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useFeedback() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useFeedback outside FeedbackProvider");
  return c;
}
