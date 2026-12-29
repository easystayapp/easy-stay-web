"use client";

import { Check, Clock, LocateFixed, MapPin, PhoneCall, ShieldAlert, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ProfileLoadError } from "@/components/auth/guards";
import { GoogleMark } from "@/components/auth/login-panel";
import { useAuth } from "@/hooks/use-auth";
import { useOwnerApprovalWatch } from "@/hooks/use-owner-approval";
import { useToast } from "@/hooks/use-toast";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { PageHeader } from "@/components/ui/page-header";
import { Avatar, EmptyState, ErrorNote } from "@/components/ui/primitives";
import { PageSpinner } from "@/components/ui/page-spinner";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { cx } from "@/lib/client/cx";
import { formatDate, formatPhone, normalizeIndianMobile } from "@/lib/domain/format";
import { OWNER_REQUEST_LIMITS } from "@/lib/domain/owner";
import type { GeoPoint } from "@/lib/domain/types";
import type { Me } from "@/types/api";

/** "+919876543210" → "98765 43210" for the +91 input. */
const national = (e164: string | null | undefined) => {
  const m = e164 ? /^\+91(\d{5})(\d{5})$/.exec(e164) : null;
  return m ? `${m[1]} ${m[2]}` : "";
};

/**
 * 13 · Becoming an owner: sign in, send name, mobile and property address,
 * then wait while EasyStay verifies (a call, and proof of ownership on
 * WhatsApp). The page unlocks by itself once the account is approved.
 */
export default function OwnerSetupPage() {
  const router = useRouter();
  const toast = useToast();
  const { ready, configured, user, me, meError, signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const status = me?.ownerStatus;

  // Seen waiting on this page: approval then deserves a word before moving on.
  const waited = useRef(false);

  useOwnerApprovalWatch(status === "pending" && !editing);

  useEffect(() => {
    if (status === "pending") waited.current = true;
  }, [status]);

  useEffect(() => {
    if (!me?.ownerToolsOn) return;
    if (waited.current) toast("You're verified. Add your first listing.");
    router.replace("/manage/listings");
  }, [me?.ownerToolsOn, router, toast]);

  const google = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Signed in but the profile didn't load: say so and retry, instead of spinning for ever.
  if (ready && user && !me && meError) return <ProfileLoadError />;
  if (!ready || (user && !me) || me?.ownerToolsOn) return <PageSpinner />;

  const approvedOff = status === "approved";
  const showForm = !!me && (status === "none" || approvedOff || editing);

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-7 px-5 py-6 md:py-12">
      <PageHeader back="/owner" title={approvedOff ? "Turn on owner tools" : "Become an owner"} />

      {user && me && (
        <div className="flex items-center gap-3 rounded-2xl bg-surface p-3.5">
          <Avatar name={me.displayName || "E"} />
          <div className="flex flex-col">
            <span className="text-sm font-bold">Signed in with Google</span>
            <span className="text-xs text-muted-foreground">{user.email}</span>
          </div>
        </div>
      )}

      {!configured ? (
        <ErrorNote>Sign-in is unavailable right now. Please try again in a little while.</ErrorNote>
      ) : !user || !me ? (
        <>
          <Intro step={1} title="Sign in to continue" body="Owner tools live on your regular EasyStay account." />
          <div className="flex flex-col gap-3">
            <Button variant="neutral" size="lg" block onClick={google} loading={busy} className="border-line-2">
              {!busy && <GoogleMark />}
              Continue with Google
            </Button>
            {error && <ErrorNote>{error}</ErrorNote>}
          </div>
        </>
      ) : status === "blocked" ? (
        <EmptyState
          icon={<ShieldAlert className="size-7" />}
          title="Owner access is stopped"
          body="EasyStay has stopped owner tools on this account. You can still browse and contact owners. If you think this is a mistake, reach us from Help & support."
          action={<ButtonLink href="/help" size="sm" variant="neutral">Help &amp; support</ButtonLink>}
        />
      ) : showForm ? (
        <>
          <Intro
            step={2}
            title={approvedOff ? "Check your details" : editing ? "Edit your details" : "Tell us about you and your property"}
            body={
              approvedOff
                ? "Your account is verified. Confirm the number seekers should call to turn owner tools back on."
                : "We call you on this number to verify you and ask for proof of ownership on WhatsApp. No documents to upload here."
            }
          />
          <RequestForm
            me={me}
            submitLabel={approvedOff ? "Turn on owner tools" : editing ? "Save details" : "Send for verification"}
            onCancel={editing ? () => setEditing(false) : undefined}
            onSaved={(next) => {
              setEditing(false);
              if (next.ownerStatus === "pending") toast(editing ? "Details updated" : "Request sent. We'll call you soon.");
            }}
          />
        </>
      ) : (
        <PendingCard me={me} onEdit={() => setEditing(true)} />
      )}
    </div>
  );
}

