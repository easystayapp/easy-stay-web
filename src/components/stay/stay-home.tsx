"use client";

import { CalendarClock, Copy, DoorOpen, MapPin, Phone, Pin, Star, Utensils, Wifi } from "lucide-react";
import Link from "@/components/ui/link";
import { useEffect, useId, useRef, useState } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Avatar, ErrorNote } from "@/components/ui/primitives";
import { useToast } from "@/hooks/use-toast";
import { formatRupees } from "@/lib/domain/format";
import type { BoardNotice } from "@/lib/manage/community";
import { type HouseWifi, MEALS, MENU_DAYS, houseIsEmpty, menuDayOf, wifisFor } from "@/lib/manage/extras";
import { MAX_NOTICE_DAYS_AHEAD, monthLabel, moveOutDay, rentDueDay } from "@/lib/manage/models";
import { foodDayKey, foodDayStart, recentFoodDays } from "@/lib/stay/food";
import type { StayRepo } from "@/lib/stay/repo";
import { type MyStay, nextToPay, stayEnded, stayPending, totalDue, unpaidCount } from "@/lib/stay/stay";
import { Fact, InfoNote, Panel, SectionTitle, dateLabel, ordinal } from "./parts";
import { StayComplaints } from "./stay-complaints";
import { DatePicker } from "@/components/ui/date-picker";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";

const DAY_LABEL: Record<string, string> = { MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday" };
const DAY_SHORT: Record<string, string> = { MON: "Mon", TUE: "Tue", WED: "Wed", THU: "Thu", FRI: "Fri", SAT: "Sat", SUN: "Sun" };
const floorName = (floor: number) => (floor === 0 ? "Ground floor" : `Floor ${floor}`);
const MEAL_LABEL: Record<string, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Snacks", DINNER: "Dinner" };

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
const digits = (phone: string) => phone.replace(/\D/g, "");
/** wa.me wants the country code: a bare 10-digit number is an Indian mobile. */
const whatsappLink = (phone: string) => `https://wa.me/${digits(phone).length === 10 ? `91${digits(phone)}` : digits(phone)}`;
const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The Stay tab: the room, what is due, the owner's notices, house info, food, complaints and the move-out notice. */
export function StayHome({ stay, repo, uid, now }: { stay: MyStay; repo: StayRepo; uid: string; now: number }) {
  const t = stay.tenancy;
  const ended = stayEnded(stay);
  const due = ended ? 0 : totalDue(stay, now);
  const owed = ended ? 0 : unpaidCount(stay, now);
  const toPay = ended ? null : nextToPay(stay, now);

  return (
    <div className="flex flex-col gap-5">
      <Panel tone="blush" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-extrabold tracking-wide text-brand-dark uppercase">{ended ? "Your last stay" : "You live at"}</span>
          <span className="text-[22px] leading-tight font-extrabold tracking-tight">{stay.placeName || "Your stay"}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-muted-2">
            {stay.spaceName && (
              <span className="inline-flex items-center gap-1.5">
                <DoorOpen aria-hidden className="size-4 text-brand" /> {stay.spaceName}
              </span>
            )}
            {stay.area && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin aria-hidden className="size-4 text-brand" /> {stay.area}
              </span>
            )}
          </span>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-4">
          <Fact label="Rent" value={`${formatRupees(t.rent)} / month`} />
          {!ended && <Fact label="Rent due on" value={`${ordinal(rentDueDay(t))} of every month`} />}
          {t.deposit > 0 && <Fact label="Deposit" value={formatRupees(t.deposit)} />}
          <Fact label="Living here since" value={dateLabel(t.joinedAt)} />
          {t.leftAt !== null && <Fact label="Moved out on" value={dateLabel(t.leftAt)} />}
        </div>
      </Panel>

      {ended && (
        <Panel tone="soft">
          <p className="text-[13px] leading-relaxed font-medium text-muted-2">
            Your owner recorded your move-out, so this stay is closed. Your payments and deposit record stay here for you.
          </p>
        </Panel>
      )}

      {toPay && due > 0 && (
        <Link href="/my-stay/rent" className="flex items-center justify-between gap-3 rounded-[20px] bg-warn-bg px-[18px] py-4 text-warn hover:text-warn hover:opacity-90">
          <span className="flex flex-col">
            <span className="text-[15px] font-extrabold">{formatRupees(due)} due</span>
            <span className="text-xs font-semibold">
              {owed > 1 ? `Rent for ${owed} months, from ${monthLabel(toPay)}` : `Rent for ${monthLabel(toPay)}`}
              {stay.upiId ? ". Pay by UPI or tell your owner you paid." : ". Pay your owner the usual way."}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-white px-3.5 py-2 text-[13px] font-extrabold text-ink">{stay.upiId ? "Pay rent" : "See rent"}</span>
        </Link>
      )}

      {!ended && <Board stay={stay} repo={repo} />}

      <OwnerCard stay={stay} />

      {!ended && <HouseBox stay={stay} />}

      {stay.servesFood && !ended && <Food stay={stay} now={now} />}

      <StayComplaints stay={stay} repo={repo} uid={uid} now={now} />

      {!ended && <MoveOut stay={stay} repo={repo} now={now} />}

      {stay.listingIds.length > 0 && (
        <Panel className="flex items-center gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blush text-brand">
            <Star aria-hidden className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[15px] font-extrabold">Rate your stay</span>
            <span className="text-xs leading-relaxed font-medium text-muted-foreground">
              Tell people looking for a place how it is to live here: cleanliness, food, safety. It shows as a verified tenant’s rating.
            </span>
          </span>
          <ButtonLink href={`/properties/${stay.listingIds[0]}/rate`} size="sm" variant="outline">
            Rate
          </ButtonLink>
        </Panel>
      )}
    </div>
  );
}

