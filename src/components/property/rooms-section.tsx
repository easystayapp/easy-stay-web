import Link from "next/link";
import { cx } from "@/lib/client/cx";
import { SHARING_LABEL } from "@/lib/domain/catalog";
import { formatRupees } from "@/lib/domain/format";
import { listingPath } from "@/lib/domain/slug";
import type { PropertyFloor, PropertyRoom } from "@/types/api";

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const floorName = (f: number) => (f === 0 ? "Ground floor" : f < 0 ? "Basement" : `${ordinal(f)} floor`);

const STATUS_TEXT: Record<PropertyRoom["status"], string> = { available: "Available", full: "Full", closed: "Not available" };
const bedsFree = (n: number) => `${n} ${n === 1 ? "bed" : "beds"} free`;

function Room({ r, current }: { r: PropertyRoom; current: boolean }) {
  const open = r.status === "available" && !!r.id;
  const body = (
    <>
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="truncate text-[15px] font-bold">{r.name}</span>
        <span className="truncate text-[13px] text-muted-foreground">
          {open && r.sharing && r.rent != null ? `${SHARING_LABEL[r.sharing]} · ${formatRupees(r.rent)}/month` : r.status === "full" ? "Every bed is taken" : "Not open for booking"}
        </span>
      </span>
      <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-none font-bold", open ? "bg-emerald-50 text-emerald-700" : "bg-line-3 text-muted-foreground")}>
        {current ? "Viewing" : open && r.availableBeds ? bedsFree(r.availableBeds) : STATUS_TEXT[r.status]}
      </span>
    </>
  );
  const box = "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3";
  if (!open || !r.id) return <div className={cx(box, "border-line-3 bg-surface text-muted-foreground")}>{body}</div>;
  return (
    <Link
      href={listingPath({ id: r.id, slug: r.slug })}
      aria-current={current ? "page" : undefined}
      className={cx(box, "text-ink no-underline hover:text-ink", current ? "border-brand bg-blush" : "border-line bg-white hover:border-brand")}
    >
      {body}
    </Link>
  );
}

/**
 * The rooms of the property, floor by floor: which are open (each opens its own page, with its
 * rent and contact) and which are full. `currentId` is the room this page is about.
 */
export function RoomsSection({ floors, currentId, noun = "Rooms" }: { floors: PropertyFloor[]; currentId: string; noun?: string }) {
  const rooms = floors.flatMap((f) => f.rooms);
  if (rooms.length === 0) return null;
  const free = rooms.filter((r) => r.status === "available").length;
  return (
    <section aria-labelledby="rooms-heading" className="flex flex-col gap-4 rounded-[22px] border border-line bg-white p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="rooms-heading" className="text-lg font-extrabold">{noun} in this property</h2>
        <span className="text-[13px] font-semibold text-muted-foreground">
          {free} of {rooms.length} available
        </span>
      </div>
      {floors.map((f) => (
        <div key={f.floor ?? "all"} className="flex flex-col gap-2">
          {f.floor !== null && <h3 className="text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{floorName(f.floor)}</h3>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {f.rooms.map((r) => (
              <li key={`${r.name}-${r.id ?? ""}`}>
                <Room r={r} current={r.id === currentId} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
