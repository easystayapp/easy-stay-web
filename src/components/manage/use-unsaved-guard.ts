"use client";

import { useEffect } from "react";

/**
 * While `dirty`, the browser asks before the tab is closed, reloaded or sent to another site, so a
 * long form isn't lost to a slip. Pass false once the form is saved and the warning goes.
 *
 * A link inside the app doesn't unload the page, so the browser never asks there: put the returned
 * `confirmLeave` on the onClick of a Cancel or back link, and it asks before the link is followed.
 */
export function useUnsavedGuard(dirty: boolean, question = "Leave without saving? Your changes will be lost.") {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Chrome before 119 and Safari only ask when returnValue is set.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** For a link's onClick: stops the link unless the user agrees to lose the changes. */
  const confirmLeave = (e: { preventDefault: () => void }) => {
    if (dirty && !window.confirm(question)) e.preventDefault();
  };
  return { confirmLeave };
}
