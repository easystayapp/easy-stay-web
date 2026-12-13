"use client";

import { type ReactNode, createContext, useContext, useEffect } from "react";

/** A page's title and what it is for, shown at the left of the top bar on wider screens. */
export type BarTitle = { title: string; description?: ReactNode };

export const BarTitleCtx = createContext<(t: BarTitle | null) => void>(() => {});

/** Puts this page's title in the top bar while the page is open. */
export function useBarTitle(title: string, description?: ReactNode) {
  const set = useContext(BarTitleCtx);
  useEffect(() => {
    set({ title, description });
    return () => set(null);
  }, [set, title, description]);
}
