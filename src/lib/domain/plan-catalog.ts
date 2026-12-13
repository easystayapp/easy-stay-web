/**
 * The plan catalog: the features plans can list, and the plans owners can buy. Kept in Firestore
 * (`config/plans`, server only) and edited from the admin console's Plans and Plan features pages,
 * so plans, prices and what they list change without a release. Pure: used by the server, the admin
 * console and the owner dashboard.
 *
 * What a plan unlocks is its access level, not its features: the security rules, the Worker and the
 * app enforce only Free, Premium (`PREMIUM`) and Premium with caretakers (`MULTI`), and
 * `users.plan.tier` holds that level. Features are what the plan card lists.
 */
import { PLAN_TIERS, type PlanTier } from "./plans";

export type PlanAccess = "FREE" | PlanTier;
export const PLAN_ACCESS: readonly PlanAccess[] = ["FREE", ...PLAN_TIERS];
export const ACCESS_LABEL: Record<PlanAccess, string> = { FREE: "Free tools", PREMIUM: "Premium tools", MULTI: "Premium tools and caretakers" };
const accessRank = (a: PlanAccess) => PLAN_ACCESS.indexOf(a);

export interface PlanFeature {
  id: string;
  name: string;
  /** A short line for the team about what the feature is; owners don't see it. */
  note: string | null;
}

export interface CatalogPlan {
  id: string;
  name: string;
  access: PlanAccess;
  /** Price per month in whole rupees; 0 for the Free plan. */
  price: number;
  /** The real price the offer is cut from, shown struck through; null for no offer. */
  was: number | null;
  /** The features the plan includes, by id. */
  featureIds: string[];
  /** Shown to owners to ask for. A plan that isn't offered can still be activated by the team. */
  offered: boolean;
}

export interface PlanCatalog {
  /** In the order plan cards list them. */
  features: PlanFeature[];
  /** Cheapest first (see `byPrice`). */
  plans: CatalogPlan[];
}

/** The Free plan's id: there is always exactly one, at ₹0. */
export const FREE_PLAN_ID = "free";

const f = (id: string, name: string): PlanFeature => ({ id, name, note: null });
const FREE_FEATURES = [
  f("listings", "Listings on EasyStay"),
  f("tenants", "Tenants and move-outs"),
  f("rent", "Rent dashboard, UPI Pay rent and reminders"),
  f("complaints", "Complaints and the notice board"),
  f("food", "Food menu, waitlist and tenant history"),
];
const PREMIUM_FEATURES = [
  f("reports", "Expenses, profit and export reports"),
  f("analytics", "Analytics and listing insights"),
  f("electricity", "Electricity bill split"),
  f("staff", "Staff and inventory"),
  f("agreements", "Rent agreement and tenant documents"),
  f("featured", "Featured listing"),
];
const PRO_FEATURES = [f("caretakers", "Caretakers: invite people to manage a property for you"), f("caretaker-log", "See what each caretaker changed")];
const ids = (xs: PlanFeature[]) => xs.map((x) => x.id);

/** What the catalog is until someone saves it: today's three plans. */
export const DEFAULT_PLAN_CATALOG: PlanCatalog = {
  features: [...FREE_FEATURES, ...PREMIUM_FEATURES, ...PRO_FEATURES],
  plans: [
    { id: FREE_PLAN_ID, name: "Free", access: "FREE", price: 0, was: null, featureIds: ids(FREE_FEATURES), offered: true },
    { id: "premium", name: "Premium", access: "PREMIUM", price: 499, was: 1999, featureIds: ids([...FREE_FEATURES, ...PREMIUM_FEATURES]), offered: true },
    { id: "pro", name: "Pro", access: "MULTI", price: 999, was: 3999, featureIds: ids([...FREE_FEATURES, ...PREMIUM_FEATURES, ...PRO_FEATURES]), offered: true },
  ],
};

export const PRICE_MAX = 100_000;
export const WAS_MAX = 1_000_000;
export const PLANS_MAX = 8;
export const FEATURES_MAX = 40;
export const PLAN_NAME_CHARS = 30;
export const FEATURE_NAME_CHARS = 80;
export const FEATURE_NOTE_CHARS = 160;

/* ----------------------------------------------------------------- reading */

/** Plans cheapest first; equal prices by access level, then name. Every list of plans is in this order. */
export const byPrice = <T extends Pick<CatalogPlan, "price" | "access" | "name">>(plans: readonly T[]): T[] =>
  [...plans].sort((a, b) => a.price - b.price || accessRank(a.access) - accessRank(b.access) || a.name.localeCompare(b.name));

