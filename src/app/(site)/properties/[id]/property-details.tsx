"use client";

import {
  Bath, BadgeCheck, BedDouble, Building2, CalendarClock, CalendarPlus, Car, ChevronLeft, Flag, Heart, Info, MapPin, Phone,
  Snowflake, Sofa, User, Users, Utensils, Wallet, Wifi, WifiOff, Zap, type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ContactSheet } from "@/components/property/contact-sheet";
import { InfoTip } from "@/components/ui/info-tip";
import { RoomAvailability } from "@/components/property/room-availability";
import { AboutCard, InfoTile, OfferGrid, Section, SectionHeading, SectionTabs, ShareButton, ShareRow, SimilarStays, type Offer, type Tab } from "@/components/property/detail-sections";
import { Gallery } from "@/components/property/gallery";
import { LocationMap } from "@/components/property/location-map";
import { OwnerCard } from "@/components/property/owner-card";
import { RatingsSection } from "@/components/property/ratings-section";
import { ReportDialog } from "@/components/property/report-dialog";
import { FreshnessLabel, HealthPill, SafetySection, VerifiedPill, VerifiedTick, WomenFirstPill } from "@/components/property/safety-badges";
import { SaveButton } from "@/components/property/property-card";
import { SosButton } from "@/components/safety/sos-button";
import { useAuth } from "@/hooks/use-auth";
import { useBack } from "@/hooks/use-back";
import { useSaved } from "@/hooks/use-saved";
import { useToast } from "@/hooks/use-toast";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState, ErrorNote, StarIcon, StatusBadge } from "@/components/ui/primitives";
import { PropertyDetailSkeleton } from "@/components/ui/skeleton";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { cx } from "@/lib/client/cx";
import { areaName } from "@/lib/domain/landing";
import { deviceId } from "@/lib/client/prefs";
import {
  AMENITY_LABEL,
  ELECTRICITY_LABEL,
  FURNISHING_LABEL,
  GENDER_LABEL,
  MIN_RATINGS_TO_SHOW,
  PROPERTY_TYPE_SHORT,
  SHARING_LABEL,
} from "@/lib/domain/catalog";
import type { ContactInfo, PropertyDetail, RatingsResponse, RoomOption } from "@/types/api";
import { availabilityLabel, formatDate, formatRupees } from "@/lib/domain/format";
import type { Amenity, ContactChannel } from "@/lib/domain/types";
import { BlockedNotice } from "@/components/property/blocked-notice";
import { takesVisits, useMyVisit, visitButtonLabel } from "@/components/property/visit-state";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { visitIsOpen } from "@/lib/manage/community";

/*
 * The visit sheets write to Firestore. They are fetched when first shown (a visit exists, or the
 * visitor taps "Book a visit"), so the Firestore SDK is not part of what every visitor downloads.
 */
const loadVisitBooking = () => import("@/components/property/visit-booking");
const BookVisitDialog = dynamic(() => loadVisitBooking().then((m) => m.BookVisitDialog), { ssr: false });
const VisitStatusDialog = dynamic(() => loadVisitBooking().then((m) => m.VisitStatusDialog), { ssr: false });
const VisitStatus = dynamic(() => loadVisitBooking().then((m) => m.VisitStatus), { ssr: false });

const AMENITY_ICON: Record<Amenity, LucideIcon> = { wifi: Wifi, ac: Snowflake, parking: Car, attached_bath: Bath };

const LOGIN_COPY = {
  title: "Login to connect directly with the property owner",
  subtitle: "We'll bring you right back to this property.",
};

/** Why the listing can't be shown: it isn't there for this person (404), or the request failed. */
type LoadError = { kind: "missing" | "failed"; message: string };

