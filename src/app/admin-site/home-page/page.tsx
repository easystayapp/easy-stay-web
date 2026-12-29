"use client";

import { CircleHelp, Footprints, HandHeart, IndianRupee, LayoutGrid, Plus, Sparkles, Trash2, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/client/admin-api";
import { GENDER_LABEL, PROPERTY_TYPE_LABEL } from "@/lib/domain/catalog";
import { CATEGORY_ICONS, HIGHLIGHT_ICONS, type BudgetPreset, type Category, type Faq, type Highlight, type HomeContent, type Step, type WelcomeRole } from "@/lib/domain/content";
import { GENDERS, PROPERTY_TYPES } from "@/lib/domain/types";
import type { AdminSiteContent } from "@/types/api";

const area = `${field} h-20 resize-y py-2`;
const ICON_NAME: Record<string, string> = { pg: "PG", room: "Room", flat: "Flat", female: "Women", coliving: "Co-living", food: "Food", shield: "Shield", phone: "Phone", star: "Star", calendar: "Calendar" };

type Keyed<T> = { key: number; value: T };
let nextKey = 1;
const keyed = <T,>(items: readonly T[]): Keyed<T>[] => items.map((value) => ({ key: nextKey++, value }));

/**
 * One list of the home page: add, change, reorder and remove its rows, then save the whole list.
 * `fields` draws one row; `blank` is what "Add" starts from.
 */
function ListEditor<T>({
  items,
  blank,
  noun,
  max,
  save,
  fields,
}: {
  items: readonly T[];
  blank: T;
  noun: string;
  max: number;
  save: (items: T[]) => Promise<void>;
  fields: (value: T, set: (patch: Partial<T>) => void, index: number) => React.ReactNode;
}) {
  const [rows, setRows] = useState(() => keyed(items));
  const act = useAction();
  const patch = (key: number, p: Partial<T>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, value: { ...r.value, ...p } } : r)));
  const move = (i: number, by: number) =>
    setRows((all) => {
      const next = [...all];
      const [r] = next.splice(i, 1);
      next.splice(i + by, 0, r);
      return next;
    });
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(() => save(rows.map((r) => r.value)), "Saved. The website shows the change within a minute.");
      }}
    >
      {rows.length === 0 && <p className="mb-3 text-sm text-muted-2">Nothing here yet, so the website leaves this part out.</p>}
      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.key} className="rounded-xl admin-well p-3">
            <div className="grid gap-3 sm:grid-cols-2">{fields(r.value, (p) => patch(r.key, p), i)}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="xs" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>Move up</Button>
              <Button size="xs" variant="ghost" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>Move down</Button>
              <Button size="xs" variant="ghost" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                <Trash2 aria-hidden /> Remove
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="neutral" disabled={rows.length >= max} onClick={() => setRows((all) => [...all, { key: nextKey++, value: blank }])}>
          <Plus aria-hidden /> Add {noun}
        </Button>
        <Button type="submit" size="sm" loading={act.busy}>Save</Button>
        {rows.length >= max && <span className="text-xs text-muted-2">At most {max}.</span>}
      </div>
      <Note error={act.error} done={act.done} />
    </form>
  );
}

const Select = ({ label, value, options, onChange }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void }) => (
  <Field label={label}>
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>{text}</option>
      ))}
    </select>
  </Field>
);

