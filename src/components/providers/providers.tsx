"use client";

import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { cityFromCookie, storeCity, storedCity, syncCityCookie } from "@/lib/client/prefs";
import type { Catalog } from "@/lib/domain/content";
import { useCatalog } from "@/hooks/use-catalog";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { AuthProvider } from "./auth-provider";
import { CatalogProvider } from "./catalog-provider";
import { ToastProvider } from "./toast-provider";

/* ----------------------------------------------------------------- city */

export const CityContext = createContext<{
  city: string;
  setCity: (c: string) => void;
  /**
   * The city remembered on this device has been applied (always true after the first effects).
   * Until then `city` is the default one the server rendered: fetches that depend on the city
   * wait for this, so they go out once and not once per city.
   */
  ready: boolean;
}>({
  city: "",
  setCity: () => {},
  ready: true,
});

function CityProvider({ children }: { children: React.ReactNode }) {
  const { cities, defaultCity } = useCatalog();
  // Starts from the default city, as the server rendered it, so the first render matches the HTML.
  const [state, setState] = useState({ city: defaultCity, ready: false });
  useEffect(() => {
    // The cookie stands in where this device's storage is empty or blocked: the server may have rendered from it.
    const stored = storedCity() ?? cityFromCookie(document.cookie);
    // Ignore a remembered city that is no longer offered.
    const known = stored && cities.some((c) => c.label === stored) ? stored : null;
    // Remembered before the cookie existed: copy it, so the server knows it next time.
    if (known) syncCityCookie(known);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setState((s) => (s.ready && !known ? s : { city: known ?? s.city, ready: true }));
  }, [cities]);
  const setCity = useCallback((c: string) => {
    setState({ city: c, ready: true });
    storeCity(c);
  }, []);
  const value = useMemo(() => ({ city: state.city, setCity, ready: state.ready }), [state, setCity]);
  return <CityContext.Provider value={value}>{children}</CityContext.Provider>;
}

/* ---------------------------------------------------------------- saved */

export interface SavedContextValue {
  isSaved: (id: string) => boolean;
  toggle: (id: string) => Promise<void>;
}

export const SavedContext = createContext<SavedContextValue>({ isSaved: () => false, toggle: async () => {} });

function SavedProvider({ children }: { children: React.ReactNode }) {
  const { user, requireLogin, refreshMe } = useAuth();
  const toast = useToast();
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear on sign-out
      setIds(new Set());
      return;
    }
    let cancelled = false;
    api
      .savedIds()
      .then((r) => !cancelled && setIds(new Set(r.ids)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  const toggle = useCallback(
    async (id: string) => {
      const ok = await requireLogin({
        title: "Log in to save properties",
        subtitle: "Your saved places stay in one spot, on every device.",
      });
      if (!ok) return;
      const was = ids.has(id);
      setIds((s) => {
        const n = new Set(s);
        if (was) n.delete(id);
        else n.add(id);
        return n;
      });
      try {
        if (was) await api.unsave(id);
        else await api.save(id);
        toast(was ? "Removed from saved" : "Saved to your list");
        void refreshMe();
      } catch (e) {
        setIds((s) => {
          const n = new Set(s);
          if (was) n.add(id);
          else n.delete(id);
          return n;
        });
        toast(errorMessage(e), "error");
      }
    },
    [ids, requireLogin, refreshMe, toast],
  );

  const value = useMemo(() => ({ isSaved: (id: string) => ids.has(id), toggle }), [ids, toggle]);
  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

export function Providers({ catalog, children }: { catalog: Catalog; children: React.ReactNode }) {
  return (
    <CatalogProvider value={catalog}>
      <ToastProvider>
        <AuthProvider>
          <CityProvider>
            <SavedProvider>{children}</SavedProvider>
          </CityProvider>
        </AuthProvider>
      </ToastProvider>
    </CatalogProvider>
  );
}
