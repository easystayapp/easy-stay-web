"use client";

import { ArrowDown, ArrowUp, ListChecks, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { CheckRow, FieldError, useCatalog, type Catalog } from "@/components/admin/plans/catalog";
import { CardHead, ConfirmButton, EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/client/admin-api";
import { FEATURES_MAX, FEATURE_NAME_CHARS, FEATURE_NOTE_CHARS, featureInput, featureUse, type Errors, type PlanCatalog, type PlanFeature } from "@/lib/domain/plan-catalog";

/* --------------------------------------------------------------------- form */

function FeatureForm({ feature, catalog, cat, onClose }: { feature: PlanFeature | null; catalog: PlanCatalog; cat: Catalog; onClose: (saved: string | null) => void }) {
  const [name, setName] = useState(feature?.name ?? "");
  const [note, setNote] = useState(feature?.note ?? "");
  const [planIds, setPlanIds] = useState<string[]>(() => (feature ? catalog.plans.filter((p) => p.featureIds.includes(feature.id)).map((p) => p.id) : []));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const checked = featureInput({ name, note }, catalog.features.filter((x) => x.id !== feature?.id));
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setBusy(true);
    const failed = await cat.send(feature ? "PATCH" : "POST", feature ? `/plan-features/${encodeURIComponent(feature.id)}` : "/plan-features", { name, note, planIds });
    setBusy(false);
    if (!failed) return onClose(feature ? `Saved “${checked.value.name}”.` : `Added “${checked.value.name}”.`);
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
      <Field label="Name" hint="What owners read on the plan card.">
        <input className={field} value={name} maxLength={FEATURE_NAME_CHARS} placeholder="e.g. Late fee reminders" aria-invalid={!!errors.name || undefined} onChange={(e) => setName(e.target.value)} autoFocus />
        <FieldError>{errors.name}</FieldError>
      </Field>
      <Field label="Note for the team" optional hint="Owners don’t see it.">
        <input className={field} value={note} maxLength={FEATURE_NOTE_CHARS} placeholder="e.g. Unlocked by Premium tools" onChange={(e) => setNote(e.target.value)} />
        <FieldError>{errors.note}</FieldError>
      </Field>
      <fieldset>
        <legend className="mb-1 text-xs font-bold text-ink">Listed on</legend>
        <div className="admin-well rounded-xl p-1.5">
          {catalog.plans.map((p) => (
            <CheckRow key={p.id} checked={planIds.includes(p.id)} hint={p.offered ? rupees(p.price) + (p.price ? " a month" : "") : "Not offered"} onChange={(on) => setPlanIds(on ? [...planIds, p.id] : planIds.filter((x) => x !== p.id))}>
              {p.name}
            </CheckRow>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted-2">Listing a feature doesn’t unlock it: a plan’s access level does that.</p>
      </fieldset>
      {problem && <p role="alert" className="text-sm font-semibold text-brand-dark">{problem}</p>}
      <div className="flex justify-end gap-2 border-t border-ink/[0.07] pt-4">
        <Button type="button" variant="ghost" size="sm" onClick={() => onClose(null)}>Cancel</Button>
        <Button type="submit" size="sm" loading={busy}>{feature ? "Save feature" : "Add feature"}</Button>
      </div>
    </form>
  );
}

/* --------------------------------------------------------------------- page */

export default function PlanFeatures() {
  const cat = useCatalog();
  const [editing, setEditing] = useState<PlanFeature | "new" | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [moving, setMoving] = useState(false);
  const data = cat.data;
  const c = data?.catalog;
  const use = c ? featureUse(c) : {};
  const full = !!c && c.features.length >= FEATURES_MAX;

  const move = async (i: number, by: -1 | 1) => {
    if (!c) return;
    const ids = c.features.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    setMoving(true);
    const failed = await cat.send("POST", "/plan-features/order", { ids });
    setMoving(false);
    setStatus(failed ? { ok: false, text: failed.message } : null);
  };

  return (
    <>
      <PageHeader
        title="Plan features"
        description="The lines plan cards list. Cards list them in this order."
        actions={<Button size="sm" disabled={!c || full} title={full ? `At most ${FEATURES_MAX} features` : undefined} onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />New feature</Button>}
      />
      {cat.error && <ErrorCallout>Couldn’t load the features: {cat.error}</ErrorCallout>}
      {status && <p role={status.ok ? "status" : "alert"} className={`mb-4 text-sm font-semibold ${status.ok ? "text-ok" : "text-brand-dark"}`}>{status.text}</p>}

      {cat.loading && !c ? (
        <ListSkeleton rows={2} />
      ) : !c ? null : c.features.length === 0 ? (
        <EmptyState title="No features">Add the first line plan cards will list.</EmptyState>
      ) : (
        <section className="admin-card overflow-hidden rounded-2xl">
          <CardHead icon={ListChecks} title="Features" right={<span className="text-xs text-muted-2 tabular-nums">{c.features.length} of {FEATURES_MAX}</span>} />
          <ol className="divide-y divide-ink/[0.07]">
            {c.features.map((x, i) => {
              const plans = use[x.id] ?? [];
              return (
                <li key={x.id} className="grid gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center">
                  <span className="hidden text-xs text-muted-2 tabular-nums md:block">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{x.name}</p>
                    {x.note && <p className="text-xs text-muted-2">{x.note}</p>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {plans.length ? plans.map((p) => <Pill key={p.id} tone={p.offered ? "blue" : "gray"}>{p.name}</Pill>) : <span className="text-xs text-muted-2">On no plan</span>}
                  </div>
                  <div className="flex items-center gap-1 md:justify-end">
                    <Button size="icon-sm" variant="ghost" aria-label={`Move “${x.name}” up`} disabled={moving || i === 0} onClick={() => void move(i, -1)}><ArrowUp className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Move “${x.name}” down`} disabled={moving || i === c.features.length - 1} onClick={() => void move(i, 1)}><ArrowDown className="size-3.5" /></Button>
                    <Button
                      size="xs"
                      variant="neutral"
                      onClick={() => {
                        setStatus(null);
                        setEditing(x);
                      }}
                    >
                      <Pencil className="size-3.5" aria-hidden />Edit
                    </Button>
                    <ConfirmButton
                      size="xs"
                      confirmText={plans.length ? `Delete it and take it off ${plans.map((p) => p.name).join(", ")}?` : "Delete it?"}
                      onConfirm={async () => {
                        const failed = await cat.send("DELETE", `/plan-features/${encodeURIComponent(x.id)}`);
                        setStatus(failed ? { ok: false, text: failed.message } : { ok: true, text: `Deleted “${x.name}”.` });
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {c && (
        <AppDialog
          open={editing !== null}
          onClose={() => setEditing(null)}
          wide
          title={editing === "new" ? "New feature" : "Edit feature"}
        >
          {editing !== null && (
            <FeatureForm
              key={editing === "new" ? "new" : editing.id}
              feature={editing === "new" ? null : editing}
              catalog={c}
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
