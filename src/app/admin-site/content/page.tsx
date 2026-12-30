"use client";

import { NotebookPen, Plus, Scale, Trash2 } from "lucide-react";
import { useState } from "react";
import { ErrorCallout, Field, ListSkeleton, Note, Notice, PageHeader, Panel, Segmented, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { adminFetch } from "@/lib/client/admin-api";
import { PROPERTY_TYPE_LABEL } from "@/lib/domain/catalog";
import { PROPERTY_TYPES, type PropertyType } from "@/lib/domain/types";
import { absoluteUrl } from "@/lib/seo";
import type { AdminSiteContent } from "@/types/api";

type PageDoc = AdminSiteContent["pages"][number];
/** A section as the form holds it: paragraphs and list items as text, one per block or line. */
interface Draft {
  key: number;
  heading: string;
  anchor: string;
  paragraphs: string;
  items: string;
}
let nextKey = 1;
const draftOf = (s: PageDoc["sections"][number]): Draft => ({ key: nextKey++, heading: s.heading ?? "", anchor: s.anchor ?? "", paragraphs: s.paragraphs.join("\n\n"), items: s.items.join("\n") });
const NAME: Record<string, string> = { help: "Help", about: "About" };
const area = `${field} resize-y py-2`;

function PageForm({ page, onSaved }: { page: PageDoc; onSaved: (d: AdminSiteContent) => void }) {
  const [title, setTitle] = useState(page.title);
  const [intro, setIntro] = useState(page.intro ?? "");
  const [sections, setSections] = useState<Draft[]>(() => page.sections.map(draftOf));
  const act = useAction();
  const set = (key: number, patch: Partial<Draft>) => setSections((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) =>
    setSections((all) => {
      const next = [...all];
      const [s] = next.splice(i, 1);
      next.splice(i + by, 0, s);
      return next;
    });
  const save = () =>
    act.run(async () => {
      const body = {
        title,
        intro,
        sections: sections.map((s) => ({ heading: s.heading, anchor: s.anchor, paragraphs: s.paragraphs.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean), items: s.items.split("\n").map((x) => x.trim()).filter(Boolean) })),
      };
      onSaved(await adminFetch<AdminSiteContent>(`/content/pages/${page.slug}`, { method: "PUT", body }));
    }, "Saved. The page shows the change within a minute.");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">
          <input className={field} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Introduction" optional hint="One or two lines under the title; also the page’s description in search results.">
          <input className={field} maxLength={400} value={intro} onChange={(e) => setIntro(e.target.value)} />
        </Field>
      </div>
      <ol className="mt-4 space-y-3">
        {sections.map((s, i) => (
          <li key={s.key} className="rounded-xl admin-well p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
              <Field label={`Section ${i + 1} heading`} optional>
                <input className={field} maxLength={120} value={s.heading} onChange={(e) => set(s.key, { heading: e.target.value })} />
              </Field>
              <Field label="Link name" optional hint={`For /${page.slug}#${s.anchor || "name"}`}>
                <input className={field} maxLength={40} value={s.anchor} onChange={(e) => set(s.key, { anchor: e.target.value })} />
              </Field>
              <Field label="Text" optional hint="Leave an empty line between paragraphs. **Two stars** make words bold." className="sm:col-span-2">
                <textarea className={`${area} h-32`} value={s.paragraphs} onChange={(e) => set(s.key, { paragraphs: e.target.value })} />
              </Field>
              <Field label="Bullet points" optional hint="One per line, shown after the text." className="sm:col-span-2">
                <textarea className={`${area} h-24`} value={s.items} onChange={(e) => set(s.key, { items: e.target.value })} />
              </Field>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="xs" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>Move up</Button>
              <Button size="xs" variant="ghost" disabled={i === sections.length - 1} onClick={() => move(i, 1)}>Move down</Button>
              <Button size="xs" variant="ghost" onClick={() => setSections((all) => all.filter((x) => x.key !== s.key))}><Trash2 aria-hidden /> Remove section</Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="neutral" onClick={() => setSections((all) => [...all, { key: nextKey++, heading: "", anchor: "", paragraphs: "", items: "" }])}><Plus aria-hidden /> Add section</Button>
        <Button type="submit" size="sm" loading={act.busy}>Save page</Button>
        <a href={absoluteUrl(`/${page.slug}`)} target="_blank" rel="noreferrer noopener" className="text-sm font-bold">View the page<span className="sr-only"> (new tab)</span></a>
      </div>
      <Note error={act.error} done={act.done} />
    </form>
  );
}

function Greetings({ greetings, onSaved }: { greetings: Record<PropertyType, string>; onSaved: (d: AdminSiteContent) => void }) {
  const [v, setV] = useState(greetings);
  const act = useAction();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => onSaved(await adminFetch<AdminSiteContent>("/content/greetings", { method: "PUT", body: { greetings: v } })), "Saved.");
      }}
    >
      <p className="mb-3 max-w-[70ch] text-sm text-muted-2">
        The message already typed when a seeker taps WhatsApp on a listing. Write {"{noun}"} where the kind of place should appear (“PG”, “room”, “flat”). An owner’s own greeting, if they set one, is used instead.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {PROPERTY_TYPES.map((t) => (
          <Field key={t} label={PROPERTY_TYPE_LABEL[t]}>
            <textarea className={`${area} h-24`} maxLength={400} value={v[t]} onChange={(e) => setV({ ...v, [t]: e.target.value })} />
          </Field>
        ))}
      </div>
      <Button className="mt-3" type="submit" size="sm" loading={act.busy}>Save messages</Button>
      <Note error={act.error} done={act.done} />
    </form>
  );
}

