"use client";

import { Star } from "lucide-react";
import Link from "@/components/ui/link";
import { CardHead, EmptyState } from "@/components/admin/ui";
import { AccountScreen, LoadNote, ProfileTabs, useLoaded } from "@/components/manage/account";
import { dateIN } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import { RATING_RELATION_LABEL } from "@/lib/domain/catalog";

const loadRatings = () => api.myRatings().then((r) => r.items);

export default function Ratings() {
  const ratings = useLoaded(loadRatings);
  return (
    <AccountScreen title="Profile" description="Places you rated after contacting their owner.">
      <ProfileTabs />
      <LoadNote loaded={ratings} what="your ratings" />
      {ratings.data &&
        (ratings.data.length === 0 ? (
          <EmptyState title="No ratings yet">
            After you contact an owner through EasyStay, you can rate the property, the owner and the area.
            <span className="mt-4 block">
              <ButtonLink href="/properties" size="sm">Find a place</ButtonLink>
            </span>
          </EmptyState>
        ) : (
          <section className="admin-card mb-4 rounded-2xl">
            <CardHead title="My ratings" icon={Star} right={<span className="text-xs text-muted-2">{ratings.data.length}</span>} />
            <ul className="divide-y divide-ink/[0.07]">
              {ratings.data.map((r) => (
                <li key={r.id} className="px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <Link href={`/properties/${r.property.id}`} className="block truncate font-bold text-ink">{r.property.title}</Link>
                      <span className="block text-muted-2">
                        {r.property.locality} · {RATING_RELATION_LABEL[r.relation]} · {dateIN(new Date(r.updatedAt).getTime())}
                      </span>
                    </div>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="flex items-center gap-1 font-bold tabular-nums">
                        <Star className="size-4 fill-star text-star" aria-hidden />
                        {r.combined.toFixed(1)}
                        <span className="sr-only"> out of 5</span>
                      </span>
                      <Link href={`/properties/${r.property.id}/rate`} className="font-bold">Edit rating</Link>
                    </span>
                  </div>
                  {r.review && <p className="mt-1.5 max-w-[75ch] text-muted-2">{r.review}</p>}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </AccountScreen>
  );
}
