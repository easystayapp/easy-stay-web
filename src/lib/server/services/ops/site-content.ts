/**
 * The text the team may change without a release: the Help and About pages, the opening
 * WhatsApp message a seeker sends an owner, the home page's sections (budget chips, shortcuts,
 * steps, promises, questions) and the sign-in welcome cards. Terms, privacy and delete-account are fixed in code
 * (`seed/legal.ts`) because the apps link to them, so they are not offered here.
 */
import { DomainError } from "@/lib/domain/errors";
import {
  CATEGORY_ICONS,
  HIGHLIGHT_ICONS,
  type Audience,
  type BudgetPreset,
  type Category,
  type Faq,
  type Highlight,
  type HomeContent,
  type Page,
  type PageSection,
  type Step,
  type WelcomeRole,
} from "@/lib/domain/content";
import { GENDERS, PROPERTY_TYPES, type PropertyType } from "@/lib/domain/types";
import type { AdminSiteContent } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { LEGAL, LEGAL_KEYS, LEGAL_LABELS } from "../../seed/legal";
import { isSuperAdmin, requireSuperAdmin } from "./admin-team";
import { audit, requireAdmin } from "./guard";
import { text } from "./team-shared";

export const EDITABLE_PAGES = ["help", "about"] as const;
const isEditable = (slug: string): slug is (typeof EDITABLE_PAGES)[number] => (EDITABLE_PAGES as readonly string[]).includes(slug);
const blank = (slug: string): Page => ({ slug, title: "", intro: null, sections: [] });
const isBlank = (v: string) => /^\[.*\]$/.test(v);
const emptyHome = (): HomeContent => ({ budgets: [], categories: [], steps: [], highlights: [], faqs: [] });
const emptyGreetings = () => Object.fromEntries(PROPERTY_TYPES.map((t) => [t, ""])) as Record<PropertyType, string>;

export async function getSiteContent(repos: Repositories, auth: AuthUser): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  const [pages, app, home, welcome, legal, canEditLegal] = await Promise.all([
    Promise.all(EDITABLE_PAGES.map(async (s) => (await repos.content.getPage(s)) ?? blank(s))),
    repos.content.getDoc("app"),
    repos.content.getDoc("home"),
    repos.content.getDoc("welcome"),
    repos.content.getDoc("legal"),
    isSuperAdmin(repos, auth),
  ]);
  return {
    pages,
    greetings: { ...emptyGreetings(), ...app?.greetings },
    home: { ...emptyHome(), ...home },
    welcome: { roles: welcome?.roles ?? [] },
    legal: {
      canEdit: canEditLegal,
      items: LEGAL_KEYS.map((key) => {
        const fixed = !isBlank(LEGAL[key]);
        return { key, label: LEGAL_LABELS[key], example: LEGAL[key], value: fixed ? LEGAL[key] : (legal?.values[key] ?? ""), fixed };
      }),
    },
  };
}

const strings = (v: unknown, max: number, each: number) =>
  (Array.isArray(v) ? v : []).map((x) => text(x, each)).filter(Boolean).slice(0, max);

/** Body: { title, intro, sections: [{ heading, anchor, paragraphs, items }] }. */
export async function saveSitePage(repos: Repositories, auth: AuthUser, slug: string, body: Record<string, unknown>): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  if (!isEditable(slug)) throw new DomainError("not_found", "This page can’t be edited here.");
  const title = text(body.title, 80);
  if (title.length < 2) throw new DomainError("invalid_input", "Enter the page’s title.", { title: "required" });
  const sections = (Array.isArray(body.sections) ? body.sections : [])
    .slice(0, 40)
    .map((raw): PageSection => {
      const s = (raw ?? {}) as Record<string, unknown>;
      const anchor = text(s.anchor, 40).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
      return { anchor: anchor || null, heading: text(s.heading, 120) || null, paragraphs: strings(s.paragraphs, 30, 2000), items: strings(s.items, 40, 500) };
    })
    .filter((s) => s.heading || s.paragraphs.length || s.items.length);
  if (sections.length === 0) throw new DomainError("invalid_input", "Add at least one section with some text.", { sections: "required" });
  const before = await repos.content.getPage(slug);
  await repos.content.putPage({ slug, title, intro: text(body.intro, 400) || null, sections });
  await audit(repos, { actorId: auth.uid, action: "page.edit", targetType: "page", targetId: slug, before: before ? { title: before.title, sections: before.sections.length } : null, after: { title, sections: sections.length } });
  return getSiteContent(repos, auth);
}