export const planById = (c: PlanCatalog, id: string | null | undefined): CatalogPlan | null => (id ? (c.plans.find((p) => p.id === id) ?? null) : null);

/** The plans every access level had before the catalog: what an owner activated without a plan id bought. */
const ORIGINAL_PLAN: Partial<Record<PlanAccess, string>> = { FREE: FREE_PLAN_ID, PREMIUM: "premium", MULTI: "pro" };

/** The cheapest plan with this access level, offered ones first: "plans from ₹…". */
export function cheapestFor(c: PlanCatalog, access: string): CatalogPlan | null {
  const same = byPrice(c.plans.filter((p) => p.access === access));
  return same.find((p) => p.offered) ?? same[0] ?? null;
}

/**
 * The plan an owner holds: the one they bought (`users.plan.planId`) while it still exists and gives
 * the same access; for an activation from before the catalog, the original plan of that level
 * (Premium, Pro); else the cheapest plan with their access.
 */
export function planFor(c: PlanCatalog, access: string, planId?: string | null): CatalogPlan | null {
  for (const id of [planId, ORIGINAL_PLAN[access as PlanAccess]]) {
    const p = planById(c, id);
    if (p && p.access === access) return p;
  }
  return cheapestFor(c, access);
}

/** "75% off": the cut from `was` to `price`, rounded. Null without an offer. */
export const discountPercent = (p: Pick<CatalogPlan, "price" | "was">): number | null =>
  p.was !== null && p.was > p.price ? Math.round(((p.was - p.price) * 100) / p.was) : null;

/** A plan's features as names, in the catalog's order. */
export function featureNames(c: PlanCatalog, plan: CatalogPlan): string[] {
  const on = new Set(plan.featureIds);
  return c.features.filter((x) => on.has(x.id)).map((x) => x.name);
}

/**
 * What a plan card lists: "Everything in <the next plan down>" and what this plan adds, when a
 * cheaper offered plan's features are all included; otherwise every feature.
 */
export function cardLines(c: PlanCatalog, plan: CatalogPlan): string[] {
  const mine = new Set(plan.featureIds);
  const below = byPrice(c.plans.filter((p) => p.id !== plan.id && p.offered && p.price < plan.price && p.featureIds.length > 0 && p.featureIds.every((id) => mine.has(id)))).pop();
  if (!below) return featureNames(c, plan);
  const theirs = new Set(below.featureIds);
  return [`Everything in ${below.name}`, ...c.features.filter((x) => mine.has(x.id) && !theirs.has(x.id)).map((x) => x.name)];
}

/** Which plans include each feature, by feature id. */
export function featureUse(c: PlanCatalog): Record<string, CatalogPlan[]> {
  return Object.fromEntries(c.features.map((x) => [x.id, byPrice(c.plans.filter((p) => p.featureIds.includes(x.id)))]));
}

/* -------------------------------------------------------------- validation */

export type Errors = Record<string, string>;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A feature as sent by the console: name and note. Errors keyed `name`, `note`. */
export function featureInput(v: unknown, others: PlanFeature[]): { ok: true; value: Omit<PlanFeature, "id"> } | { ok: false; errors: Errors } {
  const b = isObj(v) ? v : {};
  const errors: Errors = {};
  const name = clean(b.name);
  const note = clean(b.note) || null;
  if (!name) errors.name = "Give the feature a name.";
  else if (name.length > FEATURE_NAME_CHARS) errors.name = `Keep the name under ${FEATURE_NAME_CHARS} characters.`;
  else if (others.some((x) => x.name.toLowerCase() === name.toLowerCase())) errors.name = "There is already a feature with this name.";
  if (note && note.length > FEATURE_NOTE_CHARS) errors.note = `Keep the note under ${FEATURE_NOTE_CHARS} characters.`;
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { name, note } };
}

/**
 * A plan as sent by the console. `current` is the plan being edited (null for a new one). The Free
 * plan keeps its access level and ₹0. Errors keyed `name`, `access`, `price`, `was`, `featureIds`.
 */
