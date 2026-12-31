"use client";

import { BadgeIndianRupee, Check, Pencil, Plus } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { CheckRow, FieldError, Rupees, useCatalog, type Catalog } from "@/components/admin/plans/catalog";
import { ConfirmButton, EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { ago, dateIN, rupees } from "@/lib/client/admin-api";
import {
  ACCESS_LABEL, FREE_PLAN_ID, PLANS_MAX, PLAN_NAME_CHARS, cardLines, discountPercent, groupFeatures, planInput, type CatalogPlan, type Errors, type PlanAccess, type PlanCatalog,
} from "@/lib/domain/plan-catalog";
import { PLAN_TIERS, type PlanTier } from "@/lib/domain/plans";

const ACCESS_HINT: Record<PlanTier, string> = {
  PREMIUM: "Expenses, reports, analytics, electricity split, staff, inventory, agreements and documents.",
  MULTI: "Everything Premium unlocks, plus caretakers who manage a property for the owner.",
};
const accessTone = (a: PlanAccess) => (a === "MULTI" ? "ink" : a === "PREMIUM" ? "blue" : "gray") as "ink" | "blue" | "gray";

/* --------------------------------------------------------------------- form */

type Draft = { name: string; access: PlanTier; price: string; was: string; featureIds: string[]; offered: boolean };

const draftOf = (p: CatalogPlan | null): Draft =>
  p
    ? { name: p.name, access: p.access === "FREE" ? "PREMIUM" : p.access, price: String(p.price), was: p.was === null ? "" : String(p.was), featureIds: p.featureIds, offered: p.offered }
    : { name: "", access: "PREMIUM", price: "", was: "", featureIds: [], offered: true };

function PlanForm({ plan, catalog, cat, onClose }: { plan: CatalogPlan | null; catalog: PlanCatalog; cat: Catalog; onClose: (saved: string | null) => void }) {
  const [d, setD] = useState<Draft>(() => draftOf(plan));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isFree = plan?.id === FREE_PLAN_ID;
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const price = Number(d.price);
  const off = d.was !== "" && Number.isInteger(price) && price > 0 ? discountPercent({ price, was: Number(d.was) }) : null;
  const allOn = d.featureIds.length === catalog.features.length;

  const save = async () => {
    const body = { ...d, was: d.was === "" ? null : d.was };
    const checked = planInput(body, catalog, plan);
    if (!checked.ok) {
      setErrors(checked.errors);
      setProblem(null);
      return;
    }
    setBusy(true);
    const failed = await cat.send(plan ? "PATCH" : "POST", plan ? `/plans/${encodeURIComponent(plan.id)}` : "/plans", body);
    setBusy(false);
    if (!failed) return onClose(plan ? `Saved ${checked.value.name}.` : `Added ${checked.value.name}.`);
    setErrors(failed.errors);
    setProblem(Object.keys(failed.errors).length ? null : failed.message);
  };

  return (
    <form
      className="mt-5 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label="Name">
        <input className={field} value={d.name} maxLength={PLAN_NAME_CHARS} placeholder="e.g. Starter" aria-invalid={!!errors.name || undefined} onChange={(e) => set({ name: e.target.value })} autoFocus={!plan} />
        <FieldError>{errors.name}</FieldError>
      </Field>

      {isFree ? (
        <p className="admin-well rounded-xl px-3 py-2.5 text-sm text-muted-2">Free is every owner’s plan: always ₹0, with the free tools. Its name and features can change.</p>
      ) : (
        <>
          <fieldset>
            <legend className="mb-1.5 text-xs font-bold text-ink">What it unlocks</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {PLAN_TIERS.map((t) => (
                <label key={t} className={`flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition-colors ${d.access === t ? "border-coral/60 bg-blush/60" : "border-ink/10 hover:bg-surface"}`}>
                  <input type="radio" name="access" className="mt-0.5 size-4 shrink-0 accent-primary" checked={d.access === t} onChange={() => set({ access: t })} />
                  <span>
                    <span className="block font-semibold text-ink">{ACCESS_LABEL[t]}</span>
                    <span className="block text-xs text-muted-2">{ACCESS_HINT[t]}</span>
                  </span>
                </label>
              ))}
            </div>
            <FieldError>{errors.access}</FieldError>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monthly price">
              <Rupees value={d.price} invalid={!!errors.price} onChange={(price) => set({ price })} />
            </Field>
            <Field label="Original price" optional>
              <Rupees value={d.was} placeholder="No offer" invalid={!!errors.was} onChange={(was) => set({ was })} />
            </Field>
          </div>
          {(errors.price || errors.was) && <FieldError>{errors.price ?? errors.was}</FieldError>}
          {off !== null && <p className="-mt-3 text-xs text-muted-2">Owners see <s>{rupees(Number(d.was))}</s> · <span className="font-semibold text-ok">{off}% off</span></p>}
        </>
      )}

      <fieldset>
        <div className="mb-1 flex items-center justify-between gap-3">
          <legend className="text-xs font-bold text-ink">Features on the card <span className="font-medium text-muted-2">({d.featureIds.length} of {catalog.features.length})</span></legend>
          <button type="button" className="text-xs font-semibold" onClick={() => set({ featureIds: allOn ? [] : catalog.features.map((x) => x.id) })}>{allOn ? "Clear all" : "Tick all"}</button>
        </div>
        <div className="admin-well max-h-80 overflow-y-auto rounded-xl p-1.5">
          {groupFeatures(catalog.features).map((g) => (
            <div key={g.category} role="group" aria-labelledby={`cat-${g.category}`}>
              <p id={`cat-${g.category}`} className="px-2.5 pt-2 pb-1 text-[11px] font-bold tracking-wide text-muted-2 uppercase">{g.name}</p>
              {g.features.map((x) => (
                <CheckRow key={x.id} checked={d.featureIds.includes(x.id)} hint={x.note} onChange={(on) => set({ featureIds: on ? [...d.featureIds, x.id] : d.featureIds.filter((id) => id !== x.id) })}>
                  {x.name}
                </CheckRow>
              ))}
            </div>
          ))}
        </div>
        <FieldError>{errors.featureIds}</FieldError>
        <p className="mt-1.5 text-xs text-muted-2">Missing one? <Link href="/plan-features">Add it on Plan features</Link>.</p>
      </fieldset>

      {!isFree && (
        <CheckRow checked={d.offered} onChange={(offered) => set({ offered })} hint="Turn off to stop showing it. Owners on it keep it, and you can still activate it.">
          <span className="font-semibold">Owners can ask for this plan</span>
        </CheckRow>
      )}

      {problem && <p role="alert" className="text-sm font-semibold text-brand-dark">{problem}</p>}
      <div className="flex justify-end gap-2 border-t border-ink/[0.07] pt-4">
        <Button type="button" variant="ghost" size="sm" onClick={() => onClose(null)}>Cancel</Button>
        <Button type="submit" size="sm" loading={busy}>{plan ? "Save plan" : "Add plan"}</Button>
      </div>
    </form>
  );
}

/* --------------------------------------------------------------------- card */

function PlanCard({ p, catalog, onEdit, onDelete }: { p: CatalogPlan; catalog: PlanCatalog; onEdit: () => void; onDelete: () => void }) {
  const off = discountPercent(p);
  const lines = cardLines(catalog, p);
  const lastOfAccess = p.access !== "FREE" && catalog.plans.filter((x) => x.access === p.access).length === 1;
  return (
    <section className={`admin-card flex flex-col rounded-2xl ${p.offered ? "" : "opacity-80"}`}>
      <div className="flex items-start justify-between gap-3 border-b border-ink/[0.07] px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-ink">{p.name}</h2>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl leading-none font-bold tracking-tight tabular-nums">{rupees(p.price)}</span>
            <span className="text-xs text-muted-2">{p.access === "FREE" ? "always" : "a month"}</span>
            {off !== null && p.was !== null && <span className="text-xs text-muted-2"><s className="tabular-nums">{rupees(p.was)}</s> · <span className="font-semibold text-ok">{off}% off</span></span>}
          </p>
        </div>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Pill tone={accessTone(p.access)}>{ACCESS_LABEL[p.access]}</Pill>
          {!p.offered && <Pill tone="gray">Not offered</Pill>}
        </span>
      </div>
      <ul className="flex-1 space-y-1.5 px-4 py-3 text-sm">
        {lines.map((l, i) => (
          <li key={l} className={`flex gap-2 ${i === 0 && l.startsWith("Everything in") ? "font-semibold" : ""}`}>
            <Check className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
            <span>{l}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t border-ink/[0.07] px-4 py-2.5">
        <span className="text-xs text-muted-2">{p.featureIds.length} features</span>
        <span className="flex items-center gap-1.5">
          {p.id !== FREE_PLAN_ID && (
            <ConfirmButton
              size="xs"
              disabled={lastOfAccess}
              confirmText={`Delete ${p.name}?`}
              onConfirm={onDelete}
            >
              Delete
            </ConfirmButton>
          )}
          <Button size="xs" variant="neutral" onClick={onEdit}><Pencil className="size-3.5" aria-hidden />Edit</Button>
        </span>
      </div>
      {lastOfAccess && <p className="-mt-1 px-4 pb-3 text-xs text-muted-2">The only plan with {ACCESS_LABEL[p.access].toLowerCase()}: add another before deleting it.</p>}
    </section>
  );
}

/* --------------------------------------------------------------------- page */

export default function Plans() {
  const cat = useCatalog();
  const [editing, setEditing] = useState<CatalogPlan | "new" | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const data = cat.data;
  const full = !!data && data.catalog.plans.length >= PLANS_MAX;

  return (
    <>
      <PageHeader
        title="Plans"
        description="What owners can buy, cheapest first. A plan’s access level decides what it unlocks; its features are what its card lists."
        actions={<Button size="sm" disabled={!data || full} title={full ? `At most ${PLANS_MAX} plans` : undefined} onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />New plan</Button>}
      />
      {cat.error && <ErrorCallout onRetry={cat.reload}>Couldn’t load the plans: {cat.error}</ErrorCallout>}
      {status && <p role={status.ok ? "status" : "alert"} className={`mb-4 text-sm font-semibold ${status.ok ? "text-ok" : "text-brand-dark"}`}>{status.text}</p>}

      {cat.loading && !data ? (
        <ListSkeleton rows={2} />
      ) : !data ? null : data.catalog.plans.length === 0 ? (
        <EmptyState title="No plans">Add a plan to start.</EmptyState>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.catalog.plans.map((p) => (
              <PlanCard
                key={p.id}
                p={p}
                catalog={data.catalog}
                onEdit={() => {
                  setStatus(null);
                  setEditing(p);
                }}
                onDelete={async () => {
                  const failed = await cat.send("DELETE", `/plans/${encodeURIComponent(p.id)}`);
                  setStatus(failed ? { ok: false, text: failed.message } : { ok: true, text: `Deleted ${p.name}. Owners already on it keep it until it ends.` });
                }}
              />
            ))}
          </div>
          <p className="mt-5 flex items-center gap-2 px-1 text-xs text-muted-2">
            <BadgeIndianRupee className="size-3.5 shrink-0 text-brand" aria-hidden />
            New prices apply to the next payment; owners already on a plan keep what they paid. The Android app shows its built-in plans until it reads them from here.
            {data.updatedAt && <> Last changed {ago(data.updatedAt)} ({dateIN(data.updatedAt)}){data.updatedBy?.name && <> by {data.updatedBy.name}</>}.</>}
          </p>
        </>
      )}

      {data && (
        <AppDialog
          open={editing !== null}
          onClose={() => setEditing(null)}
          wide
          keepOnOutsideClick
          title={editing === "new" ? "New plan" : `Edit ${editing?.name ?? "plan"}`}
          description={editing === "new" ? "Name it, choose what it unlocks and its price, and tick what its card lists." : undefined}
        >
          {editing !== null && (
            <PlanForm
              key={editing === "new" ? "new" : editing.id}
              plan={editing === "new" ? null : editing}
              catalog={data.catalog}
              cat={cat}
              onClose={(saved) => {
                setEditing(null);
                if (saved) setStatus({ ok: true, text: saved });
              }}
            />
          )}
        </AppDialog>
      )}
    </>
  );
}
