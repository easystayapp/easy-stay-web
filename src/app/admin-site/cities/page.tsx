"use client";

import { MapPinned, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, CardHead, ConfirmButton, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { RowButtons, Table, stackedLabel, td } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { AdminApiError, adminFetch, fieldProblem } from "@/lib/client/admin-api";
import type { AdminCities, AdminCity } from "@/types/api";

/** Brings the form into view when it opens (once per open: the function never changes, so React calls it only on mount). */
const reveal = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
const lines = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);

/** Adds a city or edits one. Localities are typed one per line. */
function CityForm({ city, onSaved, onCancel }: { city: AdminCity | null; onSaved: (d: AdminCities) => void; onCancel: () => void }) {
  const [label, setLabel] = useState(city?.label ?? "");
  const [name, setName] = useState(city?.name ?? "");
  const [state, setState] = useState(city?.state ?? "");
  const [order, setOrder] = useState(String(city?.order ?? ""));
  const [active, setActive] = useState(city?.active ?? true);
  const [localities, setLocalities] = useState((city?.localities ?? []).join("\n"));
  const [popular, setPopular] = useState((city?.popular ?? []).join("\n"));
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const bad = (k: string) => (problems[k] ? true : undefined);
  // Each refused field says its own problem under itself; only what belongs to no field is said under the form.
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const placed = ["label", "state", "localities"].some((k) => problems[k]);
  const count = lines(localities).length;
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        const body = { label, name, state, order: order === "" ? undefined : Number(order), active, localities: lines(localities), popular: lines(popular) };
        onSaved(await adminFetch<AdminCities>(city ? `/catalog/cities/${encodeURIComponent(city.id)}` : "/catalog/cities", { method: city ? "PUT" : "POST", body }));
      } catch (e) {
        if (e instanceof AdminApiError && e.details) setProblems(e.details);
        throw e;
      }
    }, "Saved.");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="City" hint="The short name shown on the site." error={why("label")}>
          <input autoFocus className={field} maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} aria-invalid={bad("label")} />
        </Field>
        <Field label="Full name" optional={!city} hint={city ? "Saved on its listings, so it can’t change." : "If longer than the short name, e.g. a metropolitan region."}>
          <input className={field} maxLength={80} value={name} disabled={!!city} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="State" error={why("state")}>
          <input className={field} maxLength={40} value={state} onChange={(e) => setState(e.target.value)} aria-invalid={bad("state")} />
        </Field>
        <Field label="Position" optional hint="Lower numbers come first.">
          <input className={field} type="number" inputMode="numeric" min={0} max={999} value={order} onChange={(e) => setOrder(e.target.value)} />
        </Field>
        <Field label="Localities" hint={`One per line. ${count} now. Owners choose from these when listing.`} error={why("localities")} className="sm:col-span-2">
          <textarea className={`${field} h-56 resize-y py-2`} value={localities} onChange={(e) => setLocalities(e.target.value)} aria-invalid={bad("localities")} />
        </Field>
        <Field label="Popular localities" optional hint="Up to 12, one per line, from the list beside. Shown first as quick choices." className="sm:col-span-2">
          <textarea className={`${field} h-56 resize-y py-2`} value={popular} onChange={(e) => setPopular(e.target.value)} />
        </Field>
        <label className="flex cursor-pointer gap-2.5 text-sm sm:col-span-2 lg:col-span-4">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>
            <span className="block font-bold">Offered on the site</span>
            <span className="block max-w-[65ch] text-muted-2">Off: the city is no longer offered to owners or seekers. Listings already in it keep working.</span>
          </span>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" loading={act.busy}>{city ? "Save changes" : "Add city"}</Button>
        <Button size="sm" variant="ghost" disabled={act.busy} onClick={onCancel}>Cancel</Button>
      </div>
      <Note error={placed ? null : act.error} />
    </form>
  );
}

