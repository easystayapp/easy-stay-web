"use client";

import { Bell, KeyRound, PhoneCall } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, ConfirmButton, Field, Segmented, field } from "@/components/admin/ui";
import { AccountScreen } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { useCatalog } from "@/hooks/use-catalog";
import { api } from "@/lib/client/api";
import { CONTACT_METHOD_LABEL } from "@/lib/domain/catalog";
import { greetingFor } from "@/lib/domain/content";
import { formatPhone } from "@/lib/domain/format";
import { CONTACT_METHODS, type ContactMethod } from "@/lib/domain/types";
import type { OwnerSettingsDTO } from "@/types/api";

const NOTIFY = [
  ["expiryReminders", "Listing expiry reminders", "3 days and 1 day before a listing expires."],
  ["newRating", "New rating on my property", "When someone rates one of your listings."],
  ["weeklySummary", "Weekly summary email", "Views and ratings across all listings."],
] as const;

export default function OwnerSettings() {
  const { me } = useAuth();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Owner settings" description="How seekers reach you, and what EasyStay tells you about. These apply to every property you list.">
      {isOwner && me?.owner ? (
        <Form owner={me.owner} />
      ) : (
        <OwnerOnly title="Owner settings are the owner’s">How seekers contact the owner, and the owner’s reminders, are set by the owner of each place.</OwnerOnly>
      )}
    </AccountScreen>
  );
}

function Form({ owner }: { owner: OwnerSettingsDTO }) {
  const router = useRouter();
  const { refreshMe } = useAuth();
  const { greetings } = useCatalog();
  const { busy, run } = useManageAction();
  const [contact, setContact] = useState(formatPhone(owner.contactPhone));
  const [whatsapp, setWhatsapp] = useState(owner.whatsappPhone ? formatPhone(owner.whatsappPhone) : "");
  const [method, setMethod] = useState<ContactMethod>(owner.contactMethod);
  const [greeting, setGreeting] = useState(owner.greeting ?? greetingFor(greetings, "pg").replace(/\n/g, " "));
  const [notify, setNotify] = useState(owner.notify);

  const save = () =>
    run(async () => {
      await api.updateOwnerSettings({ contactPhone: contact, whatsappPhone: whatsapp || null, contactMethod: method, greeting, notify });
      await refreshMe();
    }, "Settings saved.");

  const turnOff = async () => {
    const ok = await run(async () => {
      await api.disableOwnerTools();
      await refreshMe();
    }, "Owner tools turned off.");
    // No longer an owner: the profile on the site says how to turn them back on.
    if (ok) router.push("/profile");
  };

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="How seekers contact you" icon={PhoneCall} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Listing contact number" hint="Seekers call this number. Hidden until they log in.">
              <input className={field} type="tel" inputMode="tel" autoComplete="tel" required value={contact} onChange={(e) => setContact(e.target.value)} />
            </Field>
            <Field label="WhatsApp number" hint="Leave empty to use the contact number.">
              <input className={field} type="tel" inputMode="tel" placeholder="Same as contact number" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <span className="mb-1 block text-xs font-bold text-ink">Show these buttons on my listings</span>
              <Segmented label="Contact buttons" options={CONTACT_METHODS.map((m) => [m, CONTACT_METHOD_LABEL[m]] as const)} value={method} onChange={setMethod} />
            </div>
            <Field label="Default WhatsApp greeting" hint="The message a seeker’s WhatsApp opens with." className="sm:col-span-2">
              <textarea className={`${field} h-24 resize-y py-2`} maxLength={500} value={greeting} onChange={(e) => setGreeting(e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="Notifications" icon={Bell} />
          <div className="divide-y divide-ink/[0.07]">
            {NOTIFY.map(([key, label, hint]) => (
              <label key={key} className="flex items-start justify-between gap-4 px-5 py-4">
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{label}</span>
                  <span className="block text-sm text-muted-2">{hint}</span>
                </span>
                <Switch checked={notify[key]} onCheckedChange={(v) => setNotify({ ...notify, [key]: v })} />
              </label>
            ))}
          </div>
        </section>

        <div className="mb-6 flex justify-end">
          <Button type="submit" size="sm" loading={busy} disabled={!contact.trim()}>Save settings</Button>
        </div>
      </form>

      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Owner tools" icon={KeyRound} />
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <span className="min-w-0">
            <span className="block text-sm font-bold">Turn off owner tools</span>
            <span className="block max-w-[60ch] text-sm text-muted-2">
              Your live listings are paused and hidden from search, and this dashboard closes. Listings, views and ratings are kept: turn owner tools back on anytime from your profile.
            </span>
          </span>
          <ConfirmButton confirmText="Yes, turn off and pause listings" disabled={busy} onConfirm={() => void turnOff()}>Turn off owner tools</ConfirmButton>
        </div>
      </section>
    </>
  );
}
