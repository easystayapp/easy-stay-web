"use client";

import { doc, getDoc, updateDoc } from "firebase/firestore";
import { BellRing, Check, LocateFixed, MapPin } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { RequireAuth } from "@/components/auth/guards";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import { PageHeader } from "@/components/ui/page-header";
import { PageSpinner } from "@/components/ui/page-spinner";
import { Chip, ErrorNote, Segmented, SwitchRow } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCatalog } from "@/hooks/use-catalog";
import { useCity } from "@/hooks/use-city";
import { useToast } from "@/hooks/use-toast";
import { firestoreDb } from "@/lib/client/firestore";
import {
  ALERT_KM_OPTIONS,
  ALERT_TYPES,
  DEFAULT_ALERT_KM,
  MAX_ALERT_LOCALITIES,
  NEAR_ME_NEEDED,
  alertPrefsFromFirestore,
  alertPrefsToFirestore,
  alertSizesFor,
  defaultAlertPrefs,
  forAlertArea,
  parseAlertRent,
  validateAlertPrefs,
  withAlertCity,
  withAlertTypes,
  type AlertArea,
  type AlertFrequency,
  type AlertGender,
  type AlertKm,
  type AlertPrefs,
} from "@/lib/domain/alerts";
import { PROPERTY_TYPE_LABEL, SHARING_LABEL } from "@/lib/domain/catalog";