/** Body: { greetings: { pg, room, flat, hotel } }. `{noun}` in a message becomes "PG", "room"… */
export async function saveGreetings(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  const given = (body.greetings ?? {}) as Record<string, unknown>;
  const greetings = Object.fromEntries(PROPERTY_TYPES.map((t) => [t, text(given[t], 400)])) as Record<PropertyType, string>;
  const missing = PROPERTY_TYPES.find((t) => !greetings[t]);
  if (missing) throw new DomainError("invalid_input", "Write a message for each kind of property.", { [missing]: "required" });
  const app = await repos.content.getDoc("app");
  const defaultCityId = app?.defaultCityId ?? (await repos.content.listCities()).find((c) => c.active)?.id ?? "";
  await repos.content.putDoc("app", { defaultCityId, greetings });
  await audit(repos, { actorId: auth.uid, action: "greetings.edit", targetType: "content", targetId: "app", before: app?.greetings ?? null, after: greetings });
  return getSiteContent(repos, auth);
}

/* ------------------------------------------------------------- home page */

const rowsOf = (v: unknown, max: number) => (Array.isArray(v) ? v : []).slice(0, max).map((x) => (x ?? {}) as Record<string, unknown>);
const pick = <T extends string>(v: unknown, from: readonly T[]): T | null => (from as readonly unknown[]).includes(v) ? (v as T) : null;
const many = <T extends string>(v: unknown, from: readonly T[]): T[] => from.filter((x) => Array.isArray(v) && v.includes(x));
const rupees = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 10_000_000) : null);
const bad = (message: string) => new DomainError("invalid_input", message, { items: "invalid" });

/** One reader per home-page section: each returns the cleaned list or refuses with what to fix. */
const HOME: { [K in keyof HomeContent]: (v: unknown) => HomeContent[K] } = {
  budgets: (v) =>
    rowsOf(v, 8).map((r): BudgetPreset => {
      const b = { label: text(r.label, 30), minRent: rupees(r.minRent), maxRent: rupees(r.maxRent) };
      if (!b.label) throw bad("Give each budget a label.");
      if (b.minRent === null && b.maxRent === null) throw bad(`“${b.label}” needs a lowest or a highest rent.`);
      if (b.minRent !== null && b.maxRent !== null && b.minRent > b.maxRent) throw bad(`“${b.label}”: the lowest rent is above the highest.`);
      return b;
    }),
  categories: (v) =>
    rowsOf(v, 8).map((r): Category => {
      const title = text(r.title, 40);
      if (!title) throw bad("Give each shortcut a title.");
      return { title, hint: text(r.hint, 80), icon: pick(r.icon, CATEGORY_ICONS) ?? "pg", types: many(r.types, PROPERTY_TYPES), genders: many(r.genders, GENDERS), food: typeof r.food === "boolean" ? r.food : null };
    }),
  steps: (v) =>
    rowsOf(v, 6).map((r): Step => {
      const step = { title: text(r.title, 60), body: text(r.body, 300) };
      if (!step.title || !step.body) throw bad("Each step needs a title and a line of text.");
      return step;
    }),
  highlights: (v) =>
    rowsOf(v, 6).map((r): Highlight => {
      const h = { icon: pick(r.icon, HIGHLIGHT_ICONS) ?? "shield", title: text(r.title, 60), body: text(r.body, 200) };
      if (!h.title) throw bad("Give each promise a title.");
      return h;
    }),
  faqs: (v) =>
    rowsOf(v, 30).map((r): Faq => {
      const f = { question: text(r.question, 200), answer: text(r.answer, 1500) };
      if (!f.question || !f.answer) throw bad("Each question needs its answer.");
      return f;
    }),
};
export const HOME_SECTIONS = Object.keys(HOME) as (keyof HomeContent)[];

