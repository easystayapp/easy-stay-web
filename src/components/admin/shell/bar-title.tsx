"use client";

import { type ReactNode, createContext, useContext, useEffect } from "react";
import { createPortal } from "react-dom";

/** A page's title and what it is for, shown at the left of the top bar on wider screens. */
export type BarTitle = { title: string; description?: ReactNode };

/** `set` puts the page's title in the bar; `slot` is where the page's actions go, left of search. */
export const BarTitleCtx = createContext<{ set: (t: BarTitle | null) => void; slot: HTMLElement | null }>({ set: () => {}, slot: null });

/** Puts this page's title in the top bar while the page is open. */
export function useBarTitle(title: string, description?: ReactNode) {
  const { set } = useContext(BarTitleCtx);
  useEffect(() => {
    set({ title, description });
    // Pages are client components, so the tab's name is set here; it makes several open tabs tellable apart.
    document.title = `${title} · EasyStay Admin`;
    return () => {
      set(null);
      document.title = "EasyStay Admin";
    };
  }, [set, title, description]);
}

/** Renders a page's actions in the top bar (wider screens only), keeping the page's own context. */
export function BarActions({ children }: { children: ReactNode }) {
  const { slot } = useContext(BarTitleCtx);
  return slot ? createPortal(children, slot) : null;
}
