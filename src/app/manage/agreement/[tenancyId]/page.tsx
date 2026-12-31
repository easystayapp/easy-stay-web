"use client";

import { ArrowLeft, FileSignature, Printer } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CardHead, EmptyState, Field, field } from "@/components/admin/ui";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { RupeeField, Toolbar, dateIN, fromDateInput, toDateInput } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { type Tenancy, spaceTitle } from "@/lib/manage/models";
import { type AgreementInput, type AgreementProblem, agreementClauses, agreementEnd, agreementFrom, agreementProblems } from "@/lib/manage/premium";
import { type UnitView, findUnit } from "@/lib/manage/views";
import { Dictation } from "@/components/ui/voice-button";
import { DatePicker } from "@/components/ui/date-picker";

const PROBLEM: Record<AgreementProblem, string> = {
  owner: "your name",
  tenant: "the tenant’s name",
  address: "the property’s address",
  rent: "the rent",
  deposit: "the deposit",
  months: "the length (1 to 60 months)",
  notice: "the notice period (up to 180 days)",
  dueDay: "the rent day (1 to 28)",
  terms: "shorter extra terms (up to 2,000 characters)",
};
const money = (n: number) => `Rs. ${new Intl.NumberFormat("en-IN").format(n)}`;
const longDate = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The agreement as a page of its own, so printing it never drags the dashboard along.
 * `ownTab`: for a tab of its own on a phone. It fits the screen, opens the print screen once loaded,
 * and says (on screen only) how to print if that doesn't open.
 */
function printable(a: AgreementInput, ownTab = false): string {
  const party = (role: string, name: string, lines: string[]) => `<p><strong>${esc(role)}:</strong> ${esc(name)}${lines.filter(Boolean).map((l) => `<br>${esc(l)}`).join("")}</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${ownTab ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : ""}<title>Rent agreement</title><style>
    @page { margin: 20mm; }
    body { font: 12pt/1.5 Georgia, "Times New Roman", serif; color: #111; }
    h1 { font-size: 16pt; text-align: center; letter-spacing: 0.04em; margin: 0 0 18pt; }
    ol { padding-left: 18pt; } li { margin-bottom: 7pt; white-space: pre-wrap; }
    .sign { display: flex; justify-content: space-between; margin-top: 54pt; page-break-inside: avoid; }
    .sign div { width: 42%; border-top: 1px solid #111; padding-top: 5pt; }
    .note { margin-top: 26pt; font-size: 9pt; color: #555; }
    .how { font: 11pt/1.4 system-ui, sans-serif; background: #fff1f2; color: #a81e33; padding: 10pt 12pt; border-radius: 8pt; margin: 0 0 16pt; }
    @media screen { body { margin: 16pt; } }
    @media print { .how { display: none; } }
  </style></head><body>
    ${ownTab ? '<p class="how">To print or save as PDF, open your browser’s menu and choose Print (on an iPhone: Share, then Print).</p>' : ""}
    <h1>RENT AGREEMENT</h1>
    <p>This agreement is made at ${esc(a.signingPlace || "__________")} on ____________________ between:</p>
    ${party("Owner", a.ownerName, [a.ownerAddress])}
    ${party("Tenant", a.tenantName, [a.tenantAddress, a.tenantPhone ? `Phone: ${a.tenantPhone}` : ""])}
    <p>The Owner and the Tenant agree as follows:</p>
    <ol>${agreementClauses(a, { money, date: longDate }).map((c) => `<li>${esc(c)}</li>`).join("")}</ol>
    <div class="sign"><div>Owner<br>${esc(a.ownerName)}</div><div>Tenant<br>${esc(a.tenantName)}</div></div>
    <div class="sign"><div>Witness 1</div><div>Witness 2</div></div>
    <p class="note">A plain template made with EasyStay. Add stamp duty, registration or police verification where your state’s law asks for it.</p>
    ${ownTab ? "<script>window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 300); };</script>" : ""}
  </body></html>`;
}

/**
 * Prints the agreement. On a touch device a hidden frame often prints nothing (Android Chrome), so
 * the agreement opens in a tab of its own and prints from there. Returns an address for that page
 * when the browser blocked the new tab, for a link the user can tap; null otherwise.
 */
function print(a: AgreementInput): string | null {
  if (window.matchMedia("(pointer: coarse)").matches) {
    const html = printable(a, true);
    const tab = window.open("", "_blank");
    if (!tab) return URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    tab.document.open();
    tab.document.write(html);
    tab.document.close();
    return null;
  }
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = printable(a);
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // Some browsers return from print() before the dialog closes.
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
  return null;
}