/** Tick boxes for a set of codes; none ticked means "any". */
function Ticks<T extends string>({ legend, all, labels, value, onChange }: { legend: string; all: readonly T[]; labels: Record<T, string>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-ink">
        {legend} <span className="font-normal text-muted-2">(none ticked: any)</span>
      </legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {all.map((code) => (
          <label key={code} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" className="size-4 accent-brand" checked={value.includes(code)} onChange={(e) => onChange(all.filter((c) => (c === code ? e.target.checked : value.includes(c))))} />
            {labels[code]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const rent = (v: number | null) => (v == null ? "" : String(v));
const toRent = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const FOOD = [["any", "With or without food"], ["yes", "Food served"], ["no", "No food"]] as const;

const SECTIONS: { key: keyof HomeContent | "welcome"; title: string; icon: LucideIcon; about: string }[] = [
  { key: "faqs", title: "Questions and answers", icon: CircleHelp, about: "The questions at the foot of the home page. Search engines read them too." },
  { key: "steps", title: "How it works", icon: Footprints, about: "The numbered steps that explain EasyStay to a first-time visitor." },
  { key: "highlights", title: "Promises under the search box", icon: Sparkles, about: "The short strip of reasons to trust EasyStay." },
  { key: "categories", title: "Shortcuts", icon: LayoutGrid, about: "Tiles that open search with filters already chosen." },
  { key: "budgets", title: "Budget choices", icon: IndianRupee, about: "The rent ranges offered in the search box. Leave one side empty for “up to” or “above”." },
  { key: "welcome", title: "Welcome cards", icon: HandHeart, about: "What a new person reads when choosing between looking for a place and listing one." },
];

/** The home page's sections and the welcome cards, each saved on its own. */
export default function HomePage() {
  const { data: loaded, error, loading, reload } = useAdminGet<AdminSiteContent>("/content");
  // The editors start from the first fresh answer and then keep their own rows: a save in one
  // section must not reset what is being typed in another. Content kept from an earlier visit
  // may be older than the last save, so it is never used to start them.
  const [data, setData] = useState<AdminSiteContent | null>(null);
  if (!data && loaded && !loading && !error) setData(loaded);
  // Each save also refreshes what the console keeps, so the Site pages screen sees it too.
  const saved = async (request: Promise<AdminSiteContent>) => {
    await request;
    void reload();
  };
  const saveHome = <K extends keyof HomeContent>(section: K) => (items: HomeContent[K]) =>
    saved(adminFetch<AdminSiteContent>("/content/home", { method: "PUT", body: { section, items } }));
  const editor = (key: (typeof SECTIONS)[number]["key"], d: AdminSiteContent) => {
    switch (key) {
      case "faqs":
        return (
          <ListEditor<Faq> items={d.home.faqs} blank={{ question: "", answer: "" }} noun="a question" max={30} save={saveHome("faqs")}
            fields={(v, set, i) => (
              <>
                <Field label={`Question ${i + 1}`} className="sm:col-span-2">
                  <input className={field} maxLength={200} value={v.question} onChange={(e) => set({ question: e.target.value })} />
                </Field>
                <Field label="Answer" className="sm:col-span-2">
                  <textarea className={area} maxLength={1500} value={v.answer} onChange={(e) => set({ answer: e.target.value })} />
                </Field>
              </>
            )}
          />
        );
      case "steps":
        return (
          <ListEditor<Step> items={d.home.steps} blank={{ title: "", body: "" }} noun="a step" max={6} save={saveHome("steps")}
            fields={(v, set, i) => (
              <>
                <Field label={`Step ${i + 1}`}>
                  <input className={field} maxLength={60} value={v.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="What happens">
                  <input className={field} maxLength={300} value={v.body} onChange={(e) => set({ body: e.target.value })} />
                </Field>
              </>
            )}
          />
        );
      case "highlights":
        return (
          <ListEditor<Highlight> items={d.home.highlights} blank={{ icon: "shield", title: "", body: "" }} noun="a promise" max={6} save={saveHome("highlights")}
            fields={(v, set) => (
              <>
                <Field label="Title">
                  <input className={field} maxLength={60} value={v.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Select label="Icon" value={v.icon} options={HIGHLIGHT_ICONS.map((x) => [x, ICON_NAME[x]] as const)} onChange={(icon) => set({ icon: icon as Highlight["icon"] })} />
                <Field label="One line under it" optional className="sm:col-span-2">
                  <input className={field} maxLength={200} value={v.body} onChange={(e) => set({ body: e.target.value })} />
                </Field>
              </>
            )}
          />
        );
      case "categories":
        return (
          <ListEditor<Category> items={d.home.categories} blank={{ title: "", hint: "", icon: "pg", types: [], genders: [], food: null }} noun="a shortcut" max={8} save={saveHome("categories")}
            fields={(v, set) => (
              <>
                <Field label="Title">
                  <input className={field} maxLength={40} value={v.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="Line under it" optional>
                  <input className={field} maxLength={80} value={v.hint} onChange={(e) => set({ hint: e.target.value })} />
                </Field>
                <Select label="Icon" value={v.icon} options={CATEGORY_ICONS.map((x) => [x, ICON_NAME[x]] as const)} onChange={(icon) => set({ icon: icon as Category["icon"] })} />
                <Select label="Food" value={v.food == null ? "any" : v.food ? "yes" : "no"} options={FOOD} onChange={(f) => set({ food: f === "any" ? null : f === "yes" })} />
                <Ticks legend="Kinds of place" all={PROPERTY_TYPES} labels={PROPERTY_TYPE_LABEL} value={v.types} onChange={(types) => set({ types })} />
                <Ticks legend="For" all={GENDERS} labels={GENDER_LABEL} value={v.genders} onChange={(genders) => set({ genders })} />
              </>
            )}
          />
        );
      case "budgets":
        return (
          <ListEditor<BudgetPreset> items={d.home.budgets} blank={{ label: "", minRent: null, maxRent: null }} noun="a budget" max={8} save={saveHome("budgets")}
            fields={(v, set) => (
              <>
                <Field label="Label" hint="As shown, for example “Under ₹8,000”." className="sm:col-span-2">
                  <input className={field} maxLength={30} value={v.label} onChange={(e) => set({ label: e.target.value })} />
                </Field>
                <Field label="Lowest rent (₹)" optional>
                  <input className={field} inputMode="numeric" value={rent(v.minRent)} onChange={(e) => set({ minRent: toRent(e.target.value) })} />
                </Field>
                <Field label="Highest rent (₹)" optional>
                  <input className={field} inputMode="numeric" value={rent(v.maxRent)} onChange={(e) => set({ maxRent: toRent(e.target.value) })} />
                </Field>
              </>
            )}
          />
        );
      case "welcome":
        return (
          <ListEditor<WelcomeRole> items={d.welcome.roles} blank={{ audience: d.welcome.roles.some((r) => r.audience === "seeker") ? "owner" : "seeker", title: "", body: "" }} noun="a card" max={2}
            save={(roles) => saved(adminFetch<AdminSiteContent>("/content/welcome", { method: "PUT", body: { roles } }))}
            fields={(v, set) => (
              <>
                <Select label="Who it is for" value={v.audience} options={[["seeker", "Someone looking for a place"], ["owner", "An owner"]]} onChange={(a) => set({ audience: a as WelcomeRole["audience"] })} />
                <Field label="Title">
                  <input className={field} maxLength={60} value={v.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="Text" className="sm:col-span-2">
                  <input className={field} maxLength={300} value={v.body} onChange={(e) => set({ body: e.target.value })} />
                </Field>
              </>
            )}
          />
        );
    }
  };
  return (
    <>
      <PageHeader title="Home page" description="What easystay.in says on its front page, section by section. Each section saves on its own and the website follows within a minute." />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the home page: {error}</ErrorCallout>}
      {!data ? (
        !error && <ListSkeleton rows={3} />
      ) : (
        SECTIONS.map((s) => (
          <Panel key={s.key} icon={s.icon} title={s.title}>
            <p className="mb-3 max-w-[70ch] text-sm text-muted-2">{s.about}</p>
            {editor(s.key, data)}
          </Panel>
        ))
      )}
    </>
  );
}
