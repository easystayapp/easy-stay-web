"use client";

import { Building2, HousePlus, Plus, UserRoundPlus, UsersRound } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { AccessPill, BuildingsTable, ListingsTable, OwnerForm, PhoneLink, newListingHref, ownerHref } from "@/components/admin/field/parts";
import { CardHead, EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Panel, Segmented, usePaged, useAdminGet, useUrlState } from "@/components/admin/ui";
import { Figure } from "@/components/manage/premium-ui";
import { RowButtons, Table, Toolbar, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { dateIN } from "@/lib/client/admin-api";
import type { FieldDashboard } from "@/types/api";

const TABS = [["buildings", "Properties with rooms"], ["listings", "Single listings"], ["owners", "Owners"]] as const;
type Tab = (typeof TABS)[number][0];

const FIELD_VIEW = { tab: "buildings", q: "" };

export default function Page() {
  // The tab and search are read from the address, which isn't known while the page is prerendered.
  return (
    <Suspense>
      <FieldHome />
    </Suspense>
  );
}

/** Properties the team adds for owners it calls or visits, and those owners. */
function FieldHome() {
  const router = useRouter();
  const { data, error, loading, reload } = useAdminGet<FieldDashboard>("/field");
  // In the address, so Back from an owner or a property brings the same tab and search.
  const [{ tab: tabParam, q: find }, setUrl] = useUrlState(FIELD_VIEW);
  const tab: Tab = TABS.some(([t]) => t === tabParam) ? (tabParam as Tab) : "buildings";
  const setTab = (t: Tab) => setUrl({ tab: t });
  const setFind = (q: string) => setUrl({ q });
  const [adding, setAdding] = useState(false);

  const q = find.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const owners = (data?.owners ?? []).filter((o) => !q || o.name.toLowerCase().includes(q) || (digits.length >= 4 && o.phone.includes(digits)));
  const listings = (data?.listings ?? []).filter((l) => !q || [l.title, l.ownerName, l.locality, l.city].some((s) => s.toLowerCase().includes(q)));
  const buildings = (data?.buildings ?? []).filter((b) => !q || [b.name, b.ownerName, b.locality, b.city].some((s) => s.toLowerCase().includes(q)));
  const pagedBuildings = usePaged(buildings, q);
  const pagedOwners = usePaged(owners, q);
  const pagedListings = usePaged(listings, q);
  const all = data?.buildings ?? [];
  const live = (data?.listings ?? []).filter((l) => l.status === "active" && !l.adminBlockReason).length + all.filter((b) => b.onlineRooms > 0).length;
  const expired = (data?.listings ?? []).filter((l) => l.status === "expired" && !l.handedOver).length + all.filter((b) => !b.handedOver && b.expiredRooms > 0).length;
  const handed = (data?.owners ?? []).filter((o) => o.linkedUid).length;

  return (
    <>
      <PageHeader
        title="Add properties"
        description="Add a PG, room or flat for an owner you called or visited. Hand it over when they want to manage it themselves."
        actions={
          <Button size="sm" onClick={() => setAdding(true)}>
            <UserRoundPlus aria-hidden /> Add owner
          </Button>
        }
      />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the team’s properties: {error}</ErrorCallout>}

      {adding && (
        <Panel icon={UserRoundPlus} title="Add an owner">
          <p className="mb-3 max-w-[70ch] text-sm text-muted-2">
            The owner needs no account. You add their properties for them now; when they want to use EasyStay themselves, give them access from their page and everything moves to their account.
          </p>
          <OwnerForm onCancel={() => setAdding(false)} onSaved={(o) => router.push(newListingHref(o.id))} />
        </Panel>
      )}

      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : data && data.owners.length === 0 ? (
        !adding && (
          <EmptyState title="No owners added yet">
            Start with the owner: their name and the number seekers should call. Then add their property and print its To-Let board.
          </EmptyState>
        )
      ) : (
        data && (
          <>
            <section className="admin-card mb-4 rounded-2xl p-5">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
                <Figure label="Owners added" value={String(data.owners.length)} hint={`${handed} with owner access`} />
                <Figure label="Properties added" value={String(data.listings.length + all.length)} hint={`${all.reduce((n, b) => n + b.rooms, 0)} rooms in ${all.length} with rooms`} />
                <Figure label="Live now" value={String(live)} tone="ok" hint="Seekers can find these" />
                <Figure label="Expired" value={String(expired)} hint="Repost to bring them back" />
              </dl>
            </section>

            <Toolbar>
              <Segmented label="What to show" options={TABS} value={tab} onChange={setTab} counts={{ buildings: buildings.length, listings: listings.length, owners: owners.length }} />
              <span className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="Find an owner or a property"
                  placeholder="Find by name, phone or area"
                  className="admin-field h-10 w-full sm:w-64 rounded-xl px-3 text-sm text-ink outline-none"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                />
                <ButtonLink href={newListingHref()} size="sm" variant="neutral">
                  <Plus aria-hidden /> Add property
                </ButtonLink>
              </span>
            </Toolbar>

            {tab === "buildings" ? (
              <section className="admin-card overflow-hidden rounded-2xl">
                <CardHead title="PGs and buildings, with their rooms" icon={Building2} right={<span className="text-xs text-muted-2 tabular-nums">{buildings.length}</span>} />
                {buildings.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-muted-2">{q ? "Nothing matches." : "None yet. Add a property, then its floors, rooms and beds."}</p>
                ) : (
                  <BuildingsTable rows={pagedBuildings.rows} owner />
                )}
                <Pager {...pagedBuildings} />
              </section>
            ) : tab === "listings" ? (
              <section className="admin-card overflow-hidden rounded-2xl">
                <CardHead title="Single listings added by the team" icon={HousePlus} right={<span className="text-xs text-muted-2 tabular-nums">{listings.length}</span>} />
                {listings.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-muted-2">{q ? "Nothing matches." : "No single listings. A PG or building with rooms is under “Properties with rooms”."}</p>
                ) : (
                  <ListingsTable rows={pagedListings.rows} owner onChanged={() => void reload()} />
                )}
                <Pager {...pagedListings} />
              </section>
            ) : (
              <section className="admin-card overflow-hidden rounded-2xl">
                <CardHead title="Owners" icon={UsersRound} right={<span className="text-xs text-muted-2 tabular-nums">{owners.length}</span>} />
                {owners.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-muted-2">Nothing matches.</p>
                ) : (
                  <Table head={["Owner", "Phone", "Properties", "Access", "Added", ""]} min="40rem">
                    {pagedOwners.rows.map((o) => (
                      <tr key={o.id}>
                        <td className={td("first")}>
                          <Link href={ownerHref(o.id)} className="font-bold text-ink hover:text-brand-dark">{o.name}</Link>
                          {o.address && <span className="block max-w-[22rem] truncate text-muted-2">{o.address}</span>}
                        </td>
                        <td className={td()}><PhoneLink phone={o.phone} /></td>
                        <td className={`${td()} tabular-nums`}>
                          {o.listings}
                          <span className="block text-xs text-muted-2">{o.liveListings} live</span>
                        </td>
                        <td className={td()}><AccessPill o={o} /></td>
                        <td className={`${td()} whitespace-nowrap text-muted-2 tabular-nums`}>{dateIN(o.createdAt)}</td>
                        <td className={td("last")}>
                          <RowButtons>
                            <ButtonLink href={ownerHref(o.id)} size="xs" variant="neutral">Open</ButtonLink>
                            {!o.linkedUid && <ButtonLink href={newListingHref(o.id)} size="xs" variant="soft"><Plus aria-hidden /> Property</ButtonLink>}
                          </RowButtons>
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
                <Pager {...pagedOwners} />
              </section>
            )}
          </>
        )
      )}
    </>
  );
}