export default function Agreement() {
  const { tenancyId } = useParams<{ tenancyId: string }>();
  return (
    <PremiumScreen worksOnlyWithPlan title="Rent agreement" description="Fill in the terms, print it, and sign it with your tenant.">
      {(d, locked) => {
        const t = d.tenancies.find((x) => x.id === tenancyId) ?? null;
        const u = t ? findUnit(d, t.unitId) : null;
        return t && u ? <Form key={t.id} t={t} u={u} locked={locked} /> : <EmptyState title="Tenant not found">The record may have been removed, or its room no longer exists.</EmptyState>;
      }}
    </PremiumScreen>
  );
}

function Form({ t, u, locked }: { t: Tenancy; u: UnitView; locked: boolean }) {
  const { me } = useAuth();
  const [a, setA] = useState<AgreementInput>(() => agreementFrom(t, u.building, spaceTitle(u.unit, t.bed), u.building.ownerName || me?.displayName || ""));
  /** The agreement's page, when the browser wouldn't open it in a new tab: offered as a link instead. */
  const [blocked, setBlocked] = useState<string | null>(null);
  useEffect(() => () => {
    if (blocked) URL.revokeObjectURL(blocked);
  }, [blocked]);
  const set = <K extends keyof AgreementInput>(k: K, v: AgreementInput[K]) => {
    setA((x) => ({ ...x, [k]: v }));
    // The link held the terms as they were.
    setBlocked(null);
  };
  const whole = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, "").slice(0, 3)) || 0);
  const problems = agreementProblems(a);
  const clauses = agreementClauses(a, { money, date: longDate });

  const printButton = (className: string) => (
    <Button size="sm" className={className} disabled={locked || problems.length > 0} onClick={() => setBlocked(print(a))}><Printer aria-hidden /> Print or save as PDF</Button>
  );
  const openLink = (className: string) =>
    blocked && (
      <p role="status" className={`text-sm font-semibold text-ink ${className}`}>
        Your browser didn’t open the new tab. <a href={blocked} target="_blank" rel="noreferrer" className="font-bold underline underline-offset-2">Open the agreement</a>, then print it from there.
      </p>
    );
  const group = (title: string) => <h3 className="border-t border-ink/[0.07] pt-4 text-sm font-bold text-ink first:border-t-0 first:pt-0 sm:col-span-2">{title}</h3>;

  return (
    <>
      <Toolbar>
        <span className="min-w-0">
          <Link href={`/manage/tenants/${t.id}`} className="flex items-center gap-1.5 text-sm font-bold">
            <ArrowLeft className="size-4" aria-hidden /> {t.name}
          </Link>
          <span className="block truncate pl-5.5 text-xs text-muted-2">{u.building.name} · {spaceTitle(u.unit, t.bed)}</span>
        </span>
        {printButton("hidden sm:inline-flex")}
      </Toolbar>
      {openLink("mb-4 hidden sm:block")}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <section className="admin-card rounded-2xl">
          <CardHead title="The terms" icon={FileSignature} />
          <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            {group("Who signs")}
            <Field label="Your name (owner)">
              <input className={field} maxLength={80} value={a.ownerName} onChange={(e) => set("ownerName", e.target.value)} />
            </Field>
            <Field label="Your address" optional>
              <input className={field} maxLength={200} value={a.ownerAddress} onChange={(e) => set("ownerAddress", e.target.value)} />
            </Field>
            <Field label="Tenant’s name">
              <input className={field} maxLength={80} value={a.tenantName} onChange={(e) => set("tenantName", e.target.value)} />
            </Field>
            <Field label="Tenant’s permanent address" optional>
              <input className={field} maxLength={200} value={a.tenantAddress} onChange={(e) => set("tenantAddress", e.target.value)} />
            </Field>

            {group("The place")}
            <Field label="Property’s address" className="sm:col-span-2">
              <input className={field} maxLength={200} value={a.propertyAddress} onChange={(e) => set("propertyAddress", e.target.value)} />
            </Field>
            <Field label="Signed at" hint="City or town.">
              <input className={field} maxLength={60} value={a.signingPlace} onChange={(e) => set("signingPlace", e.target.value)} />
            </Field>

            {group("Rent and dates")}
            <Field label="Rent a month">
              <RupeeField value={a.rent || null} onChange={(n) => set("rent", n ?? 0)} />
            </Field>
            <Field label="Security deposit">
              <RupeeField value={a.deposit || null} onChange={(n) => set("deposit", n ?? 0)} placeholder="0" />
            </Field>
            <Field label="Starts on">
              <DatePicker className={field} value={toDateInput(a.startDate)} onChange={(v) => { const day = fromDateInput(v); if (day) set("startDate", day.getTime()); }} />
            </Field>
            <Field label="For how many months" hint={`Ends ${dateIN(agreementEnd(a))}.`}>
              <input className={`${field} tabular-nums`} inputMode="numeric" value={a.months || ""} onChange={(e) => set("months", whole(e.target.value, 60))} />
            </Field>
            <Field label="Rent is due by day" hint="1 to 28.">
              <input className={`${field} tabular-nums`} inputMode="numeric" value={a.dueDay || ""} onChange={(e) => set("dueDay", whole(e.target.value, 28))} />
            </Field>
            <Field label="Notice, in days">
              <input className={`${field} tabular-nums`} inputMode="numeric" value={a.noticeDays} onChange={(e) => set("noticeDays", whole(e.target.value, 999))} />
            </Field>

            <Field label="Anything else you agreed" optional hint={`${a.extraTerms.length} of 2,000 characters.`} className="border-t border-ink/[0.07] pt-4 sm:col-span-2">
              <Dictation value={a.extraTerms} onChange={(v) => set("extraTerms", v)} maxLength={2000}>
                <textarea rows={3} value={a.extraTerms} onChange={(e) => set("extraTerms", e.target.value)} placeholder="No pets. Gate closes at 10:30 pm." className="admin-field w-full rounded-xl px-3 py-2 text-sm text-ink outline-none focus:border-coral/60 focus:bg-white focus:ring-4 focus:ring-coral/15" />
              </Dictation>
            </Field>
          </div>
          {/* What is missing, and on phones the print button, at the end of the form. */}
          <div className={`flex flex-wrap items-center gap-3 border-t border-ink/[0.07] px-4 py-3 sm:px-5 ${problems.length > 0 ? "" : "sm:hidden"}`}>
            {problems.length > 0 && <p role="alert" className="min-w-0 flex-1 basis-60 text-sm font-semibold text-brand-dark">To print it, fill in {problems.map((p) => PROBLEM[p]).join(", ")}.</p>}
            {printButton("w-full sm:hidden")}
            {openLink("w-full sm:hidden")}
          </div>
        </section>

        <section className="admin-card rounded-2xl xl:sticky xl:top-4 xl:flex xl:max-h-[calc(100dvh-2rem)] xl:flex-col" aria-label="How the agreement reads">
          <CardHead title="Preview" icon={Printer} right={<span className="text-xs text-muted-2">Updates as you type</span>} />
          <div className="bg-ink/[0.025] p-3 sm:p-4 xl:min-h-0 xl:overflow-y-auto">
            <div className="rounded-lg bg-white p-6 font-serif text-sm leading-relaxed text-ink shadow-sm ring-1 ring-ink/[0.06] sm:p-8">
              <h2 className="mb-4 text-center text-base font-bold tracking-wide">RENT AGREEMENT</h2>
              <p>This agreement is made at {a.signingPlace || "__________"} on ____________ between:</p>
              <p className="mt-2"><strong>Owner:</strong> {a.ownerName || "__________"}{a.ownerAddress && <><br />{a.ownerAddress}</>}</p>
              <p className="mt-2"><strong>Tenant:</strong> {a.tenantName || "__________"}{a.tenantAddress && <><br />{a.tenantAddress}</>}{a.tenantPhone && <><br />Phone: {a.tenantPhone}</>}</p>
              <p className="mt-3">The Owner and the Tenant agree as follows:</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                {clauses.map((c, i) => <li key={i} className="whitespace-pre-wrap">{c}</li>)}
              </ol>
              <div className="mt-10 grid grid-cols-2 gap-8 text-xs">
                <p className="border-t border-ink pt-1">Owner<br />{a.ownerName}</p>
                <p className="border-t border-ink pt-1">Tenant<br />{a.tenantName}</p>
              </div>
            </div>
          </div>
          <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">
            A plain template. Add stamp duty, registration or police verification where your state’s law asks for it. Nothing here is saved on EasyStay: keep the signed copy, or add a photo of it under the tenant’s documents.
          </p>
        </section>
      </div>
    </>
  );
}