const toggled = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** A labelled group of buttons (not a single input, so the label names the group). */
function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2.5">
      <Label asChild>
        <span>{label}</span>
      </Label>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * New place alerts (the app's Notifications → New place alerts). Reads and replaces
 * `users/{uid}.alertPrefs` with the Firebase client SDK under the shared rules; the Worker
 * matches it when a listing goes live. See `lib/domain/alerts.ts` for the map.
 */
export function AlertSettings({ userId }: { userId: string }) {
  const toast = useToast();
  const { cities } = useCatalog();
  const { city: browsing } = useCity();
  const budgetId = useId();
  const cityId = useId();
  // What is stored (null = never set up; undefined = still loading), and the edits made on top of it.
  const [stored, setStored] = useState<AlertPrefs | null | undefined>(undefined);
  const [draft, setDraft] = useState<AlertPrefs | null>(null);
  const [area, setArea] = useState<AlertArea>("localities");
  const [budget, setBudget] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(firestoreDb(), "users", userId))
      .then((snap) => {
        if (cancelled) return;
        const saved = alertPrefsFromFirestore(snap.data()?.alertPrefs);
        setStored(saved);
        setArea(saved?.nearMe ? "nearMe" : "localities");
        setBudget(saved?.maxRent != null ? String(saved.maxRent) : "");
      })
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (loadError) {
    return (
      <div className="mx-auto flex max-w-[640px] flex-col gap-6 px-4 py-6 sm:px-6 md:py-10">
        <PageHeader back="/profile" title="New place alerts" />
        <ErrorNote>Couldn&apos;t load your alerts. Check your connection and reload the page.</ErrorNote>
      </div>
    );
  }
  if (stored === undefined) return <PageSpinner label="Loading your alerts" />;

  // Someone with no alerts yet starts in the city they are browsing, by the name listings store.
  const startCity = cities.find((c) => c.label === browsing)?.name ?? cities[0]?.name ?? "";
  const base = stored ?? defaultAlertPrefs(startCity);
  const prefs = draft ?? base;
  const edit = (change: (p: AlertPrefs) => AlertPrefs) => {
    // From the latest edits, also when called later (the location arrives after a few seconds).
    setDraft((d) => change(d ?? base));
    setError(null);
  };
  const city = cities.find((c) => c.name === prefs.city) ?? null;
  const near = prefs.nearMe;
  const left = MAX_ALERT_LOCALITIES - prefs.localities.length;

  /** Asks the browser for the position only now, and keeps it once (it isn't followed). */
  const locate = () => {
    if (!navigator.geolocation) return toast("Location isn't available on this device.", "error");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // About 10 m: plenty for a radius in kilometres.
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lng = Number(pos.coords.longitude.toFixed(4));
        edit((p) => ({ ...p, nearMe: { lat, lng, km: p.nearMe?.km ?? DEFAULT_ALERT_KM } }));
        setLocating(false);
      },
      () => {
        toast("Couldn't get your location. Allow location access and try again.", "error");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    // One way of choosing the area at a time: what isn't showing is cleared.
    const next = forAlertArea({ ...prefs, maxRent: parseAlertRent(budget) }, area);
    const problem = next.enabled && area === "nearMe" && !next.nearMe ? NEAR_ME_NEEDED : validateAlertPrefs(next, cities);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      // The whole map at once, so cleared parts really go.
      await updateDoc(doc(firestoreDb(), "users", userId), { alertPrefs: alertPrefsToFirestore(next) });
      setStored(next);
      setDraft(null);
      toast(next.enabled ? "Alerts saved" : "Alerts turned off");
    } catch {
      setError("Couldn't save your alerts. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="mx-auto flex max-w-[640px] flex-col gap-6 px-4 py-6 sm:px-6 md:py-10" noValidate>
      <PageHeader back="/profile" title="New place alerts" subtitle="Hear about new places that match what you're looking for." />

      <div className="rounded-[20px] border border-line px-4 py-1">
        <SwitchRow
          checked={prefs.enabled}
          onChange={(on) => edit((p) => ({ ...p, enabled: on }))}
          label="Alert me about new places"
          hint="Places that match your area, type and budget"
        />
      </div>

      <p className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-[13px] leading-relaxed text-muted-2">
        <BellRing aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
        <span>
          Alerts arrive as a notification in the EasyStay app, and in the notification list on this site. To get them on your phone,
          install the app and sign in with this account.
        </span>
      </p>

      {prefs.enabled && (
        <>
          <Field>
            <FieldLabel htmlFor={cityId}>City</FieldLabel>
            <Select value={city?.name ?? ""} onValueChange={(name) => edit((p) => withAlertCity(p, name))}>
              <SelectTrigger id={cityId} className="w-full">
                <SelectValue placeholder="Choose a city" />
              </SelectTrigger>
              <SelectContent position="popper">
                {cities.map((c) => (
                  <SelectItem key={c.id} value={c.name}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Group label="Area">
            <Segmented<AlertArea>
              label="How to choose the area"
              options={[
                { value: "localities", label: "Localities" },
                { value: "nearMe", label: "Near me" },
              ]}
              value={area}
              onChange={(a) => {
                setArea(a);
                setError(null);
              }}
            />
            {area === "localities" ? (
              <>
                <MultiSelect
                  searchable
                  label="Localities"
                  placeholder={city ? "Anywhere in the city" : "Choose a city first"}
                  options={(city?.localities ?? []).map((l) => ({ value: l, label: l }))}
                  value={prefs.localities}
                  // A fourth pick is ignored: the hint below says why.
                  onChange={(v) => v.length <= MAX_ALERT_LOCALITIES && edit((p) => ({ ...p, localities: v }))}
                />
                <p className="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
                  {prefs.localities.length === 0
                    ? `Anywhere in the city. Add up to ${MAX_ALERT_LOCALITIES} localities to narrow it down.`
                    : left === 0
                      ? `${MAX_ALERT_LOCALITIES} localities chosen. Remove one to pick another.`
                      : `You can add ${left} more.`}
                </p>
              </>
            ) : (
              <>
                {near && (
                  <Segmented<`${AlertKm}`>
                    label="Distance from your location"
                    options={ALERT_KM_OPTIONS.map((km) => ({ value: `${km}` as const, label: `Within ${km} km` }))}
                    value={`${near.km}`}
                    onChange={(km) => edit((p) => (p.nearMe ? { ...p, nearMe: { ...p.nearMe, km: Number(km) as AlertKm } } : p))}
                  />
                )}
                <Button
                  variant="soft"
                  className={near ? "border-[1.5px] border-dashed border-ok bg-ok-bg text-ok hover:bg-ok-bg hover:text-ok" : "border-[1.5px] border-dashed border-primary"}
                  onClick={locate}
                  loading={locating}
                >
                  {!locating && (near ? <Check aria-hidden /> : <MapPin aria-hidden />)}
                  {near ? "Location saved · update it" : "Use my current location"}
                  {near && <LocateFixed aria-hidden className="ml-1" />}
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {near
                    ? "Your location is saved once for alerts. It isn't followed as you move."
                    : "We ask your browser for your location only when you tap this, and save it once for alerts."}
                </p>
              </>
            )}
          </Group>

          <Group label="Type" hint="None chosen means any type.">
            <div className="flex flex-wrap gap-2">
              {ALERT_TYPES.map((t) => (
                <Chip key={t} selected={prefs.types.includes(t)} onClick={() => edit((p) => withAlertTypes(p, toggled(p.types, t)))}>
                  {PROPERTY_TYPE_LABEL[t]}
                </Chip>
              ))}
            </div>
          </Group>

          <Field>
            <FieldLabel htmlFor={budgetId}>Budget (up to)</FieldLabel>
            <InputGroup className="h-[50px]">
              <InputGroupAddon>
                <InputGroupText className="font-bold text-foreground">₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id={budgetId}
                inputMode="numeric"
                placeholder="Any"
                value={budget}
                maxLength={9}
                onChange={(e) => {
                  setBudget(e.target.value.replace(/\D/g, ""));
                  setError(null);
                }}
                aria-describedby={`${budgetId}-hint`}
              />
            </InputGroup>
            <FieldDescription id={`${budgetId}-hint`} className="text-xs">
              Monthly rent. Leave it empty for any rent.
            </FieldDescription>
          </Field>

          <Group label="For">
            <Segmented<AlertGender | "anyone">
              label="For"
              options={[
                { value: "anyone", label: "Anyone" },
                { value: "male", label: "Male" },
                { value: "female", label: "Female" },
              ]}
              value={prefs.gender ?? "anyone"}
              onChange={(g) => edit((p) => ({ ...p, gender: g === "anyone" ? null : g }))}
            />
          </Group>

          <Group label="Sharing or BHK (optional)">
            <div className="flex flex-wrap gap-2">
              {alertSizesFor(prefs.types).map((s) => (
                <Chip key={s} selected={prefs.sizes.includes(s)} onClick={() => edit((p) => ({ ...p, sizes: toggled(p.sizes, s) }))}>
                  {SHARING_LABEL[s]}
                </Chip>
              ))}
            </div>
          </Group>

          <Group label="How often" hint="Instantly: at most one alert a day; more matches come in the evening summary.">
            <Segmented<AlertFrequency>
              label="How often"
              options={[
                { value: "instant", label: "Instantly" },
                { value: "daily", label: "Daily summary" },
              ]}
              value={prefs.frequency}
              onChange={(f) => edit((p) => ({ ...p, frequency: f }))}
            />
          </Group>
        </>
      )}

      {error && <ErrorNote>{error}</ErrorNote>}

      <Button type="submit" size="lg" block loading={saving}>
        Save alerts
      </Button>
    </form>
  );
}

/** `/profile/alerts`: the settings for whoever is signed in. */
export function AlertSettingsPage() {
  return (
    <RequireAuth title="Log in to set up alerts" subtitle="Alerts are saved on your EasyStay account and reach you in the app too.">
      {(me) => <AlertSettings key={me.id} userId={me.id} />}
    </RequireAuth>
  );
}
