/**
 * The text the team may change without a release: the Help and About pages, and the opening
 * WhatsApp message a seeker sends an owner. Terms, privacy and delete-account are fixed in code
 * (`seed/legal.ts`) because the apps link to them, so they are not offered here.
 */
import { DomainError } from "@/lib/domain/errors";
import type { Page, PageSection } from "@/lib/domain/content";
import { PROPERTY_TYPES, type PropertyType } from "@/lib/domain/types";
import type { AdminSiteContent } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { text } from "./team-shared";

export const EDITABLE_PAGES = ["help", "about"] as const;
const isEditable = (slug: string): slug is (typeof EDITABLE_PAGES)[number] => (EDITABLE_PAGES as readonly string[]).includes(slug);
const blank = (slug: string): Page => ({ slug, title: "", intro: null, sections: [] });
const emptyGreetings = () => Object.fromEntries(PROPERTY_TYPES.map((t) => [t, ""])) as Record<PropertyType, string>;

export async function getSiteContent(repos: Repositories, auth: AuthUser): Promise<AdminSiteContent> {
  await requireAdmin(repos, auth);
  const [pages, app] = await Promise.all([Promise.all(EDITABLE_PAGES.map(async (s) => (await repos.content.getPage(s)) ?? blank(s))), repos.content.getDoc("app")]);
  return { pages, greetings: { ...emptyGreetings(), ...app?.greetings } };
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