export default function Cities() {
  const { data: loaded, error, loading, reload } = useAdminGet<AdminCities>("/catalog/cities");
  const [changed, setChanged] = useState<AdminCities | null>(null);
  const data = changed ?? loaded;
  // "new", a city's id, or nothing open.
  const [editing, setEditing] = useState<string | null>(null);
  const act = useAction();
  const open = editing && editing !== "new" ? data?.items.find((c) => c.id === editing) ?? null : null;
  const call = (path: string, method: "POST" | "DELETE", ok: string) => act.run(async () => setChanged(await adminFetch<AdminCities>(`/catalog/cities/${path}`, { method })), ok);
  return (
    <>
      <PageHeader
        title="Cities & localities"
        description="The cities EasyStay works in and the localities owners choose from when listing."
        actions={<Button size="sm" onClick={() => setEditing("new")}><Plus aria-hidden /> Add city</Button>}
      />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the cities: {error}</ErrorCallout>}
      {data && data.items.length === 0 && !editing && <EmptyState title="No cities yet">Add the first city EasyStay works in, with the localities owners choose from.</EmptyState>}
      {editing && (editing === "new" || open) && (
        <div ref={reveal} key={editing} className="scroll-mt-24">
        <Panel icon={editing === "new" ? Plus : Pencil} title={editing === "new" ? "Add a city" : `Edit ${open!.label}`}>
          <CityForm
            key={editing}
            city={open}
            onCancel={() => setEditing(null)}
            onSaved={(d) => {
              setChanged(d);
              setEditing(null);
            }}
          />
        </Panel>
        </div>
      )}
      {loading && !data ? (
        <ListSkeleton rows={3} />
      ) : (
        data && (
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead title="Cities" icon={MapPinned} right={<span className="text-xs text-muted-2 tabular-nums">{data.items.length}</span>} />
            <Note error={act.error} done={act.done} />
            <Table head={["City", "State", "Localities", "Listings", "Status", ""]} min="40rem">
              {data.items.map((c) => (
                <tr key={c.id}>
                  <td className={td("first")}>
                    <span className="font-bold">{c.label}</span>
                    {c.name !== c.label && <span className="block max-w-[18rem] truncate text-muted-2">{c.name}</span>}
                  </td>
                  <td className={td()}>{c.state}</td>
                  <td className={`${td()} tabular-nums`}>
                    {c.localities.length}<span className={stackedLabel}> localities</span>
                    <span className="block text-xs text-muted-2 @max-[34rem]:ml-1 @max-[34rem]:inline">{c.popular.length} popular</span>
                  </td>
                  <td className={`${td()} tabular-nums`}>{c.listings}<span className={stackedLabel}> {c.listings === 1 ? "listing" : "listings"}</span></td>
                  <td className={`${td()} whitespace-nowrap`}>
                    <span className="flex flex-wrap gap-1.5">
                      {c.active ? <Pill tone="green">On</Pill> : <Pill tone="gray">Off</Pill>}
                      {c.isDefault && <Pill tone="blue">Default</Pill>}
                    </span>
                  </td>
                  <td className={td("last")}>
                    <RowButtons>
                      <Button size="xs" variant="neutral" onClick={() => setEditing(c.id)}><Pencil aria-hidden /> Edit</Button>
                      {c.active && !c.isDefault && <Button size="xs" variant="neutral" disabled={act.busy} onClick={() => void call(`${encodeURIComponent(c.id)}/default`, "POST", `${c.label} is now the default city.`)}>Make default</Button>}
                      {!c.isDefault && c.listings === 0 && (
                        <ConfirmButton size="xs" confirmText={`Yes, delete ${c.label}`} disabled={act.busy} onConfirm={() => void call(encodeURIComponent(c.id), "DELETE", `${c.label} deleted.`)}>Delete</ConfirmButton>
                      )}
                    </RowButtons>
                  </td>
                </tr>
              ))}
            </Table>
            <p className="border-t border-ink/[0.07] px-5 py-3 text-xs text-muted-2">A city with listings can’t be deleted: turn it off instead. The default city is what a new visitor sees first.</p>
          </section>
        )
      )}
    </>
  );
}
