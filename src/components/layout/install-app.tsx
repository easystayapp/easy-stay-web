"use client";

import { Download, EllipsisVertical, Share, SquarePlus, X } from "lucide-react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { iosHomeScreenApp } from "@/lib/client/in-app-browser";
import { INSTALL_EVENT, INSTALLED, type InstallWay, installWay, offerInstall } from "@/lib/client/install";
import { installAnswer, storeInstallAnswer } from "@/lib/client/prefs";

/** The pages for looking around. Not over a form, a chat or a page with its own bottom bar. */
const CARD_ON = [/^\/$/, /^\/search$/, /^\/properties$/, /^\/pg\//, /^\/saved$/, /^\/guides/, /^\/profile$/];
/** Lets the page settle first. */
const CARD_DELAY_MS = 1500;

/** On a short phone the card would cover the home page's Search button, so there it waits until that scrolls clear. */
const subscribeView = (changed: () => void) => {
  window.addEventListener("scroll", changed, { passive: true });
  window.addEventListener("resize", changed);
  return () => {
    window.removeEventListener("scroll", changed);
    window.removeEventListener("resize", changed);
  };
};
/** The card, the tab bar under it and a gap. */
const CARD_ZONE_PX = 200;
const searchClear = () => {
  const search = document.getElementById("home-search");
  return !!search && search.getBoundingClientRect().bottom <= window.innerHeight - CARD_ZONE_PX;
};

const answer = (value: string) => {
  storeInstallAnswer(value);
  window.dispatchEvent(new Event(INSTALL_EVENT));
};

const subscribe = (changed: () => void) => {
  const installed = () => {
    window.esInstall = null;
    answer(INSTALLED);
  };
  window.addEventListener(INSTALL_EVENT, changed);
  window.addEventListener("appinstalled", installed);
  return () => {
    window.removeEventListener(INSTALL_EVENT, changed);
    window.removeEventListener("appinstalled", installed);
  };
};
const currentWay = () => installWay(navigator.userAgent, window.matchMedia("(display-mode: standalone)").matches || iosHomeScreenApp(navigator));
const currentOffer = () => offerInstall(installAnswer(), !!window.esInstall, Date.now());

/** `way` is null on the server, on a computer and in the installed app. `start` installs, or shows how. */
function useInstall() {
  const way = useSyncExternalStore(subscribe, currentWay, () => null);
  const offered = useSyncExternalStore(subscribe, currentOffer, () => false);
  const [steps, setSteps] = useState(false);
  const start = async () => {
    const ready = window.esInstall;
    if (!ready) return setSteps(true);
    window.esInstall = null; // it opens once
    await ready.prompt();
    const { outcome } = await ready.userChoice;
    answer(outcome === "accepted" ? INSTALLED : String(Date.now()));
  };
  return { way, offered, start, steps: way && steps ? <Steps way={way} onClose={() => setSteps(false)} /> : null };
}

/** The offer above the phone tab bar. Dismissed, it stays away for 30 days; the footer's link stays. */
export function InstallCard() {
  const pathname = usePathname();
  const { way, offered, start, steps } = useInstall();
  // A new function each render, so the button is looked for again once a page change has drawn it.
  const clear = useSyncExternalStore(subscribeView, () => pathname !== "/" || searchClear(), () => false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), CARD_DELAY_MS);
    return () => clearTimeout(t);
  }, []);
  const ios = way !== "android";
  const show = way && offered && settled && clear && CARD_ON.some((re) => re.test(pathname));
  return (
    <>
      {show && (
        <section
          aria-label="Install EasyStay"
          className="glass-menu fixed inset-x-4 bottom-[calc(5.25rem+max(1rem,env(safe-area-inset-bottom)))] z-30 mx-auto flex max-w-md animate-in items-center gap-2 rounded-[24px] p-3 duration-[420ms] ease-emphasized fade-in-0 slide-in-from-bottom-4 motion-reduce:slide-in-from-bottom-0 md:hidden"
        >
          <Image src="/brand/icon-192.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-xl border border-line" />
          <div className="ml-1 flex min-w-0 flex-1 flex-col">
            <span className="text-sm leading-tight font-extrabold">{ios ? "Add EasyStay to your home screen" : "Install EasyStay"}</span>
            {!ios && <span className="text-sm leading-tight text-muted-2 max-[359px]:hidden">Opens like an app</span>}
          </div>
          <Button size="sm" className="shrink-0" onClick={() => void start()}>
            {ios ? "How" : "Install"}
          </Button>
          <button type="button" aria-label="Not now" onClick={() => answer(String(Date.now()))} className="press flex size-10 shrink-0 items-center justify-center rounded-full text-muted-2 hover:text-ink">
            <X aria-hidden className="size-5" />
          </button>
        </section>
      )}
      {steps}
    </>
  );
}

/** The footer's way back to it, on phones only. */
export function InstallLink({ className }: { className?: string }) {
  const { way, start, steps } = useInstall();
  if (!way) return null;
  return (
    <li className="md:hidden">
      <button type="button" onClick={() => void start()} className={className}>
        {way === "android" ? "Install the app" : "Add to home screen"}
      </button>
      {steps}
    </li>
  );
}

const STEPS: Record<InstallWay, { icon: typeof Share; text: ReactNode }[]> = {
  android: [
    { icon: EllipsisVertical, text: <>Open your browser&apos;s <b>menu</b></> },
    { icon: Download, text: <>Tap <b>Install app</b> or <b>Add to Home screen</b></> },
    { icon: SquarePlus, text: <>Tap <b>Install</b> or <b>Add</b> to confirm</> },
  ],
  "ios-safari": [
    { icon: Share, text: <>Tap <b>Share</b> in Safari&apos;s toolbar (it may be behind the <b>···</b> button)</> },
    { icon: SquarePlus, text: <>Scroll down and tap <b>Add to Home Screen</b></> },
    { icon: Download, text: <>Tap <b>Add</b></> },
  ],
  "ios-other": [
    { icon: Share, text: <>Tap <b>Share</b> beside the address</> },
    { icon: SquarePlus, text: <>Scroll down and tap <b>Add to Home Screen</b></> },
    { icon: Download, text: <>Tap <b>Add</b></> },
  ],
};

function Steps({ way, onClose }: { way: InstallWay; onClose: () => void }) {
  return (
    <AppDialog open onClose={onClose} title={way === "android" ? "Install EasyStay" : "Add EasyStay to your home screen"}>
      <ol className="mt-4 flex flex-col gap-2">
        {STEPS[way].map(({ icon: Icon, text }, i) => (
          <li key={i} className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4 text-base">
            <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blush text-brand">
              <Icon className="size-5" />
            </span>
            <span className="min-w-0">{text}</span>
          </li>
        ))}
      </ol>
      <Button block className="mt-6" onClick={onClose}>
        Got it
      </Button>
    </AppDialog>
  );
}