/** What the owner posted for the building ("Water cut tomorrow 10–2"), pinned first. */
function Board({ stay, repo }: { stay: MyStay; repo: StayRepo }) {
  const [notices, setNotices] = useState<BoardNotice[]>([]);
  const buildingId = stay.tenancy.buildingId;
  useEffect(() => repo.observeBoard(buildingId, setNotices), [repo, buildingId]);
  if (notices.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>Notices from your owner</SectionTitle>
      <div className="flex flex-col gap-2.5">
        {notices.map((n) => (
          <Panel key={n.id} tone={n.pinned ? "blush" : "plain"} className="flex flex-col gap-1.5">
            {n.pinned && (
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold tracking-wide text-brand-dark uppercase">
                <Pin aria-hidden className="size-3" /> Pinned
              </span>
            )}
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{n.text}</p>
            <span className="text-xs font-medium text-muted-foreground">Posted {dateLabel(n.createdAt)}</span>
          </Panel>
        ))}
      </div>
    </section>
  );
}

function OwnerCard({ stay }: { stay: MyStay }) {
  const name = stay.ownerName || "Your owner";
  return (
    <Panel className="flex flex-col gap-3.5">
      <div className="flex items-center gap-3">
        <Avatar name={name} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[15px] font-extrabold">{name}</span>
          <span className="text-xs font-semibold text-muted-foreground">Owner</span>
        </span>
      </div>
      {stay.ownerPhone && (
        <div className="grid grid-cols-2 gap-2.5">
          <a href={`tel:${stay.ownerPhone.replace(/[^\d+]/g, "")}`} className={buttonClass("neutral", "sm")}>
            <Phone aria-hidden /> Call
          </a>
          <a href={whatsappLink(stay.ownerPhone)} target="_blank" rel="noopener noreferrer" className={buttonClass("whatsapp", "sm")}>
            <WhatsAppIcon /> WhatsApp
          </a>
        </div>
      )}
    </Panel>
  );
}

