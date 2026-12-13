"use client";

import { UsersRound } from "lucide-react";
import { CardHead, Pill } from "@/components/admin/ui";
import { CaretakingPanel } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { Screen } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import type { Dashboard } from "@/lib/manage/views";

export default function Caretaking() {
  return (
    <Screen title="Caretaker invites" description="Places other owners asked you to look after: their rooms, tenants, rent, complaints and notices.">
      {(d) => (
        <div className="max-w-3xl">
          <CaretakingPanel />
          <YourCaretakers d={d} />
        </div>
      )}
    </Screen>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The other side, for an owner: who looks after each of their own properties, and a way to the
 * property's Caretakers card, where they invite and remove people.
 */
function YourCaretakers({ d }: { d: Dashboard }) {
  const { owns, plan } = useManage();
  const mine = d.buildings.map((v) => v.building).filter((b) => owns(b));
  if (mine.length === 0) return null;

  return (
    <section className="admin-card mb-4 rounded-2xl">
      <CardHead title="Caretakers of your properties" icon={UsersRound} right={!plan.teamOn ? <Pill>Multi-user</Pill> : undefined} />
      <div className="border-b border-ink/[0.07] px-5 py-3">
        <p className="max-w-[65ch] text-sm text-muted-2">To let someone look after one of your properties, open it and invite their email under Caretakers.</p>
      </div>
      <ul className="divide-y divide-ink/[0.07]">
        {mine.map((b) => {
          const names = Object.values(b.caretakers).map((n) => n || "Caretaker");
          const waiting = b.caretakerEmails.length;
          const who = [names.length === 0 ? "" : plan.teamOn ? `${names.join(", ")} ${names.length === 1 ? "has" : "have"} access` : `Access paused for ${names.join(", ")}`, waiting > 0 ? `${count(waiting, "invite", "invites")} waiting` : ""].filter(Boolean).join(" · ");
          return (
            <li key={b.id} className="flex items-center gap-3 px-5 py-3.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{b.name}</span>
                <span className="block text-muted-2">{who || "No caretakers yet"}</span>
              </span>
              <ButtonLink href={`/manage/properties/${b.id}#caretakers`} size="xs" variant="neutral" className="shrink-0">
                {who ? "Manage" : "Invite"}
              </ButtonLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
