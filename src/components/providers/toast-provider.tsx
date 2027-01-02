"use client";

import { Check, TriangleAlert } from "lucide-react";
import { createContext, useCallback, useRef, useState } from "react";

type Tone = "success" | "error";
export type Toast = (message: string, tone?: Tone) => void;

export const ToastContext = createContext<Toast>(() => {});

/** How long the toast takes to drop away before it unmounts (matches its exit animation). */
const LEAVE_MS = 180;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string; tone: Tone; leaving: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<Toast>((message, tone = "success") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message, tone, leaving: false });
    // An error needs reading (and often acting on), so it stays a little longer.
    timer.current = setTimeout(
      () => {
        setToast((t) => t && { ...t, leaving: true });
        timer.current = setTimeout(() => setToast(null), LEAVE_MS);
      },
      tone === "error" ? 5000 : 3200,
    );
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-[70] flex justify-center px-4 md:bottom-8">
        {toast && (
          <div
            key={toast.id}
            role="status"
            data-leaving={toast.leaving || undefined}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-[14px] bg-ink px-4 py-4 text-sm font-semibold text-white shadow-[var(--shadow-sheet)] animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-4 duration-[420ms] ease-emphasized data-leaving:animate-out data-leaving:fade-out-0 data-leaving:slide-out-to-bottom-2 data-leaving:duration-180 data-leaving:ease-exit data-leaving:fill-mode-forwards motion-reduce:zoom-in-100 motion-reduce:slide-in-from-bottom-0 motion-reduce:data-leaving:slide-out-to-bottom-0"
          >
            {toast.tone === "success" ? (
              <Check aria-hidden className="size-[18px] text-[#6EE7A8]" strokeWidth={2.6} />
            ) : (
              <TriangleAlert aria-hidden className="size-[18px] text-[#FFD98A]" />
            )}
            {toast.message}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
