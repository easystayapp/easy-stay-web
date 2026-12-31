"use client";

import { ChevronLeft, Flag, Plus } from "lucide-react";
import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { RequireAuth } from "@/components/auth/guards";
import { ToDashboard } from "@/components/auth/to-dashboard";
import { CaseCard, GrievanceDialog } from "@/components/profile/cases";
import { Button } from "@/components/ui/button";
import { CardListSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import type { MyCase } from "@/types/api";

function Reports() {
  const [items, setItems] = useState<MyCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems((await api.myCases()).items);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="container-page flex max-w-3xl flex-col gap-5 py-6 md:py-10">
      <Link href="/profile" className="inline-flex items-center gap-1 self-start text-sm font-bold">
        <ChevronLeft aria-hidden className="size-4" /> Profile
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-extrabold tracking-tight md:text-[30px]">Reports & grievances</h1>
          <p className="text-sm text-muted-foreground">We acknowledge within 24 hours and resolve within 15 days.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setFiling(true)}>
          <Plus aria-hidden className="size-4" /> Raise a grievance
        </Button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!items ? (
        !error && <CardListSkeleton label="Loading reports" />
      ) : items.length === 0 ? (
        <EmptyState icon={<Flag className="size-7" />} title="Nothing reported" body="Reports you make on listings, and grievances you raise, show up here with their status." />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((c) => (
            <CaseCard key={c.id} c={c} />
          ))}
        </ul>
      )}
      {filing && (
        <GrievanceDialog
          onClose={() => setFiling(false)}
          onFiled={() => {
            setFiling(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Grievance tracker: the user's reports and grievances with SLA progress. An owner's is in the Manage dashboard. */
export default function ReportsPage() {
  return <RequireAuth title="Log in to see your reports">{(me) => (me.ownerToolsOn ? <ToDashboard href="/manage/profile/reports" /> : <Reports />)}</RequireAuth>;
}
