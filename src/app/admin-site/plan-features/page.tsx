"use client";

import { ArrowDown, ArrowUp, Building2, RotateCcw, ChartColumn, IndianRupee, ListChecks, Pencil, Plus, Store, UserCog, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { CheckRow, FieldError, useCatalog, type Catalog } from "@/components/admin/plans/catalog";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/client/admin-api";
import {
  DEFAULT_PLAN_CATALOG, FEATURES_MAX, FEATURE_CATEGORIES, FEATURE_NAME_CHARS, FEATURE_NOTE_CHARS, featureInput, featureUse, groupFeatures, type Errors, type FeatureCategory, type PlanCatalog, type PlanFeature,
} from "@/lib/domain/plan-catalog";

const CATEGORY_ICON: Record<FeatureCategory, LucideIcon> = { listings: Store, property: Building2, tenants: Users, money: IndianRupee, reports: ChartColumn, team: UserCog, other: ListChecks };
const CATEGORY_OPTIONS = FEATURE_CATEGORIES.map((x) => [x.id, x.name] as const);

/* --------------------------------------------------------------------- form */

function FeatureForm({ feature, startIn, catalog, cat, onClose }: { feature: PlanFeature | null; startIn: FeatureCategory | null; catalog: PlanCatalog; cat: Catalog; onClose: (saved: string | null) => void }) {
  const [name, setName] = useState(feature?.name ?? "");
  const [category, setCategory] = useState<FeatureCategory | "">(feature?.category ?? startIn ?? "");
  const [note, setNote] = useState(feature?.note ?? "");
  const [planIds, setPlanIds] = useState<string[]>(() => (feature ? catalog.plans.filter((p) => p.featureIds.includes(feature.id)).map((p) => p.id) : []));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const checked = featureInput({ name, category, note }, catalog.features.filter((x) => x.id !== feature?.id));
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setBusy(true);
    const failed = await cat.send(feature ? "PATCH" : "POST", feature ? `/plan-features/${encodeURIComponent(feature.id)}` : "/plan-features", { name, category, note, planIds });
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
      <Field label="Category" hint="The heading it sits under. Cards list features category by category.">
        <Select value={category} onChange={setCategory} options={CATEGORY_OPTIONS} placeholder="Choose a category" aria-label="Category" aria-invalid={!!errors.category || undefined} />
        <FieldError>{errors.category}</FieldError>
      </Field>
      <Field label="Note for the team" optional hint="Owners don’t see it.">
        <input className={field} value={note} maxLength={FEATURE_NOTE_CHARS} placeholder="e.g. Premium: Manage › Expenses" onChange={(e) => setNote(e.target.value)} />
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

/* -------------------------------------------------------------------- reset */

const suggestedFor = (access: string) => DEFAULT_PLAN_CATALOG.plans.find((d) => d.access === access)?.featureIds ?? [];

/** True when the features and every plan's features already are the suggested ones. */
function isSuggested(c: PlanCatalog): boolean {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return same(c.features, DEFAULT_PLAN_CATALOG.features) && c.plans.every((p) => same(p.featureIds, suggestedFor(p.access)));
}

function ResetForm({ catalog, cat, onClose }: { catalog: PlanCatalog; cat: Catalog; onClose: (saved: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dropped = catalog.features.filter((x) => !DEFAULT_PLAN_CATALOG.features.some((d) => d.id === x.id));
  const reset = async () => {
    setBusy(true);
    const failed = await cat.send("POST", "/plan-features/reset");
    setBusy(false);
    if (!failed) return onClose("Features are now the suggested list.");
    setProblem(failed.message);
  };
  return (
    <div className="mt-4 space-y-4 text-sm">
      <p className="text-muted-2">
        The {DEFAULT_PLAN_CATALOG.features.length} suggested features replace the ones here, grouped by category. Each plan then lists the suggested features of its access level:
      </p>
      <ul className="admin-well space-y-1.5 rounded-xl p-3">
        {catalog.plans.map((p) => (
          <li key={p.id} className="flex justify-between gap-3">
            <span className="font-semibold text-ink">{p.name}</span>
            <span className="text-muted-2">{suggestedFor(p.access).length} features</span>
          </li>
        ))}
      </ul>
      <p className="text-muted-2">Plan names, prices and offers stay as they are. What owners can open doesn’t change: that follows the access level.</p>
      {dropped.length > 0 && (
        <p className="font-semibold text-brand-dark">
          {dropped.length === 1 ? "This feature isn’t on the suggested list and will be deleted" : `These ${dropped.length} features aren’t on the suggested list and will be deleted`}: {dropped.map((x) => `“${x.name}”`).join(", ")}.
        </p>
      )}
      {problem && <p role="alert" className="font-semibold text-brand-dark">{problem}</p>}
      <div className="flex justify-end gap-2 border-t border-ink/[0.07] pt-4">
        {/* The keyboard starts on Cancel: Enter, held or pressed twice, must not be what deletes features. */}
        <Button type="button" variant="ghost" size="sm" autoFocus onClick={() => onClose(null)}>Cancel</Button>
        <Button size="sm" variant="destructive" loading={busy} onClick={() => void reset()}>Use the suggested list</Button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- page */

export default function PlanFeatures() {
  const cat = useCatalog();
  const [editing, setEditing] = useState<PlanFeature | FeatureCategory | "new" | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [moving, setMoving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const data = cat.data;
  const c = data?.catalog;
  const use = c ? featureUse(c) : {};
  const full = !!c && c.features.length >= FEATURES_MAX;

  /** Swaps two features of the same category; the rest of the list stays put. */
  const move = async (a: PlanFeature, b: PlanFeature) => {
    if (!c) return;
    const ids = c.features.map((x) => x.id);
    const i = ids.indexOf(a.id);
    const j = ids.indexOf(b.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setMoving(true);
    const failed = await cat.send("POST", "/plan-features/order", { ids });
    setMoving(false);
    setStatus(failed ? { ok: false, text: failed.message } : null);
  };

  return (
    <>
      <PageHeader
        title="Plan features"
        description={c ? `The lines plan cards list, category by category and in this order. ${c.features.length} of ${FEATURES_MAX}.` : "The lines plan cards list, category by category and in this order."}
        actions={
          <span className="flex items-center gap-2">
            <Button
              size="sm"
              variant="neutral"
              disabled={!c || isSuggested(c)}
              title={c && isSuggested(c) ? "The features already are the suggested list" : "Replace the features with the suggested list"}
              onClick={() => { setStatus(null); setResetting(true); }}
            >
              <RotateCcw className="size-4" aria-hidden />Use suggested list
            </Button>
            <Button size="sm" disabled={!c || full} title={full ? `At most ${FEATURES_MAX} features` : undefined} onClick={() => { setStatus(null); setEditing("new"); }}><Plus className="size-4" aria-hidden />New feature</Button>
          </span>
        }
      />
      {cat.error && <ErrorCallout onRetry={cat.reload}>Couldn’t load the features: {cat.error}</ErrorCallout>}
      {status && <p role={status.ok ? "status" : "alert"} className={`mb-4 text-sm font-semibold ${status.ok ? "text-ok" : "text-brand-dark"}`}>{status.text}</p>}

      {cat.loading && !c ? (
        <ListSkeleton rows={2} />
      ) : !c ? null : c.features.length === 0 ? (
        <EmptyState title="No features">Add the first line plan cards will list.</EmptyState>
      ) : (
        <div className="space-y-5">
          {groupFeatures(c.features).map((g) => (
            <section key={g.category} className="admin-card overflow-hidden rounded-2xl">
              <CardHead
                icon={CATEGORY_ICON[g.category]}
                title={g.name}
                right={
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-muted-2 tabular-nums">{g.features.length}</span>
                    <Button size="icon-sm" variant="ghost" aria-label={`New feature in ${g.name}`} title={`New feature in ${g.name}`} disabled={full} onClick={() => { setStatus(null); setEditing(g.category); }}>
                      <Plus className="size-3.5" />
                    </Button>
                  </span>
                }
              />
              <ol className="divide-y divide-ink/[0.07]">
                {g.features.map((x, i) => {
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
                        <Button size="icon-sm" variant="ghost" aria-label={`Move “${x.name}” up`} disabled={moving || i === 0} onClick={() => void move(x, g.features[i - 1])}><ArrowUp className="size-3.5" /></Button>
                        <Button size="icon-sm" variant="ghost" aria-label={`Move “${x.name}” down`} disabled={moving || i === g.features.length - 1} onClick={() => void move(x, g.features[i + 1])}><ArrowDown className="size-3.5" /></Button>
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
          ))}
        </div>
      )}

      {c && (
        <AppDialog open={resetting} onClose={() => setResetting(false)} title="Use the suggested features?">
          {resetting && (
            <ResetForm
              catalog={c}
              cat={cat}
              onClose={(saved) => {
                setResetting(false);
                if (saved) setStatus({ ok: true, text: saved });
              }}
            />
          )}
        </AppDialog>
      )}
      {c && (
        <AppDialog
          open={editing !== null}
          onClose={() => setEditing(null)}
          wide
          keepOnOutsideClick
          title={typeof editing === "string" ? "New feature" : "Edit feature"}
        >
          {editing !== null && (
            <FeatureForm
              key={typeof editing === "string" ? `new-${editing}` : editing.id}
              feature={typeof editing === "string" ? null : editing}
              startIn={typeof editing === "string" && editing !== "new" ? editing : null}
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
