"use client";

import { Command as CommandPrimitive, defaultFilter } from "cmdk";
import { signOut } from "firebase/auth";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { Dialog as DialogPrimitive } from "radix-ui";
import { CornerDownLeft, LogOut, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { firebaseAuth } from "@/lib/client/firebase";
import { SECTIONS, lookupActions, lookupValue, paletteScore } from "./nav";
import { useQueueBadges } from "./queue-counts";

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** "⌘K" on a Mac, "Ctrl K" elsewhere. */
export function ShortcutHint({ className = "" }: { className?: string }) {
  const [mac, setMac] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMac(isMac()), []);
  return (
    <kbd className={`rounded-md border border-current/20 px-2 py-1 font-sans text-[11px] font-semibold ${className}`}>
      {mac ? "⌘K" : "Ctrl K"}
    </kbd>
  );
}

/** Opens on ⌘K / Ctrl+K from anywhere in the console. */
export function useCommandShortcut(setOpen: (fn: (open: boolean) => boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
}

const itemClass =
  "relative z-[1] flex min-h-10 cursor-pointer items-center gap-4 rounded-xl px-3 py-2 text-sm font-semibold text-ink select-none data-[selected=true]:text-brand-dark data-[selected=true]:**:[svg]:text-brand";
const groupClass = "p-2 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:text-muted-2";

/** Jump to any page, or look up a user (email, phone, name) or a listing (id). */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const badges = useQueueBadges();
  const [q, setQ] = useState("");
  const lookups = lookupActions(q);

  const go = (href: string) => {
    onOpenChange(false);
    setQ("");
    router.push(href);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setQ(""); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px] duration-250 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-150" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 admin-float overflow-hidden rounded-2xl outline-none duration-250 ease-emphasized data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:slide-in-from-top-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.98] data-[state=closed]:duration-150 data-[state=closed]:ease-exit motion-reduce:zoom-in-100 motion-reduce:zoom-out-100 motion-reduce:slide-in-from-top-0"
        >
          <DialogPrimitive.Title className="sr-only">Search the admin</DialogPrimitive.Title>
          <CommandPrimitive
            loop
            label="Search the admin"
            // Look-ups are built from what was typed, so they always match; pages use cmdk's fuzzy score.
            filter={(value, search, keywords) => paletteScore(value, () => defaultFilter(value, search, keywords))}
          >
            <div className="flex items-center gap-4 border-b border-ink/[0.07] px-4">
              <Search className="size-4 shrink-0 text-muted-2" aria-hidden />
              <CommandPrimitive.Input
                value={q}
                onValueChange={setQ}
                placeholder="Jump to a page, or type an email, phone or id"
                className="h-14 w-full bg-transparent text-base text-ink outline-none placeholder:text-muted-2"
              />
            </div>
            <CommandPrimitive.List className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain">
              <SlideThumb menu className="thumb-tint rounded-xl" />
              <CommandPrimitive.Empty className="px-4 py-8 text-center text-sm text-muted-2">
                Nothing matches. Try an email, a phone number or an id.
              </CommandPrimitive.Empty>
              {SECTIONS.map((s) => (
                <CommandPrimitive.Group key={s.title ?? "home"} heading={s.title ?? "Pages"} className={groupClass}>
                  {s.items.map(({ href, label, icon: Icon, keywords }) => (
                    <CommandPrimitive.Item key={href} value={label} keywords={[href.slice(1), ...(keywords ?? [])]} onSelect={() => go(href)} className={itemClass}>
                      <Icon className="size-4 shrink-0 text-muted-2" aria-hidden />
                      <span className="flex-1">{label}</span>
                      {badges[href] && (
                        <span className={`rounded-full px-2 text-[11px] font-bold tabular-nums ${badges[href]!.urgent ? "bg-brand text-white" : "bg-blush text-brand-dark"}`}>
                          {badges[href]!.text} waiting
                        </span>
                      )}
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              ))}
              {/*
                After the pages: typing “faq” or “payments” should open that page on Enter, not a user search.
                A group of its own, beside the sections and not inside one: cmdk hides a group when none of
                its own rows match, and an email or an id matches no page. No forceMount: cmdk stops counting
                a force-mounted row, so “Nothing matches” would show above it.
              */}
              {lookups.length > 0 && (
                <CommandPrimitive.Group heading="Look up" className={groupClass}>
                  {lookups.map((l) => (
                    <CommandPrimitive.Item key={l.href} value={lookupValue(l.href)} onSelect={() => go(l.href)} className={itemClass}>
                      <Search className="size-4 shrink-0 text-muted-2" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{l.label}</span>
                      <CornerDownLeft className="size-3.5 shrink-0 text-muted-2" aria-hidden />
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              )}
              <CommandPrimitive.Group heading="Account" className={groupClass}>
                <CommandPrimitive.Item value="Sign out" onSelect={() => { onOpenChange(false); void signOut(firebaseAuth()); }} className={itemClass}>
                  <LogOut className="size-4 shrink-0 text-muted-2" aria-hidden />
                  Sign out
                </CommandPrimitive.Item>
              </CommandPrimitive.Group>
            </CommandPrimitive.List>
            <div className="flex items-center gap-4 admin-well border-t border-white/70 px-4 py-2 text-xs text-muted-2">
              <span><kbd className="font-sans font-semibold">↑↓</kbd> to move</span>
              <span><kbd className="font-sans font-semibold">Enter</kbd> to open</span>
              <span><kbd className="font-sans font-semibold">Esc</kbd> to close</span>
            </div>
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