/** Wi-Fi, gate time, rules and important numbers, as the owner filled them in. Hidden while empty. */
function HouseBox({ stay }: { stay: MyStay }) {
  const toast = useToast();
  const h = stay.house;
  if (houseIsEmpty(h)) return null;
  const wifis = wifisFor(h.wifis, stay.floor);
  // Floor names only matter once the owner set networks by floor.
  const byFloor = h.wifis.some((w) => w.floor !== null);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast("Couldn’t copy. Select the text and copy it yourself.", "error");
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>House info</SectionTitle>
      <Panel className="flex flex-col gap-4">
        {wifis.length === 1 && !byFloor && <WifiRow wifi={wifis[0]} copy={copy} />}
        {(wifis.length > 1 || byFloor) && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Wi-Fi</span>
            {wifis.map((w, i) => {
              const mine = w.floor !== null && w.floor === stay.floor;
              return (
                <div key={i} className={`rounded-xl px-3.5 py-3 ${mine ? "bg-blush" : "bg-surface"}`}>
                  <WifiRow wifi={w} copy={copy} label={`${w.floor === null ? "All floors" : floorName(w.floor)}${mine ? " · your floor" : ""}`} />
                </div>
              );
            })}
          </div>
        )}
        {h.gateTime && (
          <div className="flex items-start gap-3">
            <CalendarClock aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
            <span className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground">Gate closes</span>
              <span className="text-sm font-bold">{h.gateTime}</span>
            </span>
          </div>
        )}
        {h.rules && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">House rules</span>
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{h.rules}</p>
          </div>
        )}
        {h.contacts.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Important numbers</span>
            {h.contacts.map((c) => (
              <a key={`${c.label}-${c.phone}`} href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-2.5 text-ink hover:bg-line-3 hover:text-ink">
                <span className="min-w-0 truncate text-sm font-bold">{c.label}</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold text-brand-dark">
                  <Phone aria-hidden className="size-3.5" /> {c.phone}
                </span>
              </a>
            ))}
          </div>
        )}
      </Panel>
    </section>
  );
}