type Legal = AdminSiteContent["legal"];

/** The blanks of the terms, privacy and delete-account pages. Their wording stays in the app's code. */
function LegalDetails({ legal, missing, onSaved }: { legal: Legal; missing: string[]; onSaved: (d: AdminSiteContent) => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(legal.items.map((i) => [i.key, i.value])));
  const act = useAction();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => onSaved(await adminFetch<AdminSiteContent>("/content/legal", { method: "PUT", body: { values: v } })), "Saved. The legal pages show the change within a minute.");
      }}
    >
      <p className="mb-3 max-w-[72ch] text-sm text-muted-2">
        The Terms, Privacy Policy and Delete-account pages use the same wording as the app, so their text is not edited here. These details are the blanks in that wording. Until one is filled, the page shows its placeholder in square brackets. Have the pages checked by a lawyer before launch.
      </p>
      {missing.length > 0 ? (
        <Notice>
          {missing.length} of {legal.items.length} still empty, so the public pages show placeholders: {missing.join(", ")}.
        </Notice>
      ) : (
        <p className="mb-3 text-sm font-semibold text-ok">Every detail is filled in.</p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {legal.items.map((i) => (
          <Field key={i.key} label={i.label} hint={i.fixed ? "Set in the code; change it there." : undefined} className={i.key === "refundPolicy" || i.key === "address" ? "sm:col-span-2" : ""}>
            {i.key === "refundPolicy" ? (
              <textarea className={`${area} h-24`} maxLength={600} disabled={i.fixed || !legal.canEdit} placeholder={i.example} value={v[i.key] ?? ""} onChange={(e) => setV({ ...v, [i.key]: e.target.value })} />
            ) : (
              <input className={field} maxLength={200} disabled={i.fixed || !legal.canEdit} placeholder={i.example} value={v[i.key] ?? ""} onChange={(e) => setV({ ...v, [i.key]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {legal.canEdit ? <Button type="submit" size="sm" loading={act.busy}>Save details</Button> : <span className="text-sm text-muted-2">Only a super admin can change these.</span>}
        {(["terms", "privacy", "delete-account"] as const).map((slug) => (
          <a key={slug} href={absoluteUrl(`/${slug}`)} target="_blank" rel="noreferrer noopener" className="text-sm font-bold">
            View /{slug}<span className="sr-only"> (new tab)</span>
          </a>
        ))}
      </div>
      <Note error={act.error} done={act.done} />
    </form>
  );
}

/** The Help and About pages, the legal pages' details and the WhatsApp opening messages. */
export default function SiteContent() {
  // `fresh`: nothing kept from an earlier visit, which may be older than a save made on another screen.
  const { data: loaded, error, loading, reload } = useAdminGet<AdminSiteContent>("/content", { fresh: true });
  // The forms start from the first fresh answer and then keep what is typed in them: saving one
  // must not reset another that is half edited. `latest` only feeds what is shown beside them.
  const [first, setFirst] = useState<AdminSiteContent | null>(null);
  if (!first && loaded && !loading && !error) setFirst(loaded);
  const [latest, setLatest] = useState<AdminSiteContent | null>(null);
  const saved = (d: AdminSiteContent) => {
    setLatest(d);
    void reload(); // so the Home page screen, which reads the same content, sees it too
  };
  const [slug, setSlug] = useState("help");
  return (
    <>
      <PageHeader title="Site pages & messages" description="The Help and About pages on easystay.in, the details the legal pages need, and the WhatsApp message seekers start with." />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the content: {error}</ErrorCallout>}
      {!first ? (
        !error && <ListSkeleton rows={2} />
      ) : (
        <>
          <Panel icon={NotebookPen} title="Pages" right={<Segmented label="Page" options={first.pages.map((p) => [p.slug, NAME[p.slug] ?? p.slug] as const)} value={slug} onChange={setSlug} />}>
            {/* Both stay mounted, so switching between them keeps what was typed in each. */}
            {first.pages.map((p) => (
              <div key={p.slug} hidden={p.slug !== slug}>
                <PageForm page={p} onSaved={saved} />
              </div>
            ))}
          </Panel>
          <Panel icon={Scale} title="Terms, privacy and delete-account details">
            <LegalDetails legal={first.legal} missing={(latest ?? first).legal.items.filter((i) => !i.fixed && !i.value).map((i) => i.label)} onSaved={saved} />
          </Panel>
          <Panel icon={WhatsAppIcon} title="WhatsApp opening message">
            <Greetings greetings={first.greetings} onSaved={saved} />
          </Panel>
        </>
      )}
    </>
  );
}
