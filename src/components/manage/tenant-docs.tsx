"use client";

/* eslint-disable @next/next/no-img-element -- a private document shown from a local blob address */
import { FileLock2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, Field, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { Building, Tenancy } from "@/lib/manage/models";
import { DOC_TYPES, type DocType, ID_KINDS, type IdKind, type TenantDoc, tenantDocInputValid } from "@/lib/manage/premium";
import { tenantDocUrl, uploadWorkerFile, useLive, useManage, useManageAction } from "./manage-context";
import { PlanLocked } from "./plan-gate";
import { dateIN } from "./ui";

const TYPE_LABEL: Record<DocType, string> = { ID_PROOF: "ID proof", AGREEMENT: "Rent agreement", PHOTO: "Photo", OTHER: "Other" };
const ID_LABEL: Record<IdKind, string> = { AADHAAR: "Aadhaar", PAN: "PAN", DRIVING_LICENCE: "Driving licence", PASSPORT: "Passport", VOTER_ID: "Voter ID", OTHER: "Other ID" };
const docTitle = (d: TenantDoc) => (d.type === "ID_PROOF" && d.idKind ? ID_LABEL[d.idKind] : TYPE_LABEL[d.type]);

/** A tenant's ID proof, agreement and photos, kept with their consent and opened only by the owner's side. */
export function TenantDocsCard({ t, building }: { t: Tenancy; building: Building }) {
  const { tools, scope, scopeKey, premiumLocked, owns } = useManage();
  // The owner's own plan only locks their own buildings; for a place they look after, its owner's plan decides.
  const locked = premiumLocked && owns(building);
  const { busy, run } = useManageAction();
  const all = useLive<TenantDoc[]>((onData, onError) => tools.observeTenantDocs(scope, onData, onError), `docs:${scopeKey}`);
  const docs = (all.data ?? []).filter((d) => d.tenancyId === t.id).sort((a, b) => b.createdAt - a.createdAt);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<TenantDoc | null>(null);

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="Documents" icon={FileLock2} right={<Button size="xs" variant="ghost" disabled={locked} onClick={() => setAdding(true)}><Plus aria-hidden /> Add</Button>} />
      {locked && (
        <div className="px-4 pt-4">
          <PlanLocked feature="Tenant documents" />
        </div>
      )}
      {all.error ? (
        <p className="p-4 text-sm font-semibold text-brand-dark">Couldn’t load the documents: {all.error}</p>
      ) : all.data === null ? (
        <p className="p-4 text-sm text-muted-2">Loading…</p>
      ) : docs.length === 0 ? (
        <p className="p-4 text-sm text-muted-2">Nothing kept yet. ID proofs and agreements are private: only {owns(building) ? "you and your caretakers" : "the owner and the caretakers"} can open them. For Aadhaar only the last 4 digits are kept, never a picture.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07] text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {docTitle(d)}
                  {d.idLast4 && <Pill>ends in {d.idLast4}</Pill>}
                </span>
                <span className="block text-xs text-muted-2">{[d.note, `added ${dateIN(d.createdAt)}`].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="flex items-center gap-2">
                {d.fileKey && <Button size="sm" variant="neutral" onClick={() => setViewing(d)}>Open</Button>}
                <ConfirmButton confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteTenantDoc(d), "Document deleted.")}>Delete</ConfirmButton>
              </span>
            </li>
          ))}
        </ul>
      )}
      {adding && <AddDocDialog t={t} building={building} onClose={() => setAdding(false)} />}
      {viewing && <ViewDocDialog d={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}

function ViewDocDialog({ d, onClose }: { d: TenantDoc; onClose: () => void }) {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  useEffect(() => {
    let made: string | null = null;
    let closed = false;
    tenantDocUrl(d.fileKey!).then(
      (url) => {
        if (closed) return URL.revokeObjectURL(url);
        made = url;
        setState({ url, error: null });
      },
      (e: Error) => !closed && setState({ url: null, error: e.message }),
    );
    return () => {
      closed = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [d.fileKey]);
  return (
    <AppDialog open onClose={onClose} title={docTitle(d)} description={d.note || `Added ${dateIN(d.createdAt)}`} wide>
      <div className="mt-5 flex min-h-40 items-center justify-center">
        {state.error ? <p role="alert" className="text-sm font-semibold text-brand-dark">{state.error}</p> : state.url ? <img src={state.url} alt={docTitle(d)} className="max-h-[70vh] w-full rounded-xl object-contain" /> : <p className="text-sm text-muted-2">Opening…</p>}
      </div>
    </AppDialog>
  );
}

function AddDocDialog({ t, building, onClose }: { t: Tenancy; building: Building; onClose: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const input = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<DocType>("ID_PROOF");
  const [idKind, setIdKind] = useState<IdKind>("AADHAAR");
  const [last4, setLast4] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const aadhaar = type === "ID_PROOF" && idKind === "AADHAAR";
  const form = { type, idKind: type === "ID_PROOF" ? idKind : null, idLast4: type === "ID_PROOF" ? last4 : "", hasFile: !aadhaar && file !== null, note, consent };
  const valid = tenantDocInputValid(form);

  const save = async () => {
    if (!valid) return;
    const ok = await run(async () => {
      const key = aadhaar || !file ? null : (await uploadWorkerFile("docs", file)).key;
      await tools.addTenantDoc(t, building, form, key);
    }, "Document saved.");
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title="Add a document" description={`${t.name}. Private: never on a public address.`} wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="What it is">
          <Select value={type} onChange={setType} options={DOC_TYPES.map((x) => [x, TYPE_LABEL[x]] as const)} />
        </Field>
        {type === "ID_PROOF" && (
          <Field label="Which ID">
            <Select value={idKind} onChange={setIdKind} options={ID_KINDS.map((x) => [x, ID_LABEL[x]] as const)} />
          </Field>
        )}
        {type === "ID_PROOF" && (
          <Field label="Last 4 digits" hint={aadhaar ? "For Aadhaar only these are kept, never a picture." : "Optional."}>
            <input className={`${field} tabular-nums`} inputMode="numeric" maxLength={4} autoComplete="off" value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} />
          </Field>
        )}
        {!aadhaar && (
          <Field label="Picture" hint="JPG, PNG or WebP, under 5 MB." className={type === "ID_PROOF" ? "" : "sm:col-span-2"}>
            <span className="flex items-center gap-2">
              <Button size="sm" variant="neutral" onClick={() => input.current?.click()}>{file ? "Change picture" : "Choose picture"}</Button>
              <span className="min-w-0 truncate text-xs text-muted-2">{file?.name ?? "None chosen"}</span>
            </span>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
        )}
        <Field label="Note" hint="Optional." className="sm:col-span-2">
          <input className={field} maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <label className="flex items-start gap-3 rounded-xl border border-ink/10 bg-white/60 p-3 text-sm sm:col-span-2">
          <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
          <span>
            <span className="block font-semibold">{t.name} agreed to me keeping this</span>
            <span className="block text-xs text-muted-2">Keep a tenant’s papers only with their consent, and delete them when they are no longer needed.</span>
          </span>
        </label>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!valid}>Save document</Button>
        </div>
      </form>
    </AppDialog>
  );
}
