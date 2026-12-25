"use client";

import { MessageCircle, NotebookPen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Segmented, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/client/admin-api";
import { PROPERTY_TYPE_LABEL } from "@/lib/domain/catalog";
import { PROPERTY_TYPES, type PropertyType } from "@/lib/domain/types";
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
        <a href={`https://easystay.in/${page.slug}`} target="_blank" rel="noreferrer noopener" className="text-sm font-bold">View the page<span className="sr-only"> (new tab)</span></a>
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

/** The Help and About pages and the WhatsApp opening messages. */
export default function SiteContent() {
  const { data: loaded, error, loading } = useAdminGet<AdminSiteContent>("/content");
  const [changed, setChanged] = useState<AdminSiteContent | null>(null);
  const data = changed ?? loaded;
  const [slug, setSlug] = useState("help");
  const page = data?.pages.find((p) => p.slug === slug);
  return (
    <>
      <PageHeader title="Site pages & messages" description="The Help and About pages on easystay.in, and the WhatsApp message seekers start with. Terms and privacy are fixed in the app and are not edited here." />
      {error && <ErrorCallout>Couldn’t load the content: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && (
          <>
            <Panel icon={NotebookPen} title="Pages" right={<Segmented label="Page" options={data.pages.map((p) => [p.slug, NAME[p.slug] ?? p.slug] as const)} value={slug} onChange={setSlug} />}>
              {page && <PageForm key={`${page.slug}:${changed ? "saved" : "loaded"}`} page={page} onSaved={setChanged} />}
            </Panel>
            <Panel icon={MessageCircle} title="WhatsApp opening message">
              <Greetings key={JSON.stringify(data.greetings)} greetings={data.greetings} onSaved={setChanged} />
            </Panel>
          </>
        )
      )}
    </>
  );
}
