/**
 * The plan catalog (features and plans), stored in `config/plans` and edited from the admin console's
 * Plans and Plan features pages. Owners read it through GET /api/plans; the app can read the same route.
 *
 * Every change reads the stored catalog, applies one edit and writes it back in one transaction, then
 * checks the whole catalog still holds (a Free plan, a plan for each paid access level) before saving.
 * Features are kept grouped by category, and each plan lists its features in the catalog's order.
 */
import { DomainError } from "@/lib/domain/errors";
import {
  ACCESS_LABEL, DEFAULT_PLAN_CATALOG, FREE_PLAN_ID, byCategory, byPrice, categoryName, catalogProblem, featureInput, newId, planById, planCatalogFromDoc, planCatalogToDoc, planInput, type CatalogPlan, type Errors, type PlanCatalog,
} from "@/lib/domain/plan-catalog";
import type { AdminPlanCatalog } from "@/types/api";
import type { AuthUser } from "../auth";
import { cachedRead, expireTags, TAGS } from "../cache";
import type { Repositories } from "../repositories/types";
import { audit, requireAdmin } from "./ops/guard";
import { ms, str, usersRaw, type Raw } from "./ops/team-shared";

const COLLECTION = "config";
const DOC_ID = "plans";
const store = (repos: Repositories) => repos.docs<Raw>(COLLECTION);

/**
 * The catalog for everyone, through the shared cache. A write to `config/*` expires the `catalog`
 * tag (here right after a change, and by the cacheSync Cloud Function for any other writer).
 */
export function getPlanCatalog(repos: Repositories): Promise<PlanCatalog> {
  return cachedRead({ key: ["plans", "v2"], tags: [TAGS.catalog], revalidate: 3600 }, async () => planCatalogFromDoc(await store(repos).get(DOC_ID)));
}

/** The catalog straight from the database (no cache): for the server's own decisions, e.g. activation. */
export async function freshPlanCatalog(repos: Repositories): Promise<PlanCatalog> {
  return planCatalogFromDoc(await store(repos).get(DOC_ID));
}

async function savedBy(repos: Repositories, uid: string | null): Promise<AdminPlanCatalog["updatedBy"]> {
  if (!uid) return null;
  const u = await usersRaw(repos).get(uid);
  return { uid, name: str(u?.name) ?? str(u?.email) };
}

/** The catalog straight from the database, with who changed it last. */
export async function adminPlanCatalog(repos: Repositories, auth: AuthUser): Promise<AdminPlanCatalog> {
  await requireAdmin(repos, auth);
  const doc = await store(repos).get(DOC_ID);
  return { catalog: planCatalogFromDoc(doc), updatedAt: ms(doc?.updatedAt), updatedBy: await savedBy(repos, str(doc?.updatedBy)) };
}

/* ------------------------------------------------------------------ changes */

interface Edit {
  next: PlanCatalog;
  action: string;
  targetType: "plan" | "plan_feature";
  targetId: string;
  before: unknown;
  after: unknown;
  note: string | null;
}

const refuse = (errors: Errors): never => {
  const [first] = Object.values(errors);
  throw new DomainError("invalid_input", first, errors);
};

/** Features grouped by category, and every plan's feature ids in that order. */
function tidy(c: PlanCatalog): PlanCatalog {
  const features = byCategory(c.features);
  const order = new Map(features.map((x, i) => [x.id, i]));
  return { features, plans: byPrice(c.plans).map((p) => ({ ...p, featureIds: [...p.featureIds].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)) })) };
}

/** One edit to the stored catalog, in a transaction; then the cache, the audit log and the new catalog. */
async function change(repos: Repositories, auth: AuthUser, apply: (c: PlanCatalog) => Edit, now = Date.now()): Promise<AdminPlanCatalog> {
  await requireAdmin(repos, auth);
  const { edit, at } = await store(repos).update<{ edit: Edit; at: number }>(DOC_ID, (cur) => {
    const applied = apply(planCatalogFromDoc(cur));
    const edit = { ...applied, next: tidy(applied.next) };
    const problem = catalogProblem(edit.next);
    if (problem) throw new DomainError("invalid_input", problem);
    const at = Math.max(now, (ms(cur?.updatedAt) ?? 0) + 1);
    return { next: { ...planCatalogToDoc(edit.next), updatedAt: at, updatedBy: auth.uid }, result: { edit, at } };
  });
  expireTags([TAGS.catalog]);
  await audit(repos, { actorId: auth.uid, action: edit.action, targetType: edit.targetType, targetId: edit.targetId, before: edit.before, after: edit.after, note: edit.note });
  return { catalog: edit.next, updatedAt: at, updatedBy: await savedBy(repos, auth.uid) };
}

