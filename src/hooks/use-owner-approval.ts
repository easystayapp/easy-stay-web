"use client";

import { useEffect } from "react";
import { api } from "@/lib/client/api";
import { useAuth } from "./use-auth";

const EVERY_MS = 20_000;

/**
 * While someone waits for verification, re-checks their account every 20 s
 * and whenever the tab comes back into view, so the page unlocks by itself
 * once EasyStay approves (or blocks) them. Only a change refreshes the shared
 * profile; a failed check leaves it as it is.
 */
export function useOwnerApprovalWatch(active: boolean) {
  const { me, refreshMe } = useAuth();
  const status = me?.ownerStatus;
  const toolsOn = me?.ownerToolsOn;

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const fresh = await api.me().catch(() => null);
      if (!stopped && fresh && (fresh.ownerStatus !== status || fresh.ownerToolsOn !== toolsOn)) await refreshMe();
    };
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [active, status, toolsOn, refreshMe]);
}
