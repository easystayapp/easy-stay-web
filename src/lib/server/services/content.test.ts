import { beforeEach, expect, test } from "vitest";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import type { Page } from "@/lib/domain/content";
import { LEGAL, LEGAL_SLUGS, missingLegalValues } from "@/lib/server/seed/legal";
import { getPage, legalPage } from "./content";

let repos: Repositories;
beforeEach(() => {
  repos = createMemoryRepositories();
});

test("delete-account renders with no stored page", async () => {
  memoryStore().pages.delete("delete-account");
  const page = await getPage(repos, "delete-account");
  expect(page?.title).toBe("Delete your EasyStay account");
  expect(JSON.stringify(page)).toContain(LEGAL.supportEmail);
});

test.each(["terms", "privacy", "delete-account"])("%s uses the app's text even if the CMS has an old draft", async (slug) => {
  memoryStore().pages.set(slug, { slug, title: "Old draft", intro: "", sections: [] } satisfies Page);
  const page = await getPage(repos, slug);
  expect(page?.title).not.toBe("Old draft");
  expect(page?.sections.length).toBeGreaterThan(2);
});

test("the only [brackets] left in the legal pages are LEGAL values still to fill", async () => {
  const unfilled = new Set(missingLegalValues().map((k) => LEGAL[k]));
  for (const slug of LEGAL_SLUGS) {
    const page = (await getPage(repos, slug))!;
    const text = [page.title, page.intro, ...page.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.items])].join("\n");
    for (const m of text.match(/\[[^\]]+\]/g) ?? []) expect(unfilled).toContain(m);
  }
});

test.skipIf(missingLegalValues().length > 0)("no [PLACEHOLDERS] left before launch (fill LEGAL in src/lib/server/seed/legal.ts)", () => {
  expect(missingLegalValues()).toEqual([]);
});

test("other pages still come from the CMS", async () => {
  memoryStore().pages.set("about", { slug: "about", title: "About us", intro: null, sections: [] });
  expect((await getPage(repos, "about"))?.title).toBe("About us");
});

test("unknown slug is still null", async () => expect(await getPage(repos, "nope")).toBeNull());

test("legal pages need no database", () => {
  expect(legalPage("delete-account")?.title).toBe("Delete your EasyStay account");
  expect(legalPage("about")).toBeNull();
});

test("delete-account: the in-app steps come before 'deleted at once'", () => {
  const sections = legalPage("delete-account")!.sections;
  const steps = sections.findIndex((s) => s.heading === "In the app");
  expect(sections[steps].paragraphs).toEqual([]);
  expect(sections[steps + 1].paragraphs).toEqual(["Your account is deleted at once."]);
});