const findPlan = (c: PlanCatalog, id: string) => planById(c, id) ?? (() => { throw new DomainError("not_found", "That plan was deleted. Reload the page."); })();
const findFeature = (c: PlanCatalog, id: string) => c.features.find((x) => x.id === id) ?? (() => { throw new DomainError("not_found", "That feature was deleted. Reload the page."); })();

/** "₹499 → ₹599; no longer offered": what changed on a plan, for the audit log. */
function planNote(b: CatalogPlan, a: CatalogPlan): string {
  const notes: string[] = [];
  if (b.name !== a.name) notes.push(`renamed “${b.name}” → “${a.name}”`);
  if (b.access !== a.access) notes.push(`unlocks ${ACCESS_LABEL[a.access].toLowerCase()} (was ${ACCESS_LABEL[b.access].toLowerCase()})`);
  if (b.price !== a.price) notes.push(`₹${b.price} → ₹${a.price}`);
  if (b.was !== a.was) notes.push(`original price ${b.was === null ? "none" : `₹${b.was}`} → ${a.was === null ? "none" : `₹${a.was}`}`);
  if (b.offered !== a.offered) notes.push(a.offered ? "offered again" : "no longer offered");
  if (b.featureIds.join() !== a.featureIds.join()) notes.push("features changed");
  return notes.join("; ") || "No changes";
}

/* -------------------------------------------------------------------- plans */

export function createPlan(repos: Repositories, auth: AuthUser, body: unknown, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const r = planInput(body, c, null);
    if (!r.ok) return refuse(r.errors);
    const plan: CatalogPlan = { id: newId(r.value.name, c.plans.map((p) => p.id)), ...r.value };
    return { next: { ...c, plans: [...c.plans, plan] }, action: "plan.create", targetType: "plan", targetId: plan.id, before: null, after: plan, note: `${plan.name}, ₹${plan.price} a month` };
  }, opts.now);
}

/** Owners on the plan keep their access and what they paid: a new price is for the next payment. */
export function updatePlan(repos: Repositories, auth: AuthUser, id: string, body: unknown, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const before = findPlan(c, id);
    const r = planInput(body, c, before);
    if (!r.ok) return refuse(r.errors);
    const after = { ...r.value, id };
    return { next: { ...c, plans: c.plans.map((p) => (p.id === id ? after : p)) }, action: "plan.update", targetType: "plan", targetId: id, before, after, note: planNote(before, after) };
  }, opts.now);
}

/** Owners already on a deleted plan keep their access until it ends; they renew on another plan with the same access. */
export function deletePlan(repos: Repositories, auth: AuthUser, id: string, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const before = findPlan(c, id);
    if (id === FREE_PLAN_ID) throw new DomainError("invalid_input", "The Free plan can’t be deleted: every owner has it.");
    return { next: { ...c, plans: c.plans.filter((p) => p.id !== id) }, action: "plan.delete", targetType: "plan", targetId: id, before, after: null, note: before.name };
  }, opts.now);
}

/* ----------------------------------------------------------------- features */

/** A new feature goes at the end of its category; `planIds` are the plans that include it from the start. */
export function createFeature(repos: Repositories, auth: AuthUser, body: unknown, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const r = featureInput(body, c.features);
    if (!r.ok) return refuse(r.errors);
    const feature = { id: newId(r.value.name, c.features.map((x) => x.id)), ...r.value };
    const planIds = new Set(Array.isArray((body as { planIds?: unknown })?.planIds) ? ((body as { planIds: unknown[] }).planIds.filter((x) => typeof x === "string") as string[]) : []);
    const plans = c.plans.map((p) => (planIds.has(p.id) ? { ...p, featureIds: [...p.featureIds, feature.id] } : p));
    const added = c.plans.filter((p) => planIds.has(p.id)).map((p) => p.name);
    return { next: { features: [...c.features, feature], plans }, action: "plan_feature.create", targetType: "plan_feature", targetId: feature.id, before: null, after: feature, note: added.length ? `${feature.name}; on ${added.join(", ")}` : feature.name };
  }, opts.now);
}