/** Body: { section: budgets|categories|steps|highlights|faqs, items: [...] }. Replaces that one section. */
export async function saveHomeSection(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  const section = pick(body.section, HOME_SECTIONS);
  if (!section) throw new DomainError("invalid_input", "Unknown home page section.", { section: "invalid" });
  const items = HOME[section](body.items);
  const before = { ...emptyHome(), ...(await repos.content.getDoc("home")) };
  await repos.content.putDoc("home", { ...before, [section]: items });
  await audit(repos, { actorId: auth.uid, action: "home.edit", targetType: "content", targetId: `home.${section}`, before: before[section].length, after: items.length });
  return getSiteContent(repos, auth);
}

const AUDIENCES: readonly Audience[] = ["seeker", "owner"];

/** Body: { roles: [{ audience: seeker|owner, title, body }] }. One card per audience. */
export async function saveWelcome(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  const roles = rowsOf(body.roles, 4).map((r): WelcomeRole => {
    const audience = pick(r.audience, AUDIENCES);
    const role = { audience: audience ?? "seeker", title: text(r.title, 60), body: text(r.body, 300) };
    if (!audience || !role.title || !role.body) throw bad("Each welcome card needs who it is for, a title and a line of text.");
    return role;
  });
  if (new Set(roles.map((r) => r.audience)).size !== roles.length) throw bad("Keep one welcome card for seekers and one for owners.");
  const before = await repos.content.getDoc("welcome");
  await repos.content.putDoc("welcome", { roles });
  await audit(repos, { actorId: auth.uid, action: "welcome.edit", targetType: "content", targetId: "welcome", before: before?.roles.length ?? 0, after: roles.length });
  return getSiteContent(repos, auth);
}

/* ----------------------------------------------------------- legal pages */

/**
 * Body: { values: { supportEmail, legalName, … } }. Fills the blanks of the terms, privacy and
 * delete-account pages; their wording stays in code, the same as the app's. An empty value puts
 * the blank back. Super admin only: these are the business's legal statements.
 */
export async function saveLegalDetails(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<AdminSiteContent> {
  await requireSuperAdmin(repos, auth);
  const given = (body.values ?? {}) as Record<string, unknown>;
  const values: Record<string, string> = {};
  for (const key of LEGAL_KEYS) {
    if (!isBlank(LEGAL[key])) continue; // written into the code: not changed from here
    const v = text(given[key], key === "refundPolicy" ? 600 : 200);
    if (/[\[\]]/.test(v)) throw new DomainError("invalid_input", `${LEGAL_LABELS[key]}: remove the square brackets and write the real value.`, { [key]: "invalid" });
    if (key === "supportEmail" && v && !/^\S+@\S+\.\S+$/.test(v)) throw new DomainError("invalid_input", "Enter a real support email address.", { [key]: "invalid" });
    if ((key === "deletionReplyDays" || key === "privacyReplyDays") && v && !/^\d{1,3}$/.test(v)) throw new DomainError("invalid_input", `${LEGAL_LABELS[key]}: enter a number of days.`, { [key]: "invalid" });
    if (v) values[key] = v;
  }
  const before = (await repos.content.getDoc("legal"))?.values ?? {};
  await repos.content.putDoc("legal", { values });
  const changed = LEGAL_KEYS.filter((k) => (before[k] ?? "") !== (values[k] ?? ""));
  await audit(repos, { actorId: auth.uid, action: "legal.edit", targetType: "content", targetId: "legal", before: Object.fromEntries(changed.map((k) => [k, before[k] ?? null])), after: Object.fromEntries(changed.map((k) => [k, values[k] ?? null])) });
  return getSiteContent(repos, auth);
}
