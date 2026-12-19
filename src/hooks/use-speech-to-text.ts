"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useToast } from "@/hooks/use-toast";
import { appendDictation, dictationProblem, readResults } from "@/lib/client/dictation";

/** The part of the browser's speech recogniser used here (lib.dom types its events, not the recogniser). */
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognizerClass = new () => Recognizer;

/** Chrome, Edge, Safari and Samsung Internet have it (Chrome and Safari prefixed); Firefox does not. */
function recognizerClass(): RecognizerClass | null {
  if (typeof window === "undefined" || !window.isSecureContext) return null;
  const w = window as Window & { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => {};
const isSupported = () => recognizerClass() !== null;
const onServer = () => false;

export interface SpeechToTextOptions {
  /** The field's current text: spoken words go after it. */
  value: string;
  onChange: (next: string) => void;
  /** The field's character limit: dictation stops adding past it. */
  maxLength?: number;
  /** BCP 47 language of the speech. Indian English by default. */
  lang?: string;
}

/**
 * Voice typing into a text field with the browser's speech recogniser. Words show as they are
 * heard (interim results) and settle when the browser is sure. `supported` is false on the server
 * and in browsers without the API, so a button can hide without a hydration mismatch.
 */
export function useSpeechToText({ value, onChange, maxLength, lang = "en-IN" }: SpeechToTextOptions) {
  const supported = useSyncExternalStore(noSubscribe, isSupported, onServer);
  const [listening, setListening] = useState(false);
  const toast = useToast();
  const recognizer = useRef<Recognizer | null>(null);
  /** Set once the person asks to stop: late words then only land if the field is still as we left it. */
  const stopping = useRef(false);
  const latest = useRef({ value, onChange, maxLength });
  useEffect(() => {
    latest.current = { value, onChange, maxLength };
  });

  /** Ends the session without waiting for words still being recognised. */
  const abort = useCallback(() => {
    const r = recognizer.current;
    if (!r) return;
    r.onresult = r.onerror = r.onend = null;
    r.abort();
    recognizer.current = null;
    setListening(false);
  }, []);

  /** Ends the session; words already spoken still land. */
  const stop = useCallback(() => {
    const r = recognizer.current;
    if (!r) return;
    stopping.current = true;
    r.stop();
  }, []);

  const start = useCallback(() => {
    const Recognizer = recognizerClass();
    if (!Recognizer || recognizer.current) return;
    const r = new Recognizer();
    r.lang = lang;
    r.interimResults = true;
    // Chrome on Android repeats words in continuous mode, so there a pause ends the session.
    r.continuous = !/Android/i.test(navigator.userAgent);
    r.maxAlternatives = 1;

    const initial = latest.current.value;
    // `base` is the text the words go after; `from` the first result not yet part of it.
    const session = { base: initial, from: 0, settled: 0, emitted: initial, previous: initial };
    stopping.current = false;

    r.onresult = (event) => {
      const { value, onChange, maxLength } = latest.current;
      // The field changed under us (typed in): keep that text and add only new words. Cleared (sent)
      // or changed after a stop, late words don't belong to it any more.
      if (value !== session.emitted && value !== session.previous) {
        if (stopping.current || value === "") return abort();
        session.base = value;
        session.from = session.settled;
      }
      const { text, settled } = readResults(event.results, session.from);
      session.settled = settled;
      const next = appendDictation(session.base, text, maxLength);
      session.previous = session.emitted;
      session.emitted = next;
      if (next !== value) onChange(next);
    };
    r.onerror = (event) => {
      const problem = dictationProblem(event.error);
      if (problem) toast(problem, "error");
    };
    r.onend = () => {
      if (recognizer.current !== r) return;
      recognizer.current = null;
      setListening(false);
    };

    recognizer.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      recognizer.current = null;
    }
  }, [lang, toast, abort]);

  const toggle = useCallback(() => (recognizer.current ? stop() : start()), [start, stop]);

  // A hidden tab can't keep the microphone; stop rather than leave it half-on.
  useEffect(() => {
    if (!listening) return;
    const onHide = () => document.hidden && stop();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [listening, stop]);

  // Closing the dialog or leaving the page turns the microphone off.
  useEffect(() => abort, [abort]);

  return { supported, listening, start, stop, abort, toggle };
}
