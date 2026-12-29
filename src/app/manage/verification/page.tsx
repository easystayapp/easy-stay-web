"use client";

import { BadgeCheck, Building, Camera, CheckCircle2, Clock, FileUp, Flame, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { CardHead, EmptyState, ErrorCallout, Field, Pill, Segmented, field } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { dateIN, toDateInput } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import { nocState, type VerificationKind } from "@/lib/domain/ops";
import type { MyVerification } from "@/types/api";
import { DatePicker } from "@/components/ui/date-picker";

const DAY_MS = 86_400_000;
const DOCUMENT = "image/jpeg,image/png,image/webp,application/pdf";
const ID_TYPES = [
  ["aadhaar", "Aadhaar"],
  ["pan", "PAN card"],
] as const;
type IdType = (typeof ID_TYPES)[number][0];

const NOCS: { kind: VerificationKind; label: string; icon: LucideIcon }[] = [
  { kind: "noc_fire", label: "Fire NOC", icon: Flame },
  { kind: "noc_structural", label: "Structural safety certificate", icon: Building },
  { kind: "noc_electrical", label: "Electrical safety certificate", icon: Zap },
];

type Standing = { tone: "green" | "amber" | "red" | "gray"; label: string; note?: string | null };
/** Where a submission stands; a certificate also says when it runs out. */
function standing(v: MyVerification | undefined, certificate: boolean, now: number): Standing {
  if (!v) return { tone: "gray", label: "Not submitted" };
  if (v.status === "pending") return { tone: "amber", label: "Under review" };
  if (v.status === "rejected") return { tone: "red", label: "Rejected", note: v.reviewNote };
  if (certificate && v.expiresAt) {
    const state = nocState(v.expiresAt, now);
    if (state === "expired") return { tone: "red", label: `Expired ${dateIN(v.expiresAt)}` };
    if (state === "expiring") return { tone: "amber", label: `Expires ${dateIN(v.expiresAt)}` };
    return { tone: "green", label: `Valid till ${dateIN(v.expiresAt)}` };
  }
  return { tone: "green", label: "Verified" };
}
const needsRenewal = (v: MyVerification, now: number) => v.kind.startsWith("noc_") && v.status === "approved" && !!v.expiresAt && nocState(v.expiresAt, now) !== "valid";

const loadVerification = () =>
  Promise.all([api.myVerifications(), api.myListings()]).then(([verifications, listings]) => ({ verifications, listings: listings.items.filter((l) => l.status !== "draft") }));

/** The owner's identity check (ID and selfie) and each listing's safety certificates with their expiry dates. */
export default function Verification() {
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Verification & safety" description="Seekers see your verification and certificate dates on every listing. Verified, certified places get a higher safety score.">
      {isOwner ? <Body /> : <OwnerOnly title="Verification is the owner’s">The owner of each place proves who they are and uploads its safety certificates.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body() {
  const { now } = useManage();
  const loaded = useLoaded(loadVerification);
  const data = loaded.data;
  if (!data) return <LoadNote loaded={loaded} what="your verification" />;
  const find = (kind: VerificationKind, subjectId?: string) => data.verifications.find((v) => v.kind === kind && (subjectId ? v.subjectId === subjectId : true));
  const reload = () => void loaded.reload();

  // Every certificate of every listing, by where it stands, for the summary and the order below.
  const rank = { attention: 0, missing: 1, review: 2, valid: 3 } as const;
  const where = (v: MyVerification | undefined): keyof typeof rank => {
    if (v?.status === "pending") return "review";
    const tone = standing(v, true, now).tone;
    return tone === "green" ? "valid" : tone === "gray" ? "missing" : "attention";
  };
  const rows = data.listings.map((l) => ({ l, states: NOCS.map((n) => where(find(n.kind, l.id))) }));
  const tally = (k: keyof typeof rank) => rows.reduce((a, r) => a + r.states.filter((x) => x === k).length, 0);
  const listings = [...rows].sort((a, b) => Math.min(...a.states.map((x) => rank[x])) - Math.min(...b.states.map((x) => rank[x])));

  return (
    <>
      {data.verifications.some((v) => needsRenewal(v, now)) && (
        <ErrorCallout>A safety certificate has expired or expires within 30 days. Upload the renewed one to keep your safety score.</ErrorCallout>
      )}
      <Identity v={find("kyc")} now={now} onDone={reload} />

      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <ShieldCheck className="size-5 text-brand" aria-hidden /> Safety certificates (NOCs)
        </h2>
        {rows.length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-2">
            <span className="mr-1 font-semibold text-ink tabular-nums">{tally("valid")} of {rows.length * NOCS.length} valid</span>
            {tally("attention") > 0 && <Pill tone="red">{tally("attention")} need a new upload</Pill>}
            {tally("review") > 0 && <Pill tone="amber">{tally("review")} under review</Pill>}
            {tally("missing") > 0 && <Pill>{tally("missing")} not submitted</Pill>}
          </p>
        )}
      </div>
      {data.listings.length === 0 ? (
        <EmptyState title="No listings yet">Publish a listing, then upload its fire, structural and electrical certificates here.</EmptyState>
      ) : (
        <div className="@container">
          {listings.map(({ l, states }) => (
            <section key={l.id} className="admin-card mb-4 rounded-2xl">
              <CardHead
                title={l.title}
                as="h3"
                right={
                  <span className="flex min-w-0 shrink items-center gap-2 text-xs text-muted-2">
                    <span className="hidden truncate sm:inline">{l.locality}</span>
                    <span className={`font-semibold whitespace-nowrap tabular-nums ${states.every((x) => x === "valid") ? "text-ok" : "text-ink"}`}>{states.filter((x) => x === "valid").length} of {NOCS.length} valid</span>
                  </span>
                }
              />
              <ul className="grid divide-y divide-ink/[0.07] @[60rem]:grid-cols-3 @[60rem]:divide-x @[60rem]:divide-y-0">
                {NOCS.map((n) => (
                  <Certificate key={n.kind} listingId={l.id} {...n} v={find(n.kind, l.id)} now={now} onDone={reload} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/** A file to upload: a button that opens the picker, and the chosen file's name. */
/** `photo`: a picture only. The phone then offers its camera and its gallery (no `capture` on the input, which would force the camera). */
function FileField({ label, hint, accept = DOCUMENT, photo, file, onFile }: { label: string; hint?: string; accept?: string; photo?: boolean; file: File | null; onFile: (f: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field label={label} hint={hint}>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className={`flex w-full items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 text-left transition-colors hover:border-coral/60 hover:bg-white focus-visible:ring-4 focus-visible:ring-coral/15 focus-visible:outline-none ${file ? "border-ok/40 bg-ok-bg/40" : "border-ink/20 bg-white/60"}`}
      >
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${file ? "bg-ok-bg text-ok" : "bg-blush text-brand"}`} aria-hidden>
          {file ? <CheckCircle2 className="size-4" /> : photo ? <Camera className="size-4" /> : <FileUp className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{file ? "Change file" : photo ? "Take or choose a photo" : "Choose a photo or PDF"}</span>
          <span className="block truncate text-xs text-muted-2">{file?.name ?? "None chosen"}</span>
        </span>
      </button>
      <input ref={input} type="file" accept={accept} hidden onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </Field>
  );
}

function Identity({ v, now, onDone }: { v: MyVerification | undefined; now: number; onDone: () => void }) {
  const { busy, run } = useManageAction();
  const s = standing(v, false, now);
  const [idType, setIdType] = useState<IdType>(v?.documentType === "pan" ? "pan" : "aadhaar");
  const [doc, setDoc] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);

  const submit = async () => {
    if (!doc || !selfie) return;
    const ok = await run(async () => {
      const files = await Promise.all([api.uploadDocument(doc), api.uploadDocument(selfie)]);
      await api.submitVerification({ kind: "kyc", files, documentType: idType });
    }, "Submitted for review.");
    if (ok) onDone();
  };

  return (
    <section className="admin-card mb-4 rounded-2xl">
      <CardHead title="Identity (KYC)" icon={BadgeCheck} right={<Pill tone={s.tone}>{s.label}</Pill>} />
      <div className="p-5">
        <p className="max-w-[65ch] text-sm text-muted-2">Verified owners get a badge on every listing and rank higher in search.</p>
        {s.note && <p role="alert" className="mt-3 text-sm font-semibold text-brand-dark">Reviewer note: {s.note}</p>}
        {!v || v.status === "rejected" ? (
          <form
            className="mt-4 grid gap-4 border-t border-ink/[0.07] pt-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="sm:col-span-2">
              <span className="mb-1 block text-xs font-bold text-ink">ID document</span>
              <Segmented label="ID document" options={ID_TYPES} value={idType} onChange={setIdType} />
            </div>
            <FileField
              label={idType === "aadhaar" ? "Aadhaar (masked)" : "PAN card"}
              hint={idType === "aadhaar" ? "Use a masked Aadhaar (only the last 4 digits visible). Download one from the UIDAI website." : "A clear photo of the front, all corners visible."}
              file={doc}
              onFile={setDoc}
            />
            <FileField label="Selfie" hint="Face the camera in good light. We match it to your ID." accept="image/*" photo file={selfie} onFile={setSelfie} />
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" size="sm" loading={busy} disabled={!doc || !selfie}>Submit for verification</Button>
              <span className="text-xs text-muted-2">Documents are stored privately and only seen by EasyStay reviewers.</span>
            </div>
          </form>
        ) : (
          v.status === "pending" && (
            <p className="mt-3 flex items-center gap-2 text-sm text-muted-2">
              <Clock className="size-4" aria-hidden /> We usually review within 2 working days.
            </p>
          )
        )}
      </div>
    </section>
  );
}

function Certificate({ listingId, kind, label, icon: Icon, v, now, onDone }: { listingId: string; kind: VerificationKind; label: string; icon: LucideIcon; v: MyVerification | undefined; now: number; onDone: () => void }) {
  const { busy, run } = useManageAction();
  const s = standing(v, true, now);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [expiry, setExpiry] = useState("");

  const submit = async () => {
    if (!file || !expiry) return;
    const ok = await run(async () => {
      const path = await api.uploadDocument(file);
      await api.submitVerification({ kind, subjectId: listingId, files: [path], expiresAt: new Date(`${expiry}T23:59:59+05:30`).getTime() });
    }, `${label} submitted.`);
    if (ok) {
      setOpen(false);
      setFile(null);
      setExpiry("");
      onDone();
    }
  };

  const chip = { green: "bg-ok-bg text-ok", amber: "bg-warn-bg text-warn", red: "bg-blush-2 text-brand-dark", gray: "bg-ink/[0.05] text-muted-2" }[s.tone];
  // Missing, rejected, expired or running out: the button is the thing to do next.
  const act = s.tone !== "green";

  return (
    <li className="px-5 py-3.5">
      <div className="flex items-center gap-3">
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${chip}`} aria-hidden>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{label}</span>
          <span className="mt-0.5 block"><Pill tone={s.tone}>{s.label}</Pill></span>
        </span>
        {v?.status !== "pending" && (
          <Button size="xs" variant={open ? "ghost" : act ? "soft" : "neutral"} className="shrink-0" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Cancel" : v ? "Replace" : "Upload"}
            <span className="sr-only"> {label}</span>
          </Button>
        )}
      </div>
      {s.note && <p className="mt-2 pl-12 text-xs font-semibold text-brand-dark">Reviewer note: {s.note}</p>}
      {open && (
        <form
          className="admin-well mt-3 grid gap-4 rounded-xl p-4 @lg:grid-cols-[1fr_11rem] @[60rem]:grid-cols-1"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FileField label="Certificate" file={file} onFile={setFile} />
          <Field label="Valid until">
            <DatePicker className={field} min={toDateInput(now + DAY_MS)} value={expiry} onChange={setExpiry} />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" loading={busy} disabled={!file || !expiry}>Submit for review</Button>
          </div>
        </form>
      )}
    </li>
  );
}