/** 06 · Property details + ratings · W3 · 07–09 contact flow */
/**
 * `id` is the listing's id: the page's address carries its link name instead.
 *
 * `initial` is the listing as the server read it for anyone (so it is in the page's HTML and
 * shows at once). It knows nothing of the visitor: after mount, a signed-in person's copy is
 * asked for once, which is how the owner gets their controls. Without `initial` (a listing the
 * public can't see) the browser asks as before. Choosing another of the property's `rooms` swaps in
 * that room's listing here, without loading the page again. `backHref` is where the back arrow goes when
 * there is no page of ours behind this one.
 */
export function PropertyDetails({ id: pageId, rooms = [], path = null, initial = null, backHref = "/properties" }: { id: string; /** What the property has free, and its page. */ rooms?: RoomOption[]; path?: string | null; initial?: PropertyDetail | null; backHref?: string }) {
  const router = useRouter();
  const toast = useToast();
  const { user, requireLogin } = useAuth();
  const uid = user?.uid ?? null;
  const { isSaved, toggle } = useSaved();
  const back = useBack(backHref);
  // The listing as `as` sees it (a uid, or null for a visitor), fetched in the browser.
  const [own, setOwn] = useState<{ as: string | null; id: string; data: PropertyDetail } | null>(null);
  // Another room of the property, chosen under "Room availability", and the one being fetched.
  const [picked, setPicked] = useState<{ as: string | null; id: string; data: PropertyDetail } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const lastPick = useRef(0);
  /** The listing on screen. */
  const id = picked?.id ?? pageId;
  const [rated, setRated] = useState<{ id: string; data: RatingsResponse } | null>(null);
  const ratings = rated?.id === id ? rated.data : null;
  const [ratingsFailed, setRatingsFailed] = useState(false);
  const [error, setError] = useState<LoadError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [contact, setContact] = useState<ContactInfo | null>(null);
  const [busy, setBusy] = useState<ContactChannel | null>(null);
  const [reporting, setReporting] = useState(false);
  const [visitDialog, setVisitDialog] = useState<"book" | "status" | null>(null);
  const viewed = useRef<string | null>(null);
  const jumped = useRef(false);
  // The signed-in person's copy once it has arrived; until then (and for visitors) the server's.
  const mine = own?.id === id ? own : null;
  const p = mine && mine.as === uid ? mine.data : (picked?.data ?? initial ?? mine?.data ?? null);
  const visit = useMyVisit(p);

  useEffect(() => {
    // The server's copy is the visitor's view: there is nothing more to learn while signed out.
    if (picked ? picked.as === uid : initial && !uid) return;
    let cancelled = false;
    api
      .property(id)
      .then((d) => {
        if (cancelled) return;
        setOwn({ as: uid, id, data: d });
        setError(null);
      })
      .catch((e) => {
        // With the server's copy on screen a failed refresh changes nothing.
        if (cancelled || initial || picked) return;
        // Whatever was shown belonged to someone else's sign-in (e.g. the owner, now signed out).
        setOwn(null);
        setError(e instanceof ApiError && e.status === 404 ? { kind: "missing", message: e.message } : { kind: "failed", message: errorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [id, uid, initial, picked, attempt]);

  // Ratings load on their own: failing, they never hide the listing.
  useEffect(() => {
    let cancelled = false;
    api
      .ratings(id)
      .then((r) => {
        if (cancelled) return;
        setRated({ id, data: r });
        setRatingsFailed(false);
      })
      .catch(() => !cancelled && setRatingsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const shown = !!p;
  useEffect(() => {
    if (!shown || viewed.current === id) return;
    viewed.current = id;
    api.recordView(id, deviceId()).catch(() => {});
  }, [shown, id]);

  // A link to #ratings or #reviews (e.g. back from rating the place) lands before that part is on the page: go there once it is.
  const reviewsReady = shown && !!ratings;
  useEffect(() => {
    if (!reviewsReady || jumped.current) return;
    jumped.current = true;
    const hash = window.location.hash.slice(1);
    if (hash === "ratings" || hash === "reviews") document.getElementById(hash)?.scrollIntoView();
  }, [reviewsReady]);

  const pick = useCallback(
    async (listingId: string) => {
      const turn = ++lastPick.current;
      setPending(listingId);
      try {
        const data = await api.property(listingId);
        // Another room was chosen meanwhile: only the last one counts.
        if (turn !== lastPick.current) return;
        setPicked({ as: uid, id: listingId, data });
        setContact(null);
        setRatingsFailed(false);
        // The address says which room, for sharing and reloading. Replaced, not added: Back still leaves the page.
        window.history.replaceState(null, "", `${path ?? window.location.pathname}?${new URLSearchParams({ option: listingId })}`);
      } catch (e) {
        if (turn === lastPick.current) toast(e instanceof ApiError ? e.message : "Couldn’t load that room. Check your connection and try again.", "error");
      } finally {
        if (turn === lastPick.current) setPending(null);
      }
    },
    [uid, path, toast],
  );

  // Coming back to this page, the browser may restore it as first loaded, with another room in the address.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    const t = setTimeout(() => {
      restored.current = true;
      const wanted = new URLSearchParams(window.location.search).get("option");
      if (wanted && wanted !== pageId && rooms.some((r) => r.listingId === wanted)) void pick(wanted);
    });
    return () => clearTimeout(t);
  }, [pageId, rooms, pick]);

  const retry = () => {
    setError(null);
    setRatingsFailed(false);
    setAttempt((n) => n + 1);
  };

  const connect = useCallback(
    async (channel: ContactChannel) => {
      if (!(await requireLogin(LOGIN_COPY))) return;
      setBusy(channel);
      try {
        setContact(await api.contact(id, channel));
      } catch (e) {
        toast(errorMessage(e), "error");
      } finally {
        setBusy(null);
      }
    },
    [id, requireLogin, toast],
  );

  const report = async () => {
    if (!(await requireLogin({ title: "Log in to report this listing", subtitle: "Reports are reviewed by EasyStay within 24 hours." }))) return;
    setReporting(true);
  };

  const rate = async () => {
    if (!(await requireLogin({ title: "Log in to rate this property", subtitle: "Ratings come only from people who contacted the owner, and from its tenants." }))) return;
    router.push(`/properties/${id}/rate`);
  };

  if (!p && error) {
    return (
      <div className="container-page py-12">
        {error.kind === "missing" ? (
          <EmptyState
            icon={<Info className="size-7" />}
            title="This place isn't available"
            body={error.message}
            action={<ButtonLink href="/properties" size="sm">Find similar places</ButtonLink>}
          />
        ) : (
          <EmptyState
            icon={<WifiOff className="size-7" />}
            title="We couldn't load this place"
            body="Check your connection and try again."
            action={<Button size="sm" onClick={retry}>Try again</Button>}
          />
        )}
      </div>
    );
  }
  if (!p) return <PropertyDetailSkeleton />;
  // The ratings read counts a new review before the Worker refreshes the listing's own stars.
  const stars = ratings && ratings.count > p.rating.count ? ratings : p.rating;

  const avail = availabilityLabel(p.availableFrom ? new Date(p.availableFrom) : null);
  const availText = avail === "Available now" ? "Immediately" : avail.replace("From ", "");
  const live = p.status === "active";
  const soldOut = p.status === "rented";
  const canCall = p.contactChannels.includes("call");
  const canWa = p.contactChannels.includes("whatsapp");
  const saved = isSaved(p.id);
  const openVisit = visit && visitIsOpen(visit) ? visit : null;
  /** The visit button shows while the listing takes visits, or while the person has one open here. */
  const showVisit = !p.viewerIsOwner && (!!openVisit || takesVisits(p));
  const bookVisit = async () => {
    // Start fetching the sheet now, so it is there by the time it is needed.
    void loadVisitBooking();
    if (openVisit) return setVisitDialog("status");
    if (!(await requireLogin({ title: "Log in to book a visit", subtitle: "Pick a time that suits you. The owner confirms or suggests another." }))) return;
    setVisitDialog("book");
  };

  /** The green tick: the EasyStay team confirmed this place. */
  const verified = !!p.safety?.verified;
  const shareText = `${p.title} · ${formatRupees(p.rent)}/month · ${areaName(p.locality)}, ${p.city}. See photos on EasyStay:`;

  /** Headline numbers in the highlights card. */
  const stats: [LucideIcon, string, string][] = [
    [Users, p.type === "flat" ? "Size" : "Sharing", SHARING_LABEL[p.sharing]],
    [Sofa, "Furnishing", p.furnishing ? FURNISHING_LABEL[p.furnishing] : "Not specified"],
    [CalendarClock, "Available", availText],
  ];
  /** Smaller facts as chips under the numbers. */
  const chips: [LucideIcon, string][] = [
    [Building2, PROPERTY_TYPE_SHORT[p.type]],
    [User, `For ${GENDER_LABEL[p.availableFor].toLowerCase()}`],
    [Utensils, p.food ? "Food available" : "No food"],
  ];
  if (p.availableBeds) chips.push([BedDouble, `${p.availableBeds} bed${p.availableBeds === 1 ? "" : "s"} available`]);
  if (p.electricity) chips.push([Zap, ELECTRICITY_LABEL[p.electricity]]);
  if (p.safetyDetail?.ownerKycVerified) chips.push([BadgeCheck, "Verified owner"]);

  const offers: Offer[] = [
    ...p.amenities.map((a) => {
      const Icon = AMENITY_ICON[a];
      return { icon: <Icon aria-hidden />, label: AMENITY_LABEL[a] };
    }),
    ...(p.furnishing ? [{ icon: <Sofa aria-hidden />, label: FURNISHING_LABEL[p.furnishing] }] : []),
    ...(p.food ? [{ icon: <Utensils aria-hidden />, label: "Food available" }] : []),
    ...(p.electricity === "included" ? [{ icon: <Zap aria-hidden />, label: "Electricity included" }] : []),
  ];

  const tabs: Tab[] = [
    ...(p.description ? [{ id: "about", label: "About" }] : []),
    ...(offers.length ? [{ id: "amenities", label: "Amenities" }] : []),
    { id: "location", label: "Location" },
    { id: "policies", label: "Safety & rules" },
    { id: "host", label: "Owner" },
    { id: "reviews", label: "Reviews" },
  ];

  const ownerControls = p.viewerIsOwner && (
    <div className="flex flex-col gap-3 rounded-[20px] border border-blush-line bg-blush p-4">
      <span className="text-sm font-bold text-brand-dark">This is your listing{p.status !== "active" ? ` · ${p.status}` : ""}</span>
      {p.managedInApp && (
        <span className="text-xs text-muted-2">
          This listing follows a room you manage. Change it from the room’s page under <Link href="/manage/rooms" className="font-bold">Manage properties</Link>, or in the app.
        </span>
      )}
      <BlockedNotice reason={p.adminBlockReason} />
      <div className="flex gap-2">
        {!p.managedInApp && (
          <ButtonLink href={`/manage/listings/${p.id}/edit`} variant="primary" size="sm" className="flex-1">
            Edit
          </ButtonLink>
        )}
        <ButtonLink href={`/manage/listings/${p.id}/stats`} variant="outline" size="sm" className="flex-1">
          Statistics
        </ButtonLink>
      </div>
    </div>
  );

  const soldOutPanel = (
    <div className="flex flex-1 flex-col gap-2 rounded-2xl bg-surface p-4">
      <span className="text-sm font-extrabold">{soldOut ? "Sold out — this place has been rented" : "Not taking enquiries right now"}</span>
      <ButtonLink href={`/properties?city=${encodeURIComponent(p.city)}&q=${encodeURIComponent(p.locality)}&type=${p.type}`} size="sm" variant="outline">
        See similar places nearby
      </ButtonLink>
    </div>
  );

  const contactButtons = () =>
    !live ? (
      <>
        {openVisit && <VisitStatus v={openVisit} propertyId={p.id} />}
        {soldOutPanel}
      </>
    ) : (
      <>
        {openVisit ? (
          <VisitStatus v={openVisit} propertyId={p.id} />
        ) : (
          showVisit && (
            <Button size="lg" block onClick={bookVisit}>
              <CalendarPlus aria-hidden className="size-5" />
              Book a visit
            </Button>
          )
        )}
        {canWa && (
          <Button variant="whatsapp" size="lg" block loading={busy === "whatsapp"} onClick={() => connect("whatsapp")}>
            {busy !== "whatsapp" && <WhatsAppIcon className="size-5" />}
            WhatsApp owner
          </Button>
        )}
        {canCall && (
          <Button variant="outline" size="lg" block loading={busy === "call"} onClick={() => connect("call")}>
            {busy !== "call" && <Phone aria-hidden className="size-5" />}
            Call owner
          </Button>
        )}
      </>
    );

  /** Title, badges and freshness: above the gallery on desktop, below it on phones. */
  const titleBlock = (
    <div className="flex flex-col gap-2.5">
      <h1 className="text-[26px] leading-tight font-extrabold tracking-tight md:text-[34px]">
        {p.title}
        {verified && <> <VerifiedTick /></>}
      </h1>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
        <span className="flex items-center gap-1">
          <MapPin aria-hidden className="size-4 text-brand" />
          {areaName(p.locality)}, {p.city}
        </span>
        <span aria-hidden>·</span>
        {stars.count >= MIN_RATINGS_TO_SHOW && stars.average != null ? (
          <a href="#reviews" className="flex items-center gap-1 font-bold text-ink">
            <StarIcon />
            {stars.average.toFixed(1)}
            <span className="font-semibold text-muted-foreground">({stars.count})</span>
          </a>
        ) : (
          <span className="rounded-md bg-ok-bg px-1.5 py-0.5 text-xs font-extrabold text-ok">New</span>
        )}
        {/* On a phone the date wraps to its own line: no dot left hanging at the end of this one. */}
        <span aria-hidden className="max-sm:hidden">·</span>
        <FreshnessLabel at={p.freshAt} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {live ? (
          <span suppressHydrationWarning className="rounded-lg bg-ok-bg px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em] text-ok">
            {avail === "Available now" ? "AVAILABLE NOW" : avail.toUpperCase()}
          </span>
        ) : soldOut ? (
          <span className="rounded-lg bg-blush px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em] text-brand-dark">SOLD OUT</span>
        ) : (
          <StatusBadge status={p.status} />
        )}
        {verified && <VerifiedPill className="py-1" />}
        {p.safety?.healthScore != null && <HealthPill score={p.safety.healthScore} className="py-1" />}
        {p.safety?.womenFirst && <WomenFirstPill className="py-1" />}
      </div>
    </div>
  );

  return (
    <div className="container-page pb-32 md:py-6 md:pb-16">
      <nav aria-label="Breadcrumb" className="mb-4 hidden flex-wrap items-center gap-2 text-[13px] font-semibold text-muted-foreground md:flex">
        <Link href="/" className="text-muted-foreground hover:text-ink">Home</Link>
        <span aria-hidden>/</span>
        <Link href={`/properties?city=${encodeURIComponent(p.city)}&q=${encodeURIComponent(p.locality)}&type=${p.type}`} className="text-muted-foreground hover:text-ink">
          {areaName(p.locality)} {PROPERTY_TYPE_SHORT[p.type]}s
        </Link>
        <span aria-hidden>/</span>
        <span className="text-ink">{p.title}</span>
      </nav>

      {/*
        One grid on desktop: title row, then the photos with the booking card beside them
        (card top lines up with the photos), then the rest of the page under the photos.
      */}
      <div className="md:grid md:grid-cols-[minmax(0,1fr)_auto] md:grid-rows-[auto_auto_1fr] md:gap-x-10 md:gap-y-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="hidden min-w-0 md:block">{titleBlock}</div>
        <div className="hidden shrink-0 justify-end gap-2 pb-1 md:flex md:self-end">
          <ShareButton title={p.title} />
          {!p.viewerIsOwner && (
            <button
              type="button"
              onClick={() => toggle(p.id)}
              aria-pressed={saved}
              className="inline-flex h-11 items-center gap-2 rounded-xl border-[1.5px] border-line bg-white px-4 text-[13px] font-bold hover:border-input"
            >
              <Heart aria-hidden className={cx("size-4 text-brand", saved && "fill-brand")} />
              {saved ? "Saved" : "Save"}
            </button>
          )}
        </div>

      <div className="md:col-span-2 lg:col-span-1">
      <Gallery
        photos={p.photos}
        title={p.title}
        seed={p.id}
        overlay={
          <>
            {/* Back when the page before is ours; from a QR scan or a shared link, the area's listings. */}
            <Link href={back.href} aria-label="Back" onClick={back.onClick} className="absolute top-4 left-4 flex size-11 items-center justify-center rounded-[14px] bg-white/95 text-ink hover:text-ink">
              <ChevronLeft aria-hidden className="size-5" />
            </Link>
            <SaveButton id={p.id} className="absolute top-4 right-4 size-11" />
          </>
        }
      />
      </div>

      {/* Phones: title under the photos */}
      <div className="mt-5 md:hidden">{titleBlock}</div>

        <div className="mt-6 flex min-w-0 flex-col gap-10 md:col-span-2 md:mt-3 lg:col-span-1 lg:col-start-1 lg:row-start-3">
          {/* Phones and tablets have no booking card: the rent, and sharing right under it, go here. */}
          <div className="-mb-4 flex flex-col gap-3 rounded-[22px] border border-line bg-white p-5 shadow-[var(--shadow-card)] lg:hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="flex items-baseline gap-1">
                <span className="text-[26px] leading-none font-extrabold text-brand">{formatRupees(p.rent)}</span>
                <span className="text-sm font-semibold text-muted-foreground">/month</span>
              </span>
              <span className="text-[13px] font-semibold text-muted-foreground">
                Deposit <span className="font-bold text-ink">{p.deposit != null ? formatRupees(p.deposit) : "ask owner"}</span>
              </span>
            </div>
            <ShareRow title={p.title} text={shareText} className="border-t border-line-3 pt-3" />
          </div>

          <RoomAvailability rooms={rooms} path={path} current={p.sharing} pending={pending} onPick={pick} />

          {/* Highlights */}
          <div className="flex flex-col gap-4 rounded-[22px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:p-5">
            <dl className="grid grid-cols-3 gap-2 sm:gap-3">
              {stats.map(([Icon, k, v]) => (
                <div key={k} className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blush text-brand">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <dt className="text-[10px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{k}</dt>
                    <dd suppressHydrationWarning className="text-[13px] font-extrabold min-[400px]:text-[15px] sm:truncate">{v}</dd>
                  </span>
                </div>
              ))}
            </dl>
            <ul className="flex flex-wrap gap-2 border-t border-line-3 pt-4">
              {chips.map(([Icon, label]) => (
                <li key={label} className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[13px] font-semibold">
                  <Icon aria-hidden className="size-3.5 text-brand" />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <SectionTabs tabs={tabs} />

          {p.description && (
            <Section id="about">
              <SectionHeading title="About this place" />
              <AboutCard text={p.description} />
            </Section>
          )}

          {offers.length > 0 && (
            <Section id="amenities">
              <SectionHeading title="What this place offers" />
              <OfferGrid offers={offers} />
            </Section>
          )}

          <Section id="location">
            <SectionHeading title="Location" />
            <LocationMap title={p.title} address={p.address} locality={p.locality} city={p.city} geo={p.geo} />
          </Section>

          <Section id="policies" className="gap-6">
            <SectionHeading
              title="Safety & house rules"
              tip={<InfoTip label="Before you pay">Visit in daylight and see the room first. Deal with the owner directly, and never pay a token to anyone who isn&apos;t the owner.</InfoTip>}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <InfoTile icon={<CalendarClock aria-hidden />} label="Available from" value={availText} />
              <InfoTile icon={<Wallet aria-hidden />} label="Security deposit" value={p.deposit != null ? formatRupees(p.deposit) : "Ask owner"} />
              <InfoTile icon={<Zap aria-hidden />} label="Electricity" value={p.electricity ? ELECTRICITY_LABEL[p.electricity] : "Ask owner"} />
            </div>
            <SafetySection safety={p.safetyDetail} />
            {p.expiresAt && p.viewerIsOwner && (
              <p className="flex items-center gap-2.5 text-sm text-muted-2">
                <CalendarClock aria-hidden className="size-4 shrink-0 text-brand" /> Listing period ends {formatDate(new Date(p.expiresAt))}.
              </p>
            )}
            {!p.viewerIsOwner && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-line bg-surface-2 px-5 py-4">
                <span className="flex items-center gap-1.5">
                  <SosButton place={`${p.title}, ${p.locality}, ${p.city}`} compact />
                  <InfoTip label="About SOS">Feel unsafe on a visit? SOS calls emergency services or shares where you are with someone you trust.</InfoTip>
                </span>
                <button type="button" onClick={report} className="flex items-center gap-1.5 text-[13px] font-bold text-muted-2 hover:text-brand-dark">
                  <Flag aria-hidden className="size-4" />
                  Report this listing
                </button>
              </div>
            )}
          </Section>

          <Section id="host">
            <SectionHeading title="About the owner" />
            <div className={cx("grid gap-4", !p.viewerIsOwner && live && "md:grid-cols-2")}>
              <OwnerCard owner={p.owner} verified={p.safetyDetail?.ownerKycVerified} />
              {!p.viewerIsOwner && live && (
                <div className="flex flex-col gap-4 rounded-[22px] bg-ink p-6 text-white">
                  <h3 className="text-lg leading-snug font-extrabold">Have questions about this stay? Ask the owner.</h3>
                  <div className={cx("mt-auto grid gap-2.5 pt-1", canWa && canCall ? "grid-cols-2" : "grid-cols-1")}>
                    {canCall && (
                      <Button variant="coral" size="md" block className="px-3" loading={busy === "call"} onClick={() => connect("call")}>
                        {busy !== "call" && <Phone aria-hidden className="size-[18px]" />}
                        Call
                      </Button>
                    )}
                    {canWa && (
                      <Button variant="whatsapp" size="md" block className="px-3" loading={busy === "whatsapp"} onClick={() => connect("whatsapp")}>
                        {busy !== "whatsapp" && <WhatsAppIcon className="size-[18px]" />}
                        WhatsApp
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </Section>

          <div id="reviews" className="scroll-mt-36">
            <div className="flex flex-col gap-5">
              <SectionHeading title="Reviews" />
              {ratings ? (
                <RatingsSection key={id} ratings={ratings} foodServed={p.food} onRate={rate} />
              ) : ratingsFailed ? (
                <div className="flex flex-col items-start gap-3">
                  <ErrorNote>Reviews didn&apos;t load. Check your connection and try again.</ErrorNote>
                  <Button variant="outline" size="sm" onClick={retry}>Try again</Button>
                </div>
              ) : (
                <div role="status" aria-label="Loading reviews" className="h-40 animate-pulse rounded-[20px] bg-surface motion-reduce:animate-none" />
              )}
            </div>
          </div>
        </div>

        {/* Booking card: starts level with the photos and follows the scroll */}
        <aside className="hidden lg:col-start-2 lg:row-span-2 lg:row-start-2 lg:block">
          <div className="sticky top-24 flex flex-col gap-4">
            <div className="flex flex-col gap-4 rounded-[24px] border border-line bg-white p-6 shadow-[var(--shadow-card)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-[30px] font-extrabold text-brand">{formatRupees(p.rent)}</span>
                  <span className="text-sm font-semibold text-muted-foreground">/month</span>
                </div>
                <span className="mt-1 flex shrink-0 items-center gap-0.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap text-ok">
                    <BadgeCheck aria-hidden className="size-3.5" /> Zero brokerage
                  </span>
                  <InfoTip label="How contact works">You deal with the owner directly, with no broker or commission. Their number shows after you log in.</InfoTip>
                </span>
              </div>
              <ShareRow title={p.title} text={shareText} />
              <div className="flex justify-between rounded-xl bg-surface px-4 py-3 text-sm">
                <span className="font-semibold text-muted-foreground">Security deposit</span>
                <span className="font-bold">{p.deposit != null ? formatRupees(p.deposit) : "Ask owner"}</span>
              </div>
              {ownerControls || contactButtons()}
              {p.owner.ownerRating != null && stars.count >= MIN_RATINGS_TO_SHOW && (
                <p className="text-center text-xs text-muted-foreground">Owner rated {p.owner.ownerRating.toFixed(1)}</p>
              )}
            </div>
          </div>
        </aside>
      </div>

      <SimilarStays p={p} />

      {/* Phone action bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t min-[380px]:gap-3 border-line bg-white px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
        {ownerControls ? (
          <div className="flex-1">{ownerControls}</div>
        ) : !live ? (
          soldOutPanel
        ) : (
          <>
            <div className="flex shrink-0 flex-col leading-tight">
              <span className="text-[19px] font-extrabold text-brand">{formatRupees(p.rent)}</span>
              <span className="text-[11px] font-semibold text-muted-foreground">per month</span>
            </div>
            {showVisit ? (
              <>
                {/* With a visit button, WhatsApp and Call shrink to icons so all three fit. */}
                <Button variant={openVisit ? "outline" : "primary"} size="lg" className="h-12 min-w-0 flex-1 px-2 max-[380px]:text-sm min-[380px]:px-3" onClick={bookVisit}>
                  {!openVisit && <CalendarPlus aria-hidden className="size-5 max-[380px]:hidden" />}
                  {visitButtonLabel(openVisit)}
                </Button>
                {canWa && (
                  <Button variant="whatsapp" size="icon-lg" aria-label="WhatsApp owner" className="shrink-0" loading={busy === "whatsapp"} onClick={() => connect("whatsapp")}>
                    {busy !== "whatsapp" && <WhatsAppIcon className="size-5" />}
                  </Button>
                )}
                {canCall && (
                  <Button variant="outline" size="icon-lg" aria-label="Call owner" className="shrink-0" loading={busy === "call"} onClick={() => connect("call")}>
                    {busy !== "call" && <Phone aria-hidden className="size-5" />}
                  </Button>
                )}
              </>
            ) : (
              <>
                {canWa && (
                  <Button variant="whatsapp" size="lg" className="h-12 min-w-0 flex-1 px-3" loading={busy === "whatsapp"} onClick={() => connect("whatsapp")}>
                    {busy !== "whatsapp" && <WhatsAppIcon className="size-5" />}
                    WhatsApp
                  </Button>
                )}
                {canCall && (
                  <Button variant={canWa ? "outline" : "primary"} size="lg" className="h-12 min-w-0 flex-1 px-3" loading={busy === "call"} onClick={() => connect("call")}>
                    {busy !== "call" && <Phone aria-hidden className="size-5" />}
                    Call
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </div>

      {reporting && <ReportDialog propertyId={p.id} onClose={() => setReporting(false)} />}
      {visitDialog === "book" && <BookVisitDialog p={p} onClose={() => setVisitDialog(null)} />}
      {visitDialog === "status" && openVisit && <VisitStatusDialog v={openVisit} p={p} onClose={() => setVisitDialog(null)} />}

      {contact && (
        <ContactSheet
          info={contact}
          canCall={canCall}
          canWhatsapp={canWa}
          onClose={() => setContact(null)}
          onSwitch={(c) => {
            setContact(null);
            void connect(c);
          }}
        />
      )}
    </div>
  );
}
