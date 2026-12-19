"use client";

import { useEffect, useRef } from "react";
import { Mic } from "lucide-react";
import { cx } from "@/lib/client/cx";
import { useSpeechToText, type SpeechToTextOptions } from "@/hooks/use-speech-to-text";

/**
 * The microphone toggle. Coral and pulsing while it listens; a press on it never takes focus from
 * the text field, so the caret stays where the words go.
 */
export function VoiceButton({ listening, onToggle, className }: { listening: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      data-slot="voice-button"
      aria-pressed={listening}
      title={listening ? "Stop dictation" : "Speak instead of typing"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onToggle}
      className={cx(
        "relative inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&_svg]:size-4",
        listening ? "bg-primary text-primary-foreground hover:bg-brand-dark" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-primary/40 motion-reduce:animate-none" />}
      <Mic aria-hidden className="relative" />
      {listening && <span aria-hidden className="absolute -end-0.5 -top-0.5 size-2.5 animate-pulse rounded-full border-2 border-white bg-destructive motion-reduce:animate-none" />}
      <span className="sr-only">{listening ? "Stop dictation" : "Speak instead of typing"}</span>
    </button>
  );
}

/**
 * Wraps a textarea with a microphone in its top-right corner (clear of the resize grip). Speech is
 * added after the text with a space, cut to `maxLength`; it stops when focus leaves the field, the
 * form is sent or the field goes away. Where the browser can't take speech (Firefox) it adds nothing.
 *
 * ```tsx
 * <Dictation value={text} onChange={setText} maxLength={500}>
 *   <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
 * </Dictation>
 * ```
 */
export function Dictation({ children, className, ...speech }: SpeechToTextOptions & { children: React.ReactNode; className?: string }) {
  const { supported, listening, toggle, stop, abort } = useSpeechToText(speech);
  const box = useRef<HTMLDivElement>(null);

  // Sending clears the field; words still being recognised must not land in it afterwards.
  useEffect(() => {
    const form = listening ? box.current?.closest("form") : null;
    if (!form) return;
    form.addEventListener("submit", abort);
    return () => form.removeEventListener("submit", abort);
  }, [listening, abort]);

  return (
    <div
      ref={box}
      className={cx("relative", supported && "[&>textarea]:pe-11", className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) stop();
      }}
    >
      {children}
      {supported && <VoiceButton listening={listening} onToggle={toggle} className="absolute end-1.5 top-1.5" />}
      <span aria-live="polite" className="sr-only">{listening ? "Listening…" : ""}</span>
    </div>
  );
}