function Intro({ step, title, body }: { step: 1 | 2; title: string; body: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-bold tracking-[0.08em] text-brand-dark uppercase">Owner setup · step {step} of 3</span>
      <h2 className="text-[26px] leading-tight font-extrabold tracking-tight">{title}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

function RequestForm({
  me,
  submitLabel,
  onSaved,
  onCancel,
}: {
  me: Me;
  submitLabel: string;
  onSaved: (me: Me) => void;
  onCancel?: () => void;
}) {
  const toast = useToast();
  const { refreshMe } = useAuth();
  const r = me.ownerRequest;
  const [name, setName] = useState(r?.name || me.displayName || "");
  const [phone, setPhone] = useState(national(r?.phone ?? me.owner?.contactPhone ?? me.phone));
  const [address, setAddress] = useState(r?.address ?? "");
  const [geo, setGeo] = useState<GeoPoint | null>(r?.geo ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  const pin = () => {
    if (!navigator.geolocation) return toast("Location isn't available on this device.", "error");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        setLocating(false);
      },
      () => {
        toast("Couldn't get your location. Allow location access and try again.", "error");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim().length < OWNER_REQUEST_LIMITS.name) next.name = "Enter your name.";
    if (!normalizeIndianMobile(phone)) next.phone = "Enter a valid 10-digit mobile number.";
    if (address.trim().length < OWNER_REQUEST_LIMITS.address) next.address = "Enter the full property address.";
    setErrors(next);
    setError(null);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api.requestOwner({ name: name.trim(), phone, address: address.trim(), geo });
      const fresh = await refreshMe();
      if (fresh) onSaved(fresh);
    } catch (err) {
      if (err instanceof ApiError && err.details) setErrors(err.details);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <Field>
        <FieldLabel htmlFor="owner-name">Your name</FieldLabel>
        <Input
          id="owner-name"
          autoComplete="name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name || undefined}
        />
        <FieldError>{errors.name}</FieldError>
      </Field>

      <Field>
        <FieldLabel htmlFor="owner-phone">Mobile number</FieldLabel>
        <InputGroup className="h-[54px]">
          <InputGroupAddon>
            <InputGroupText className="border-r border-input pr-3 text-[15px] font-bold text-foreground">+91</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            id="owner-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="98765 43210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-invalid={!!errors.phone || undefined}
            aria-describedby="owner-phone-hint"
            className="font-bold"
          />
        </InputGroup>
        <FieldDescription id="owner-phone-hint" className="text-xs">
          Seekers call and WhatsApp you on this number once you list. Add a separate WhatsApp number later in owner settings.
        </FieldDescription>
        <FieldError>{errors.phone}</FieldError>
      </Field>

      <Field>
        <FieldLabel htmlFor="owner-address">Property address</FieldLabel>
        <Textarea
          id="owner-address"
          rows={3}
          maxLength={300}
          placeholder="House no., street, locality, city, PIN code"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          aria-invalid={!!errors.address || undefined}
        />
        <Button
          variant="soft"
          className={cx("border-[1.5px] border-dashed", geo ? "border-ok bg-ok-bg text-ok hover:bg-ok-bg hover:text-ok" : "border-primary")}
          onClick={pin}
          loading={locating}
        >
          {!locating && (geo ? <Check aria-hidden /> : <MapPin aria-hidden />)}
          {geo ? `Pinned at ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}` : "Pin my current location (optional)"}
          {geo && <LocateFixed aria-hidden className="ml-1" />}
        </Button>
        <FieldDescription className="text-xs">If you have several properties, add one. You can list all of them once verified.</FieldDescription>
        <FieldError>{errors.address}</FieldError>
      </Field>

      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="submit" size="lg" block loading={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="neutral" size="lg" block onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function PendingCard({ me, onEdit }: { me: Me; onEdit: () => void }) {
  const r = me.ownerRequest;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-[24px] border border-[#F5E2B8] bg-warn-bg p-5">
        <span className="flex items-center gap-2 text-xs font-extrabold tracking-[0.08em] text-warn uppercase">
          <Clock aria-hidden className="size-4" /> Owner setup · step 3 of 3
        </span>
        <h2 className="text-[24px] leading-tight font-extrabold tracking-tight">Verification pending</h2>
        <p className="text-sm leading-relaxed text-muted-2">
          We&apos;ll call you{r?.phone ? <> on <b className="whitespace-nowrap">{formatPhone(r.phone)}</b></> : null} and ask for proof of
          ownership on WhatsApp. This page unlocks as soon as you&apos;re approved. There&apos;s no need to reload.
        </p>
        {me.ownerRequestedAt && (
          <span className="text-xs text-muted-foreground">Requested on {formatDate(new Date(me.ownerRequestedAt))}</span>
        )}
      </div>

      <ol className="flex flex-col gap-3 text-sm">
        {[
          { icon: Check, text: "Request sent", done: true },
          { icon: PhoneCall, text: "EasyStay calls you and checks proof of ownership on WhatsApp", done: false },
          { icon: ShieldCheck, text: "Listing tools unlock here and in the app", done: false },
        ].map(({ icon: Icon, text, done }) => (
          <li key={text} className="flex items-center gap-3">
            <span
              className={cx(
                "flex size-8 shrink-0 items-center justify-center rounded-full",
                done ? "bg-ok-bg text-ok" : "bg-surface text-muted-2",
              )}
            >
              <Icon aria-hidden className="size-4" />
            </span>
            <span className={done ? "font-bold" : "text-muted-2"}>{text}</span>
          </li>
        ))}
      </ol>

      {r && (
        <dl className="grid gap-3 rounded-[20px] border border-line p-4 text-sm">
          {[
            ["Name", r.name],
            ["Mobile", formatPhone(r.phone)],
            ["Property address", r.address],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5">
              <dt className="text-xs font-semibold text-muted-foreground">{k}</dt>
              <dd className="font-semibold break-words">{v}</dd>
            </div>
          ))}
          {r.geo && (
            <a
              className="text-xs font-bold"
              href={`https://www.google.com/maps/search/?api=1&query=${r.geo.lat},${r.geo.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              View pinned location
            </a>
          )}
        </dl>
      )}
      <Button variant="neutral" size="lg" block onClick={onEdit}>
        Edit details
      </Button>
    </div>
  );
}
