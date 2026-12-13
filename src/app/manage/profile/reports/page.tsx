"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/admin/ui";
import { AccountScreen, LoadNote, ProfileTabs, useLoaded } from "@/components/manage/account";
import { Toolbar } from "@/components/manage/ui";
import { CaseCard, GrievanceDialog } from "@/components/profile/cases";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

const loadCases = () => api.myCases().then((r) => r.items);

/** The signed-in person's reports on listings and grievances to EasyStay, with where each stands. */
export default function Reports() {
  const cases = useLoaded(loadCases);
  const [filing, setFiling] = useState(false);
  return (
    <AccountScreen title="Profile" description="We acknowledge within 24 hours and resolve within 15 days.">
      <ProfileTabs />
      <Toolbar>
        <p className="max-w-[60ch] text-sm text-muted-2">Reports you make on listings, and grievances you raise with EasyStay.</p>
        <Button size="sm" variant="neutral" onClick={() => setFiling(true)}>
          <Plus aria-hidden /> Raise a grievance
        </Button>
      </Toolbar>
      <LoadNote loaded={cases} what="your reports" />
      {cases.data &&
        (cases.data.length === 0 ? (
          <EmptyState title="Nothing reported">Reports you make on listings, and grievances you raise, show up here with their status.</EmptyState>
        ) : (
          <ul className="space-y-4">
            {cases.data.map((c) => (
              <CaseCard key={c.id} c={c} className="admin-card rounded-2xl p-5" />
            ))}
          </ul>
        ))}
      {filing && (
        <GrievanceDialog
          onClose={() => setFiling(false)}
          onFiled={() => {
            setFiling(false);
            void cases.reload();
          }}
        />
      )}
    </AccountScreen>
  );
}