/** One network: its name and password, with a Copy button for the password. */
function WifiRow({ wifi, label, copy }: { wifi: HouseWifi; label?: string; copy: (text: string, what: string) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Wifi aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {label && <span className="text-xs font-semibold text-muted-foreground">{label}</span>}
        {wifi.name && <span className="text-sm font-bold break-all">{wifi.name}</span>}
        {wifi.password && (
          <span className="flex items-center gap-2.5 text-[13px] text-muted-2">
            <span className="min-w-0 break-all">
              Password: <span className="font-bold text-ink select-all">{wifi.password}</span>
            </span>
            <button
              type="button"
              aria-label={wifi.name ? `Copy the password of ${wifi.name}` : "Copy the Wi-Fi password"}
              onClick={() => copy(wifi.password, wifi.name ? `${wifi.name} password` : "Wi-Fi password")}
              className="inline-flex shrink-0 items-center gap-1 text-[13px] font-bold text-brand-dark hover:text-ink"
            >
              <Copy aria-hidden className="size-3.5" /> Copy
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/** Today's meals with their times and the photos the owner added, the last week's photos, and the weekly menu. */
function Food({ stay, now }: { stay: MyStay; now: number }) {
  const today = menuDayOf(now);
  const todayKey = foodDayKey(now);
  const meals = stay.foodMenu[today] ?? {};
  const photosToday = stay.foodPhotos[todayKey] ?? {};
  const servedToday = MEALS.filter((m) => meals[m] || photosToday[m]);
  const earlier = recentFoodDays(stay.foodPhotos, now).filter((d) => d !== todayKey);
  const hasWeek = MENU_DAYS.some((d) => Object.keys(stay.foodMenu[d] ?? {}).length > 0);

  return (
    <>
      <section className="flex flex-col gap-3">
        <SectionTitle>Food today</SectionTitle>
        <Panel className="flex flex-col gap-3.5">
          {servedToday.length === 0 ? (
            <p className="flex items-center gap-2.5 text-[13px] font-medium text-muted-2">
              <Utensils aria-hidden className="size-4 shrink-0 text-brand" /> Your owner hasn’t added {DAY_LABEL[today]}’s menu yet.
            </p>
          ) : (
            servedToday.map((m) => (
              <div key={m} className="flex items-start gap-3">
                {photosToday[m] ? (
                  <a href={photosToday[m]} target="_blank" rel="noreferrer" className="block shrink-0 overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a remote photo from the owner's upload folder */}
                    <img src={photosToday[m]} alt={`Today’s ${MEAL_LABEL[m].toLowerCase()}`} className="size-16 object-cover" loading="lazy" />
                  </a>
                ) : (
                  <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-surface text-muted-foreground">
                    <Utensils aria-hidden className="size-5" />
                  </span>
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-extrabold">{MEAL_LABEL[m]}</span>
                    {meals[m]?.time && <span className="text-xs font-semibold text-muted-foreground">{meals[m].time}</span>}
                  </span>
                  <span className="text-[13px] leading-relaxed text-muted-2">{meals[m]?.items || "Photo added by your owner"}</span>
                </span>
              </div>
            ))
          )}

          {earlier.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-line pt-3.5">
              <span className="text-xs font-semibold text-muted-foreground">Earlier this week</span>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {earlier.flatMap((day) =>
                  MEALS.filter((m) => stay.foodPhotos[day][m]).map((m) => {
                    const when = new Date(foodDayStart(day)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
                    return (
                      <a key={`${day}-${m}`} href={stay.foodPhotos[day][m]} target="_blank" rel="noreferrer" className="flex w-24 shrink-0 flex-col gap-1 text-ink hover:text-ink">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a remote photo from the owner's upload folder */}
                        <img src={stay.foodPhotos[day][m]} alt={`${MEAL_LABEL[m]} on ${when}`} className="size-24 rounded-xl border border-line object-cover" loading="lazy" />
                        <span className="text-[11px] leading-tight font-bold">{MEAL_LABEL[m]}</span>
                        <span className="text-[11px] leading-tight font-medium text-muted-foreground">{when}</span>
                      </a>
                    );
                  }),
                )}
              </div>
            </div>
          )}
        </Panel>
      </section>
      {hasWeek && <WeeklyMenu menu={stay.foodMenu} today={today} />}
    </>
  );
}

/**
 * The week's menu as the app shows it: Mon to Sun chips, today picked first, and the picked day's
 * meals in order, each with its time.
 */
function WeeklyMenu({ menu, today }: { menu: MyStay["foodMenu"]; today: string }) {
  const [day, setDay] = useState(today);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const meals = MEALS.filter((m) => menu[day]?.[m]);

  /** Arrow keys, Home and End move between days, as in any tab list. */
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = MENU_DAYS.length;
    const to = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setDay(MENU_DAYS[to]);
    tabs.current[to]?.focus();
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle id={`${id}-title`}>Weekly menu</SectionTitle>
      <div role="tablist" aria-labelledby={`${id}-title`} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
        {MENU_DAYS.map((d, i) => {
          const on = d === day;
          return (
            <button
              key={d}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-${d}`}
              aria-selected={on}
              aria-controls={`${id}-panel`}
              aria-label={d === today ? `${DAY_LABEL[d]}, today` : DAY_LABEL[d]}
              tabIndex={on ? 0 : -1}
              onClick={() => setDay(d)}
              onKeyDown={(e) => onKey(e, i)}
              className={`relative inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${on ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:border-input"}`}
            >
              {DAY_SHORT[d]}
              {d === today && <span aria-hidden className={`size-1.5 rounded-full ${on ? "bg-white" : "bg-brand"}`} />}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${day}`} className="rounded-2xl bg-surface-2 p-3.5">
        {meals.length === 0 ? (
          <p className="text-[13px] font-medium text-muted-foreground">No meals listed for this day.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {meals.map((m) => (
              <div key={m} className="flex items-start gap-2.5">
                <span className="w-[82px] shrink-0 text-[13px] font-bold">{MEAL_LABEL[m]}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[13px] leading-[1.4] font-medium break-words text-muted-2">{menu[day][m].items}</span>
                  {menu[day][m].time && <span className="text-[11px] font-semibold text-muted-foreground">{menu[day][m].time}</span>}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** The tenant's move-out notice: pick the day, the owner confirms it; withdraw while it isn't confirmed. */
function MoveOut({ stay, repo, now }: { stay: MyStay; repo: StayRepo; now: number }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  // Kept on this device until the connection is back: said once, with the form put away.
  const [pending, setPending] = useState<string | null>(null);
  const t = stay.tenancy;
  const notice = t.notice;

  const today = new Date(now);
  const min = isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime());
  const max = isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + MAX_NOTICE_DAYS_AHEAD).getTime());

  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    const [y, m, d] = day.split("-").map((x) => parseInt(x, 10));
    const date = y && m && d ? moveOutDay(new Date(y, m - 1, d), now) : null;
    if (date === null) {
      setError("Choose a move-out date from tomorrow up to 90 days ahead.");
      return;
    }
    setBusy(true);
    setError(null);
    setPending(null);
    try {
      await repo.giveNotice(t.id, date);
      toast("Notice sent. Your owner will confirm the date.");
      setAsking(false);
    } catch (err) {
      if (stayPending(err)) {
        setPending(err.message);
        setAsking(false);
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    setPending(null);
    try {
      await repo.withdrawNotice(t.id);
      setWithdrawing(false);
      toast("Notice withdrawn.");
    } catch (err) {
      if (stayPending(err)) {
        setPending(err.message);
        setWithdrawing(false);
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>Moving out</SectionTitle>
      {pending && <InfoNote>{pending}</InfoNote>}
      {notice ? (
        <Panel tone="soft" className="flex flex-col gap-2.5">
          <span className="text-[15px] font-extrabold">Moving out on {dateLabel(notice.date)}</span>
          <p className="text-[13px] leading-relaxed font-medium text-muted-2">
            {notice.confirmed
              ? notice.byTenant
                ? "Your owner confirmed this date. To change it, talk to your owner."
                : "Your owner set this date. To change it, talk to your owner."
              : "Sent to your owner. Waiting for them to confirm the date."}
          </p>
          {error && !asking && <ErrorNote>{error}</ErrorNote>}
          {notice.byTenant &&
            !notice.confirmed &&
            (withdrawing ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold">Withdraw this notice? Your owner is told.</span>
                <Button size="sm" variant="neutral" loading={busy} onClick={withdraw}>
                  Yes, withdraw
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setWithdrawing(false)}>
                  Keep it
                </Button>
              </span>
            ) : (
              <span className="flex flex-wrap gap-2">
                {/* A new date replaces the one waiting for the owner, as in the app. */}
                <Button variant="neutral" size="sm" onClick={() => setAsking(true)}>
                  Change date
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setWithdrawing(true)}>
                  Withdraw notice
                </Button>
              </span>
            ))}
        </Panel>
      ) : (
        <Panel className="flex items-center justify-between gap-3.5">
          <span className="text-[13px] leading-relaxed font-medium text-muted-2">Planning to leave? Give your owner notice with the date, so the deposit and the room are sorted in time.</span>
          <Button variant="neutral" size="sm" onClick={() => setAsking(true)}>
            Give notice
          </Button>
        </Panel>
      )}

      {asking && (
        <AppDialog open onClose={() => setAsking(false)} title="Give move-out notice" description="Your owner is told and confirms the date. You can withdraw it until they do.">
          <form onSubmit={give} className="mt-4 flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="move-out-day">Last day here</Label>
              <DatePicker id="move-out-day" min={min} max={max} value={day} required className="h-[50px] w-full rounded-[14px] border-[1.5px] border-input bg-white px-3.5 text-base md:text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 outline-none" onChange={setDay} />
              <span className="text-xs font-medium text-muted-foreground">From tomorrow up to {MAX_NOTICE_DAYS_AHEAD} days ahead.</span>
            </div>
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
              <Button type="submit" className="sm:flex-1" loading={busy}>
                Send notice to owner
              </Button>
              <Button type="button" variant="neutral" className="sm:flex-1" disabled={busy} onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </AppDialog>
      )}
    </section>
  );
}
