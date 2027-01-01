"use client";

import { VerifiedTick } from "@/components/property/safety-badges";
import { Heart } from "lucide-react";
import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/auth/guards";
import { useSaved } from "@/hooks/use-saved";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState, ErrorNote } from "@/components/ui/primitives";
import { PropertyImage } from "@/components/ui/property-image";
import { PropertyGridSkeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import type { SavedItem } from "@/types/api";
import { formatRupees } from "@/lib/domain/format";
import { listingPath } from "@/lib/domain/slug";

function SavedList() {
  const { isSaved, toggle } = useSaved();
  const [items, setItems] = useState<SavedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .saved()
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!items) return <PropertyGridSkeleton label="Loading saved properties" />;
  const visible = items.filter((i) => isSaved(i.property.id));
  if (!visible.length) {
    return (
      <EmptyState
        icon={<Heart className="size-7" />}
        title="Nothing saved yet"
        body="Tap the heart on any listing to keep it here."
        action={<ButtonLink href="/properties" size="sm">Browse places</ButtonLink>}
      />
    );
  }
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {visible.map(({ property: p, available }) => (
        <li key={p.id} className="flex min-w-0 flex-col gap-4 rounded-[20px] border border-line p-4 shadow-[var(--shadow-card)]">
          <div className="flex gap-4">
            <PropertyImage src={p.coverUrl} alt={p.title} seed={p.id} className="size-24 shrink-0 rounded-[14px]" iconSize={26} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className={`chip mb-1 self-start ${available ? "bg-ok-bg text-ok" : "bg-pause-bg text-pause"}`}>
                {available ? "Available" : "Unavailable"}
              </span>
              {available ? (
                <Link href={listingPath(p)} className="line-clamp-2 text-base leading-snug font-bold text-ink hover:text-brand">
                  {p.title}
                  {p.safety?.verified && <> <VerifiedTick /></>}
                </Link>
              ) : (
                <span className="line-clamp-2 text-base leading-snug font-bold text-muted-foreground">{p.title}</span>
              )}
              <span className="text-sm text-muted-foreground">
                {p.locality}, {p.city}
                {!available && " · rented or expired"}
              </span>
              {available ? (
                <span className="text-base font-extrabold text-brand">
                  {formatRupees(p.rent)}
                  <span className="text-sm font-semibold text-muted-foreground">/month</span>
                </span>
              ) : null}
            </div>
          </div>
          {/* Held to the bottom, so the buttons of cards side by side line up. */}
          <div className="mt-auto flex gap-2 border-t border-line pt-4">
            <Button variant="neutral" size="sm" className="flex-1" onClick={() => toggle(p.id)} aria-label={`Remove ${p.title} from saved`}>
              <Heart aria-hidden className={`size-4 text-brand ${available ? "fill-brand" : ""}`} />
              Remove
            </Button>
            {available && (
              <ButtonLink href={listingPath(p)} size="sm" className="flex-1" aria-label={`View ${p.title}`}>
                View place
              </ButtonLink>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SavedSection({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className={embedded ? "flex flex-col gap-6" : "container-page flex flex-col gap-6 py-6 md:py-10"}>
      <div className="flex flex-col gap-1">
        <h1 className="type-title">Saved properties</h1>
        <p className="text-sm text-muted-foreground">Places you liked, in one spot.</p>
      </div>
      <RequireAuth title="Log in to see saved places" subtitle="Your saved places stay in one spot, on every device.">
        {() => <SavedList />}
      </RequireAuth>
    </div>
  );
}
