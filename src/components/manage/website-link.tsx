"use client";

import { Check, Copy, ExternalLink, Globe } from "lucide-react";
import { useState } from "react";
import { CardHead } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { absoluteUrl } from "@/lib/seo";

/** The listing's public page: the link to share, print, or give to Google Maps as the place's website. */
export const listingUrl = (id: string) => absoluteUrl(`/properties/${id}`);

/** Copies `text`; where the clipboard is closed to the page, shows it to copy by hand. */
async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("Copy this link", text);
  }
}

/** A small "Copy link" button for a listing row. */
export function CopyLinkButton({ id, size = "sm" }: { id: string; size?: "sm" | "xs" }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size={size}
      variant="neutral"
      title="Copy this listing’s website link, to share it or add it to Google Maps"
      onClick={async () => {
        await copyText(listingUrl(id));
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <Check aria-hidden className="text-ok" /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/**
 * The listing's website link with how to put it on the place's Google Maps profile, so people
 * who find the PG on Maps land on its EasyStay page.
 */
export function WebsiteLinkCard({ id, className = "" }: { id: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const url = listingUrl(id);
  return (
    <section className={`admin-card rounded-2xl text-left ${className}`}>
      <CardHead title="Website link" icon={Globe} />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            readOnly
            aria-label="Website link"
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="admin-field h-10 min-w-0 flex-1 basis-56 rounded-xl px-3 font-mono text-xs text-ink outline-none"
          />
          <Button
            size="sm"
            onClick={async () => {
              await copyText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
          <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex h-10 items-center gap-1.5 px-1 text-[13px] font-bold">
            <ExternalLink className="size-4" aria-hidden /> Open<span className="sr-only"> (new tab)</span>
          </a>
        </div>
        <div className="text-sm text-muted-2">
          <p className="font-bold text-ink">Add it to Google Maps</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>Open Google Maps signed in as the owner of the place’s Business Profile, and open the profile.</li>
            <li>Choose <span className="font-semibold text-ink">Edit profile</span>, then <span className="font-semibold text-ink">Contact</span>, then <span className="font-semibold text-ink">Website</span>.</li>
            <li>Paste this link and save. Google shows it after a short review.</li>
          </ol>
          <p className="mt-2">The link stays the same when the listing is edited or reposted.</p>
        </div>
      </div>
    </section>
  );
}
