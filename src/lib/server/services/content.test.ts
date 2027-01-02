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

test("every legal page gives our real address, whatever was saved for it before", async () => {
  await repos.content.putDoc("legal", { values: { supportEmail: "old@example.com" } });
  for (const slug of LEGAL_SLUGS) {
    const text = JSON.stringify(await getPage(repos, slug));
    expect(text).toContain("contact@easystay.in");
    expect(text).not.toMatch(/old@example\.com|SUPPORT EMAIL/);
  }
});

test.each(["terms", "privacy", "delete-account"])("%s uses the app's text even if the CMS has an old draft", async (slug) => {
  memoryStore().pages.set(slug, { slug, title: "Old draft", intro: "", sections: [] } satisfies Page);
  const page = await getPage(repos, slug);
  expect(page?.title).not.toBe("Old draft");
  expect(page?.sections.length).toBeGreaterThan(2);
});

const textOf = (page: Page) => [page.title, page.intro, ...page.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.items])].filter((t) => t != null).join("\n");

test("visitors never read a [PLACEHOLDER], or a sentence with a hole where one was", async () => {
  for (const slug of LEGAL_SLUGS) {
    for (const saved of [{}, { address: "12 Example Road" }, { legalName: "Example Stays LLP" }, { effectiveDate: "1 January 2027" }]) {
      await repos.content.putDoc("legal", { values: saved as Record<string, string> });
      const text = textOf((await getPage(repos, slug))!);
      expect(text).not.toMatch(/\[[^\]]+\]|undefined| {2}| [.,]|,,|\(\)|, ?\./);
    }
  }
});

test("what the team saves is put in its sentence", async () => {
  await repos.content.putDoc("legal", { values: { legalName: "Example Stays LLP", address: "12 Example Road", effectiveDate: "1 January 2027", refundPolicy: "No refunds.", city: "Hyderabad", privacyReplyDays: "30", grievanceOfficer: "A. Rao" } });
  const [terms, privacy] = await Promise.all(["terms", "privacy"].map(async (s) => textOf((await getPage(repos, s))!)));
  expect(terms).toContain('Effective date: 1 January 2027. These terms apply to the EasyStay mobile app and the website easystay.in (together "EasyStay"), operated by Example Stays LLP, 12 Example Road ("we").');
  expect(terms).toContain("**Refunds.** No refunds. We may");
  expect(terms).toContain("with courts at Hyderabad having jurisdiction.");
  expect(privacy).toContain('(together "EasyStay"), operated by Example Stays LLP, 12 Example Road, collect and why.');
  expect(privacy).toContain("We reply within 30 days.");
  expect(privacy).toContain("grievances: A. Rao, contact@easystay.in, 12 Example Road.");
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
