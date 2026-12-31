"use client";

import { Heart } from "lucide-react";
import Link from "@/components/ui/link";
import { CardHead, EmptyState, Pill } from "@/components/admin/ui";
import { AccountScreen, LoadNote, ProfileTabs, useLoaded } from "@/components/manage/account";
import { rupees } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { useSaved } from "@/hooks/use-saved";
import { api } from "@/lib/client/api";
import { listingPath } from "@/lib/domain/slug";

const loadSaved = () => api.saved().then((r) => r.items);

export default function Saved() {
  const { isSaved, toggle } = useSaved();
  const saved = useLoaded(loadSaved);
  // Un-saving takes the row away at once; the list is read again only when the page opens.
  const shown = saved.data?.filter((i) => isSaved(i.property.id)) ?? [];

  return (
    <AccountScreen title="Profile" description="Places you liked, in one spot.">
      <ProfileTabs />
      <LoadNote loaded={saved} what="your saved properties" />
      {saved.data &&
        (shown.length === 0 ? (
          <EmptyState title="Nothing saved yet">
            Tap the heart on any listing to keep it here.
            <span className="mt-4 block">
              <ButtonLink href="/properties" size="sm">Browse places</ButtonLink>
            </span>
          </EmptyState>
        ) : (
          <section className="admin-card mb-4 rounded-2xl">
            <CardHead title="Saved properties" icon={Heart} right={<span className="text-xs text-muted-2">{shown.length}</span>} />
            <ul className="divide-y divide-ink/[0.07]">
              {shown.map(({ property: p, available }) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <PropertyImage src={p.coverUrl} alt="" seed={p.id} className="size-14 shrink-0 rounded-xl" iconSize={20} />
                  <div className="min-w-0 flex-1 text-sm">
                    {available ? (
                      <Link href={listingPath(p)} className="block truncate font-bold text-ink">{p.title}</Link>
                    ) : (
                      <span className="block truncate font-bold text-muted-2">{p.title}</span>
                    )}
                    <span className="block truncate text-muted-2">
                      {p.locality}, {p.city}
                      {available ? ` · ${rupees(p.rent)}/month` : " · rented or expired"}
                    </span>
                  </div>
                  <Pill tone={available ? "green" : "gray"}>{available ? "Available" : "No longer available"}</Pill>
                  <Button size="sm" variant="ghost" onClick={() => void toggle(p.id)}>
                    Remove<span className="sr-only"> {p.title} from saved</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </AccountScreen>
  );
}