/** Name, category and note; with `planIds`, also exactly which plans include it. */
export function updateFeature(repos: Repositories, auth: AuthUser, id: string, body: unknown, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const before = findFeature(c, id);
    const r = featureInput(body, c.features.filter((x) => x.id !== id));
    if (!r.ok) return refuse(r.errors);
    const after = { id, ...r.value };
    const sent = (body as { planIds?: unknown })?.planIds;
    let plans = c.plans;
    if (Array.isArray(sent)) {
      const on = new Set(sent.filter((x): x is string => typeof x === "string"));
      plans = c.plans.map((p) => {
        const has = p.featureIds.includes(id);
        if (on.has(p.id) === has) return p;
        const featureIds = on.has(p.id) ? c.features.map((x) => x.id).filter((x) => x === id || p.featureIds.includes(x)) : p.featureIds.filter((x) => x !== id);
        if (featureIds.length === 0) throw new DomainError("invalid_input", `${p.name} would list no features. Tick another feature for it first.`);
        return { ...p, featureIds };
      });
    }
    const moved = c.plans.flatMap((p, i) => {
      const had = p.featureIds.includes(id);
      const has = plans[i].featureIds.includes(id);
      return had === has ? [] : [`${has ? "added to" : "taken off"} ${p.name}`];
    });
    const renamed = before.name !== after.name ? [`renamed “${before.name}” → “${after.name}”`] : [];
    const regrouped = before.category !== after.category ? [`moved to ${categoryName(after.category)}`] : [];
    const noted = before.note !== after.note ? ["note changed"] : [];
    return { next: { features: c.features.map((x) => (x.id === id ? after : x)), plans }, action: "plan_feature.update", targetType: "plan_feature", targetId: id, before, after, note: [...renamed, ...regrouped, ...noted, ...moved].join("; ") || "No changes" };
  }, opts.now);
}

/** Takes the feature off every plan too. Refused if a plan would list nothing. */
export function deleteFeature(repos: Repositories, auth: AuthUser, id: string, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const before = findFeature(c, id);
    const plans = c.plans.map((p) => ({ ...p, featureIds: p.featureIds.filter((x) => x !== id) }));
    const empty = plans.find((p) => p.featureIds.length === 0);
    if (empty) throw new DomainError("invalid_input", `${empty.name} would list no features. Tick another feature for it first.`);
    const on = c.plans.filter((p) => p.featureIds.includes(id)).map((p) => p.name);
    return { next: { features: c.features.filter((x) => x.id !== id), plans }, action: "plan_feature.delete", targetType: "plan_feature", targetId: id, before, after: null, note: on.length ? `${before.name}; taken off ${on.join(", ")}` : before.name };
  }, opts.now);
}

/** Body: { ids: every feature id, in the new order }. Plan cards list features in this order, within their categories. */
export function reorderFeatures(repos: Repositories, auth: AuthUser, body: { ids?: unknown }, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const same = ids.length === c.features.length && new Set(ids).size === ids.length && c.features.every((x) => ids.includes(x.id));
    if (!same) throw new DomainError("conflict", "The features changed while you were moving them. Reload the page and try again.");
    const features = ids.map((id) => c.features.find((x) => x.id === id)!);
    const order = new Map(ids.map((id, i) => [id as string, i]));
    const plans = c.plans.map((p) => ({ ...p, featureIds: [...p.featureIds].sort((a, b) => order.get(a)! - order.get(b)!) }));
    return { next: { features, plans }, action: "plan_feature.reorder", targetType: "plan_feature", targetId: "order", before: c.features.map((x) => x.id), after: ids, note: null };
  }, opts.now);
}

/**
 * Replaces every feature with the suggested list (`DEFAULT_PLAN_CATALOG`), and gives each plan the
 * suggested features of its access level. Plans keep their names, prices and offers; features the
 * team added are dropped.
 */
export function resetFeatures(repos: Repositories, auth: AuthUser, opts: { now?: number } = {}) {
  return change(repos, auth, (c) => {
    const suggested = structuredClone(DEFAULT_PLAN_CATALOG);
    const plans = c.plans.map((p) => ({ ...p, featureIds: [...(suggested.plans.find((d) => d.access === p.access)?.featureIds ?? [])] }));
    const dropped = c.features.filter((x) => !suggested.features.some((d) => d.id === x.id)).map((x) => x.name);
    return {
      next: { features: suggested.features, plans }, action: "plan_feature.reset", targetType: "plan_feature", targetId: "all",
      before: c.features.map((x) => x.id), after: suggested.features.map((x) => x.id),
      note: dropped.length ? `Suggested list; dropped ${dropped.join(", ")}` : "Suggested list",
    };
  }, opts.now);
}
