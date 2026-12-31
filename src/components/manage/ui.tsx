"use client";

import Link from "@/components/ui/link";
import { useLayoutEffect, useState } from "react";
import { ErrorCallout, PageHeader, Pill, field } from "@/components/admin/ui";
import type { AmenityCode, ElectricityCode, EndReason, FurnishingCode, GenderCode, Listing, PropertyTypeCode, Tenancy } from "@/lib/manage/models";
import { daysOverdue, mobileDigits, monthKey, monthStart, unpaidMonths } from "@/lib/manage/models";
import type { Dashboard, SpaceStatus, UnitView } from "@/lib/manage/views";
import { SIDE_ERROR_TEXT, useManage } from "./manage-context";
import { useBarTitle } from "./manage-shell";

const IN = new Intl.NumberFormat("en-IN");
export const rupees = (n: number) => `₹${IN.format(n)}`;
/** Short enough for a gauge: ₹950, ₹45K, ₹1.2L, ₹2.4Cr. */
export function rupeesShort(n: number | null): string {
  if (n == null) return "—";
  const cut = (v: number, unit: string) => `₹${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}${unit}`;
  return n >= 1e7 ? cut(n / 1e7, "Cr") : n >= 1e5 ? cut(n / 1e5, "L") : n >= 1e3 ? cut(n / 1e3, "K") : `₹${n}`;
}
export const dateIN = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
/** "202611" → "Nov 2026". */
export const monthShort = (key: string) => monthStart(key).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** Milliseconds ↔ the yyyy-mm-dd a date input uses, in the device's time zone. */
export const toDateInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fromDateInput = (v: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/** Every property as a dropdown option. */
export const buildingOptions = (d: Dashboard) => d.buildings.map((b) => [b.building.id, b.building.name] as const);

export const GENDER_LABEL: Record<GenderCode, string> = { MALE: "Male", FEMALE: "Female", ANYONE: "Anyone" };
export const FURNISHING_LABEL: Record<FurnishingCode, string> = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" };
export const AMENITY_LABEL: Record<AmenityCode, string> = { WIFI: "Wi-Fi", AC: "AC", PARKING: "Parking", ATTACHED_BATH: "Attached bathroom" };
export const ELECTRICITY_LABEL: Record<ElectricityCode, string> = { INCLUDED: "Included in rent", METERED: "Extra, as per meter", FIXED: "Fixed monthly" };
export const KIND_LABEL = { PG: "PG / hostel", FLATS: "Flats & rooms" } as const;

export const TYPE_LABEL: Record<PropertyTypeCode, string> = { PG_HOSTEL: "PG room", ROOM: "Room", FLAT: "Flat" };
export function sizeLabel(size: string): string {
  const n = size.split("_").pop();
  if (size.startsWith("SHARING_")) return n === "1" ? "Single (1 bed)" : `${n} sharing`;
  if (size.startsWith("BHK_")) return `${n} BHK`;
  return size === "RK_1" ? "1 RK" : size === "SINGLE_ROOM" ? "Single room" : size;
}
export const floorLabel = (floor: number) => (floor === 0 ? "Ground floor" : `Floor ${floor}`);

export const END_REASON_LABEL: Record<EndReason, string> = {
  NOTICE: "Served notice",
  MOVED_CITY: "Moved to another city",
  OTHER_PLACE: "Found another place",
  PRICE: "Rent too high",
  FACILITIES: "Unhappy with facilities",
  ASKED_TO_LEAVE: "Asked to leave",
  OTHER: "Other reason",
};

const SPACE: Record<SpaceStatus, { label: string; tone: "green" | "gray" | "blue" }> = {
  occupied: { label: "Occupied", tone: "green" },
  vacant: { label: "Vacant", tone: "gray" },
  toLet: { label: "To-Let online", tone: "blue" },
};
export const SpacePill = ({ status }: { status: SpaceStatus }) => <Pill tone={SPACE[status].tone}>{SPACE[status].label}</Pill>;

/** Where the room's listing stands on the marketplace. */
export function ListingPill({ listing }: { listing: Listing | null }) {
  if (!listing) return <Pill>Never listed</Pill>;
  if (listing.adminBlocked) return <Pill tone="red">Blocked by EasyStay</Pill>;
  const map = { ACTIVE: ["Online", "green"], EXPIRED: ["Expired", "amber"], RENTED: ["Offline · full", "gray"], PAUSED: ["Offline", "gray"] } as const;
  const [label, tone] = map[listing.status];
  return <Pill tone={tone}>{label}</Pill>;
}

/** Paid up, or how much is unpaid and how late. */
export function RentPill({ t, now }: { t: Tenancy; now: number }) {
  const unpaid = unpaidMonths(t, now);
  if (unpaid.length === 0) return <Pill tone="green">Paid up</Pill>;
  if (unpaid.length > 1) return <Pill tone="red">{unpaid.length} months unpaid</Pill>;
  const late = daysOverdue(t, unpaid[0], now);
  if (unpaid[0] !== monthKey(now) || late > 0) return <Pill tone="red">{monthShort(unpaid[0])} unpaid{late > 0 ? ` · ${late}d late` : ""}</Pill>;
  return <Pill tone="amber">{monthShort(unpaid[0])} due</Pill>;
}

export const phoneHref = (phone: string) => `tel:${phone.replace(/\s/g, "")}`;

/** "Sunrise PG, Room 101". */
export const RoomLink = ({ u }: { u: UnitView }) => (
  <Link href={`/manage/rooms/${u.unit.id}`} className="font-semibold">
    {u.building.name}, {u.unit.type === "FLAT" ? "Flat" : "Room"} {u.unit.number}
  </Link>
);

/** A table inside a card, in the admin console's style. A last column headed "Actions" holds the row's buttons, on the right. */
/**
 * For a table inside a `@container`: on a phone's width each row stacks (its first cell on a line of
 * its own, the rest flowing under it, the buttons at the end) instead of scrolling sideways. A cell
 * whose value means nothing without its heading says what it is there with `stackedLabel`.
 */
export const stackTable =
  "@max-[34rem]:block @max-[34rem]:[&_td]:p-0! @max-[34rem]:[&_td:empty]:hidden @max-[34rem]:[&_td:first-child]:basis-full @max-[34rem]:[&_tbody]:block @max-[34rem]:[&_thead]:sr-only @max-[34rem]:[&_tbody_tr]:flex @max-[34rem]:[&_tbody_tr]:flex-wrap @max-[34rem]:[&_tbody_tr]:items-center @max-[34rem]:[&_tbody_tr]:gap-x-3 @max-[34rem]:[&_tbody_tr]:gap-y-1.5 @max-[34rem]:[&_tbody_tr]:px-4 @max-[34rem]:[&_tbody_tr]:py-3";
export const stackedLabel = "text-muted-2 @[34rem]:hidden";

export const Table = ({ head, children, min = "40rem" }: { head: string[]; children: React.ReactNode; min?: string }) => (
  <div className="@container relative overflow-x-auto">
    <table className={`w-full text-left text-sm @[34rem]:min-w-(--table-min) ${stackTable}`} style={{ "--table-min": min } as React.CSSProperties}>
      <thead>
        <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
          {head.map((h, i) => (
            <th key={h || i} scope="col" className={`py-3 font-semibold ${i === 0 ? "pr-3 pl-5" : i === head.length - 1 ? "pr-5 pl-3" : "px-3"} ${h === "Actions" ? "text-right" : ""}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-ink/[0.07]">{children}</tbody>
    </table>
  </div>
);
/**
 * Whether the element given `ref` is at least `rem` wide inside, kept current as it resizes: for a
 * list that is a table where there is room and cards where there isn't, so only one of the two is
 * rendered (not both, with one hidden by CSS). Put `ref` on the list's own container; the width is
 * the one a container query on it would see. False (cards) until measured, which happens before
 * the first paint.
 */
export function useWide(rem: number): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    if (!el) return;
    const min = rem * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    const cs = getComputedStyle(el);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- measured before the first paint, so a wide screen never shows the cards first
    setWide(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) >= min);
    const watch = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= min));
    watch.observe(el);
    return () => watch.disconnect();
  }, [el, rem]);
  return [setEl, wide];
}

/**
 * A list that reads as a table where there is room and as cards where there isn't. Only the one
 * in use is built: rendering both and hiding one doubled the work on a phone, where it matters most.
 * `min` is the width in rem from which the table fits. Cards until measured, so a phone never
 * builds the table at all.
 */
export function TableOrCards({ min, table, cards }: { min: number; table: () => React.ReactNode; cards: () => React.ReactNode }) {
  const [box, wide] = useWide(min);
  return <div ref={box}>{wide ? table() : cards()}</div>;
}

export const td = (i: "first" | "mid" | "last" = "mid") => `py-3 align-top ${i === "first" ? "pr-3 pl-5" : i === "last" ? "pr-5 pl-3" : "px-3"}`;
/** The buttons of one table row, in its "Actions" cell. */
export const RowButtons = ({ children }: { children: React.ReactNode }) => <span className="flex flex-wrap items-center justify-end gap-1.5">{children}</span>;

export const Loading = () => (
  <div aria-busy className="space-y-4">
    {[0, 1, 2].map((i) => (
      <div key={i} className="admin-card h-28 animate-pulse rounded-2xl" />
    ))}
  </div>
);

/** A row of filters on the left and the page's actions on the right. */
export const Toolbar = ({ children }: { children: React.ReactNode }) => <div className="mb-4 flex flex-wrap items-center justify-between gap-3">{children}</div>;

/**
 * Every Manage page: its title in the top bar (on the page itself on phones), then the
 * owner's data once it has loaded.
 */
export function Screen({ title, description, children }: { title: string; description?: string; children: (d: Dashboard) => React.ReactNode }) {
  useBarTitle(title, description);
  const { data, error, sideErrors, retry } = useManage();
  return (
    <>
      <PageHeader className="md:hidden" title={title} description={description} />
      {/* The message is a full sentence in plain words (the context writes it). What was last loaded stays on screen under it. */}
      {error && <ErrorCallout onRetry={retry}>{error}{data ? " What you see below may be out of date." : ""}</ErrorCallout>}
      {/* A smaller list (requests, complaints, visits…) that stopped: the page still works, but that part is old or empty. */}
      {!error && sideErrors.length > 0 && <ErrorCallout onRetry={retry}>{sideErrors.map((s) => SIDE_ERROR_TEXT[s]).join(" ")}</ErrorCallout>}
      {data ? children(data) : !error && <Loading />}
    </>
  );
}

/** What is wrong with the field above it, said once the form has been checked. */
export const Problem = ({ children }: { children?: string }) => (children ? <span role="alert" className="mt-1 block text-xs font-semibold text-brand-dark">{children}</span> : null);

/** A whole-rupee amount typed with Indian digit grouping. */
export function RupeeField({ value, onChange, placeholder, id, invalid, autoFocus }: { value: number | null; onChange: (n: number | null) => void; placeholder?: string; id?: string; invalid?: boolean; autoFocus?: boolean }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-bold text-brand" aria-hidden>₹</span>
      <input
        id={id}
        inputMode="numeric"
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={value != null ? IN.format(value) : ""}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 8);
          onChange(digits === "" ? null : Number(digits));
        }}
        className={`${field} pl-7 font-semibold tabular-nums`}
      />
    </span>
  );
}

/**
 * A 10-digit Indian mobile number behind a fixed +91: only digits are kept, and a pasted or
 * autofilled "+91 98765 43210" or "09876543210" loses its prefix, not its last digits. `value` may
 * be a saved number in any format; `onChange` gives the ten (or fewer) digits typed so far.
 * `autoComplete="off"` is for someone else's number (a tenant's), so the browser doesn't offer the user's own.
 */
export function PhoneField({
  value,
  onChange,
  placeholder = "10 digits",
  id,
  invalid,
  autoFocus,
  required,
  autoComplete = "tel-national",
}: {
  value: string;
  onChange: (digits: string) => void;
  placeholder?: string;
  id?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  required?: boolean;
  autoComplete?: "tel-national" | "off";
}) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted-2" aria-hidden>+91</span>
      <input
        id={id}
        className={`${field} pl-11 tabular-nums`}
        type="tel"
        inputMode="numeric"
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required={required}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={mobileDigits(value)}
        onChange={(e) => onChange(mobileDigits(e.target.value))}
      />
    </span>
  );
}