export function planInput(v: unknown, c: PlanCatalog, current: CatalogPlan | null): { ok: true; value: Omit<CatalogPlan, "id"> } | { ok: false; errors: Errors } {
  const b = isObj(v) ? v : {};
  const errors: Errors = {};
  const isFree = current?.id === FREE_PLAN_ID;
  const name = clean(b.name);
  if (!name) errors.name = "Give the plan a name.";
  else if (name.length > PLAN_NAME_CHARS) errors.name = `Keep the name under ${PLAN_NAME_CHARS} characters.`;
  else if (c.plans.some((p) => p.id !== current?.id && p.name.toLowerCase() === name.toLowerCase())) errors.name = "There is already a plan with this name.";

  const access = (isFree ? "FREE" : b.access) as PlanAccess;
  if (!isFree && !PLAN_TIERS.includes(access as PlanTier)) errors.access = "Choose what the plan unlocks.";

  let price = 0;
  let was: number | null = null;
  if (!isFree) {
    price = Number(b.price);
    if (b.price === "" || b.price === null || !Number.isInteger(price) || price < 1 || price > PRICE_MAX) errors.price = `Enter a monthly price in whole rupees, from ₹1 to ₹${PRICE_MAX.toLocaleString("en-IN")}.`;
    if (b.was !== null && b.was !== undefined && b.was !== "") {
      was = Number(b.was);
      if (!Number.isInteger(was) || was > WAS_MAX) errors.was = "Enter the original price in whole rupees, or leave it empty.";
      else if (!errors.price && was <= price) errors.was = "The original price must be more than the monthly price. Leave it empty for no offer.";
    }
  }

  const known = new Set(c.features.map((x) => x.id));
  const featureIds = Array.isArray(b.featureIds) ? [...new Set(b.featureIds.filter((x): x is string => typeof x === "string" && known.has(x)))] : [];
  if (featureIds.length === 0) errors.featureIds = "Tick at least one feature for the plan card to list.";

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { name, access, price, was, featureIds: c.features.map((x) => x.id).filter((id) => featureIds.includes(id)), offered: b.offered !== false } };
}

/** Rules across the whole catalog, checked after every change. Null when it holds. */
export function catalogProblem(c: PlanCatalog): string | null {
  const free = c.plans.filter((p) => p.access === "FREE");
  if (free.length !== 1 || free[0].id !== FREE_PLAN_ID || free[0].price !== 0) return "There must be exactly one Free plan, at ₹0.";
  if (c.plans.length > PLANS_MAX) return `There can be at most ${PLANS_MAX} plans.`;
  if (c.features.length > FEATURES_MAX) return `There can be at most ${FEATURES_MAX} features.`;
  for (const tier of PLAN_TIERS) {
    if (!c.plans.some((p) => p.access === tier)) return `Keep at least one plan with ${ACCESS_LABEL[tier].toLowerCase()}: owners who have that access renew on it.`;
  }
  return null;
}

/* ----------------------------------------------------------------- storage */

function featureFromDoc(v: unknown): PlanFeature | null {
  if (!isObj(v) || typeof v.id !== "string" || !ID.test(v.id)) return null;
  const name = clean(v.name).slice(0, FEATURE_NAME_CHARS);
  return name ? { id: v.id, name, note: clean(v.note).slice(0, FEATURE_NOTE_CHARS) || null } : null;
}

function planFromDoc(v: unknown, featureIds: Set<string>): CatalogPlan | null {
  if (!isObj(v) || typeof v.id !== "string" || !ID.test(v.id)) return null;
  const access = v.access as PlanAccess;
  const name = clean(v.name).slice(0, PLAN_NAME_CHARS);
  const price = Number(v.price);
  if (!name || !PLAN_ACCESS.includes(access) || !Number.isInteger(price) || price < 0) return null;
  const was = typeof v.was === "number" && Number.isInteger(v.was) && v.was > price ? v.was : null;
  const ids = Array.isArray(v.featureIds) ? v.featureIds.filter((x): x is string => typeof x === "string" && featureIds.has(x)) : [];
  return { id: v.id, name, access, price: access === "FREE" ? 0 : price, was: access === "FREE" ? null : was, featureIds: ids, offered: v.offered !== false };
}

/**
 * The catalog as stored in `config/plans`, read leniently: a broken feature or plan is left out, and
 * a catalog that no longer holds together (no Free plan, a level without a plan) falls back to the
 * defaults, so a bad write never takes plans off the site.
 */
export function planCatalogFromDoc(d: Record<string, unknown> | null): PlanCatalog {
  if (!d || !Array.isArray(d.features) || !Array.isArray(d.plans)) return structuredClone(DEFAULT_PLAN_CATALOG);
  const features = d.features.map(featureFromDoc).filter((x): x is PlanFeature => !!x);
  const known = new Set(features.map((x) => x.id));
  const plans = byPrice(d.plans.map((p) => planFromDoc(p, known)).filter((x): x is CatalogPlan => !!x));
  const c = { features, plans };
  return catalogProblem(c) ? structuredClone(DEFAULT_PLAN_CATALOG) : c;
}

export const planCatalogToDoc = (c: PlanCatalog): Record<string, unknown> => ({ features: c.features, plans: byPrice(c.plans) });

/** A new id from a name: "Starter plan" → "starter-plan", with a suffix when it is taken. */
export function newId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "item";
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}
