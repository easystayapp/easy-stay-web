/**
 * My Stay in Firestore, through the client SDK under the shared security rules: the path the app
 * uses, so both follow one rulebook. Ports of the app's `firebase_stay_repository.dart`, the
 * tenant's half of `firebase_complaint_repository.dart` and its inbox (`lib/data/inbox.dart`).
 *
 * Linking and "I've paid" are done by the Worker (it checks the code, the UTR and the screenshot,
 * and writes what the rules refuse to everyone else). It takes the Firestore instance, so the same
 * code runs in the browser and, in tests, against the emulator with the real rules.
 */
import { type Firestore, type Unsubscribe, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import {
  type BoardNotice,
  COMPLAINT_CATEGORIES,
  type Complaint,
  type ComplaintCategory,
  type ComplaintMessage,
  MAX_COMPLAINT_TEXT,
  boardNoticeFromFirestore,
  complaintFromFirestore,
  complaintMessageFromFirestore,
  complaintsNewestFirst,
  liveBoard,
  replyValid,
} from "@/lib/manage/community";
import { EMPTY_HOUSE, type HouseInfo, type RentMonth, houseInfoFromFirestore, rentMonthFromFirestore } from "@/lib/manage/extras";
import { COLLECTIONS, type Doc, buildingFromFirestore, int, map, str, tenancyOrNull, unitFromFirestore } from "@/lib/manage/mappers";
import { type Building, type Tenancy, type Unit, spaceTitle } from "@/lib/manage/models";
import { type MeterReading, meterId, meterReadingFromFirestore } from "@/lib/manage/premium";
import { WorkerError } from "@/lib/manage/repo";
import { foodPhotosFromFirestore } from "./food";
import { type InboxNotice, MAX_COMPLAINT_PHOTOS, type MyStay, StayError, type StayPreview, UTR_PATTERN, canReopen, stayEnded, stayErrorFor } from "./stay";

export interface StayRepoDeps {
  db: Firestore;
  uid: () => string | null;
  now: () => number;
  /** Asks the Worker to do something and waits for its answer. Throws WorkerError. */
  call: (type: string, payload?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** Tells the Worker what changed, after the write succeeded, so the other side hears it. Never awaited. */
  event: (e: { type: "complaint"; id: string }) => void;
}

/** How many notifications the list keeps, as in the app. */
export const INBOX_LIMIT = 50;

const NETWORK_CODES = new Set(["unavailable", "network-request-failed", "deadline-exceeded"]);

/**
 * Firestore's refusals and timeouts as something to tell the tenant. A read that gets no answer in
 * time failed. A `write` that gets none is pending: Firestore keeps it queued in this tab and sends
 * it when the connection is back, so sending it again would make a second complaint or reply.
 */
export async function network<T>(work: Promise<T>, write = false): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new StayError(write ? "pending" : "network")), 20_000);
      }),
    ]);
  } catch (e) {
    const code = (e as { code?: string }).code?.replace(/^firestore\//, "");
    if (code && NETWORK_CODES.has(code)) throw new StayError("network");
    if (code === "permission-denied") throw new StayError("notFound", "EasyStay refused this. Your stay may have ended or been unlinked.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export type StayRepo = ReturnType<typeof createStayRepo>;

export function createStayRepo({ db, uid, now, call, event }: StayRepoDeps) {
  const ref = (name: keyof typeof COLLECTIONS, id: string) => doc(db, COLLECTIONS[name], id);
  const newId = () => doc(collection(db, COLLECTIONS.complaints)).id;

  function me(): string {
    const id = uid();
    if (!id) throw new StayError("loginRequired");
    return id;
  }

  async function worker(type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    try {
      return await call(type, payload);
    } catch (e) {
      if (e instanceof WorkerError) throw stayErrorFor(e.code);
      throw e;
    }
  }

  // ───────────── The stay ─────────────

  /**
   * The signed-in person's stay, kept current: null while they aren't linked (or the owner removed
   * the link, or deleted the record). users/{uid}.activeTenancyId and stayOwner are the Worker's.
   */
  function observeStay(userId: string, onData: (stay: MyStay | null) => void): Unsubscribe {
    let stopStay: Unsubscribe = () => {};
    let key: string | null | undefined;
    const stopUser = onSnapshot(
      ref("users", userId),
      (snap) => {
        const d = snap.data() ?? {};
        const id = typeof d.activeTenancyId === "string" && d.activeTenancyId !== "" ? d.activeTenancyId : null;
        const owner = map(d.stayOwner);
        const next = id === null ? null : `${id}|${str(owner.name)}|${str(owner.phone)}`;
        if (next === key) return;
        key = next;
        stopStay();
        stopStay = () => {};
        if (id === null) onData(null);
        else stopStay = watchStay(userId, id, { name: str(owner.name), phone: str(owner.phone) || null }, onData);
      },
      () => onData(null),
    );
    return () => {
      stopUser();
      stopStay();
    };
  }

  function watchStay(userId: string, id: string, owner: { name: string; phone: string | null }, onData: (stay: MyStay | null) => void): Unsubscribe {
    let closed = false;
    let tenancy: Tenancy | null = null;
    let months: RentMonth[] = [];
    let upiId: string | null = null;
    let house: HouseInfo = EMPTY_HOUSE;
    let building: Building | null = null;
    let foodPhotos: MyStay["foodPhotos"] = {};
    let unit: Unit | null = null;
    let listingIds: string[] = [];
    // The place's name, the room's and the UPI ID are waited for, so the page doesn't jump.
    const loaded = { building: false, unit: false, payment: false };
    let placeKey = "";
    let stopPlace: Unsubscribe = () => {};

    const emit = () => {
      if (closed || !tenancy || !loaded.building || !loaded.unit || !loaded.payment) return;
      onData({
        tenancy,
        placeName: building?.name ?? "",
        area: (building?.location.locality ?? "").split(" (")[0],
        spaceName: unit ? spaceTitle(unit, tenancy.bed) : "",
        floor: unit?.floor ?? null,
        ownerName: owner.name,
        ownerPhone: owner.phone,
        upiId: upiId && upiId !== "" ? upiId : null,
        rentMonths: Object.fromEntries(months.map((m) => [m.month, m])),
        listingIds: [...(unit?.listingId ? [unit.listingId] : []), ...listingIds.filter((x) => x !== unit?.listingId)],
        foodMenu: building?.food ? building.foodMenu : {},
        servesFood: building?.food ?? false,
        foodPhotos: building?.food ? foodPhotos : {},
        hasCaretaker: Object.keys(building?.caretakers ?? {}).length > 0,
        caretakers: building?.caretakers ?? {},
        house,
        location: building?.location ?? null,
      });
    };

    /** The building, its UPI ID and house info live; the room and the place's listings once. */
    function watchPlace(t: Tenancy): Unsubscribe {
      loaded.building = loaded.unit = loaded.payment = false;
      const stops = [
        onSnapshot(
          ref("buildings", t.buildingId),
          (s) => {
            const d = s.data();
            building = d ? buildingFromFirestore(s.id, d) : null;
            foodPhotos = foodPhotosFromFirestore(d?.foodPhotos);
            loaded.building = true;
            emit();
          },
          () => {
            loaded.building = true;
            emit();
          },
        ),
        onSnapshot(
          doc(db, COLLECTIONS.buildings, t.buildingId, "private", "payment"),
          (s) => {
            upiId = typeof s.data()?.upiId === "string" ? (s.data()!.upiId as string) : null;
            loaded.payment = true;
            emit();
          },
          () => {
            upiId = null;
            loaded.payment = true;
            emit();
          },
        ),
        // Readable only during the stay (the rules check the tenancy hasn't ended).
        onSnapshot(
          doc(db, COLLECTIONS.buildings, t.buildingId, "private", "house"),
          (s) => {
            house = houseInfoFromFirestore(s.data());
            emit();
          },
          () => {
            house = EMPTY_HOUSE;
            emit();
          },
        ),
      ];
      void getDoc(ref("units", t.unitId))
        .then((s) => {
          const d = s.data();
          unit = d ? unitFromFirestore(s.id, d) : null;
        })
        .catch(() => {
          unit = null;
        })
        .finally(() => {
          loaded.unit = true;
          emit();
        });
      // The rules let a linked tenant read the rooms of their building (to rate one of its listings).
      void getDocs(query(collection(db, COLLECTIONS.units), where("buildingId", "==", t.buildingId)))
        .then((s) => {
          listingIds = s.docs.flatMap((x) => unitFromFirestore(x.id, x.data())?.listingId ?? []);
          emit();
        })
        .catch(() => {});
      return () => stops.forEach((stop) => stop());
    }

    const stopTenancy = onSnapshot(
      ref("tenancies", id),
      (s) => {
        const d = s.data();
        // Deleted by the owner, or a record with no dates at all (it can't say which months are due).
        const read = d ? tenancyOrNull(s.id, d) : null;
        if (!read) {
          tenancy = null;
          if (!closed) onData(null);
          return;
        }
        tenancy = read;
        const place = `${tenancy.buildingId}|${tenancy.unitId}`;
        if (place !== placeKey) {
          placeKey = place;
          stopPlace();
          stopPlace = watchPlace(tenancy);
        }
        emit();
      },
      // e.g. the owner removed the link: the rules no longer let us read it. Stop the place's
      // listeners too, or the next change to the building would emit the old stay again.
      () => {
        tenancy = null;
        stopPlace();
        stopPlace = () => {};
        placeKey = "";
        if (!closed) onData(null);
      },
    );
    const stopMonths = onSnapshot(
      query(collection(db, COLLECTIONS.rentMonths), where("tenantUid", "==", userId), where("tenancyId", "==", id)),
      (s) => {
        months = s.docs.flatMap((x) => rentMonthFromFirestore(x.id, x.data()) ?? []);
        emit();
      },
      () => {},
    );
    return () => {
      closed = true;
      stopTenancy();
      stopMonths();
      stopPlace();
    };
  }

  /** What the code leads to, before linking. Each try counts against the Worker's allowance. */
  async function checkInvite(code: string): Promise<StayPreview> {
    me();
    if (!/^\d{6}$/.test(code)) throw new StayError("inviteInvalid");
    const r = await worker("invite_check", { id: code });
    return {
      code,
      placeName: str(r.placeName),
      area: str(r.area),
      spaceName: str(r.spaceName),
      rent: int(r.rent) ?? 0,
      deposit: int(r.deposit) ?? 0,
      joinedAt: int(r.joinedAt) ?? 0,
      ownerName: str(r.ownerName),
    };
  }

  /** Links the account to the stay; the Worker writes the link and tells the owner. */
  async function acceptInvite(code: string): Promise<void> {
    me();
    if (!/^\d{6}$/.test(code)) throw new StayError("inviteInvalid");
    await worker("invite_redeem", { id: code });
  }

  // ───────────── Rent ─────────────

  /**
   * "I've paid" for `month`: the 12-digit UTR, a screenshot already uploaded to the tenant's own
   * payments folder (`proof`, its link), or both. The Worker checks them and tells the owner.
   */
  async function reportPaid(tenancyId: string, month: string, { utr, proof }: { utr?: string | null; proof?: string | null }): Promise<void> {
    me();
    const code = utr && utr.trim() !== "" ? utr.trim() : null;
    const shot = proof && proof !== "" ? proof : null;
    if ((code === null && shot === null) || (code !== null && !UTR_PATTERN.test(code))) throw new StayError("invalidUtr");
    await worker("rent_sent", { id: `${tenancyId}_${month}`, ...(code ? { utr: code } : {}), ...(shot ? { proof: shot } : {}) });
  }

  /** The reading behind the tenant's electricity share for `month`; null when there is none they may see. */
  async function meterReading(unitId: string, month: string): Promise<MeterReading | null> {
    try {
      const s = await network(getDoc(ref("meterReadings", meterId(unitId, month))));
      const d = s.data();
      return d ? meterReadingFromFirestore(d) : null;
    } catch {
      return null;
    }
  }

  // ───────────── Move-out notice ─────────────

  /** `date`: midnight of the day they leave (tomorrow up to 90 days ahead). The owner confirms it. */
  async function giveNotice(tenancyId: string, date: number): Promise<void> {
    me();
    await worker("stay_notice", { id: tenancyId, date: String(date) });
  }
  async function withdrawNotice(tenancyId: string): Promise<void> {
    me();
    await worker("stay_notice_withdraw", { id: tenancyId });
  }

  // ───────────── Complaints ─────────────

  /** The tenant's own complaints, newest change first. */
  function observeMyComplaints(userId: string, onData: (all: Complaint[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      query(collection(db, COLLECTIONS.complaints), where("raisedBy", "==", userId)),
      (s) => onData(complaintsNewestFirst(s.docs.flatMap((x) => complaintFromFirestore(x.id, x.data()) ?? []))),
      onError,
    );
  }

  /** A complaint's thread, oldest first. */
  function observeMessages(complaintId: string, onData: (all: ComplaintMessage[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      collection(db, COLLECTIONS.complaints, complaintId, "messages"),
      (s) => onData(s.docs.map((x) => complaintMessageFromFirestore(x.id, x.data())).sort((a, b) => a.at - b.at)),
      onError,
    );
  }

  /**
   * Raises a complaint about the stay. `aboutCaretaker`: about the place's caretaker, seen and
   * answered by the owner only (its category is Other); offered only where the place has one.
   * `photos` are links already uploaded to the tenant's own complaints folder. `id` (from `newId()`,
   * kept by the form while it shows this complaint) makes raising it again the same complaint, not
   * a second one.
   */
  async function raiseComplaint(stay: MyStay, input: { category: ComplaintCategory; text: string; photos: string[]; aboutCaretaker?: boolean }, id: string = newId()): Promise<string> {
    const who = me();
    const body = input.text.trim();
    const aboutCaretaker = input.aboutCaretaker === true;
    if (body === "" || body.length > MAX_COMPLAINT_TEXT) throw new StayError("invalid", "Describe the problem in up to 1,000 characters.");
    if (input.photos.length > MAX_COMPLAINT_PHOTOS) throw new StayError("invalid", "Add up to 3 photos.");
    if (!COMPLAINT_CATEGORIES.includes(input.category)) throw new StayError("invalid");
    if (stayEnded(stay)) throw new StayError("notFound", "Your stay here has ended, so a new complaint can't be raised.");
    if (aboutCaretaker && !stay.hasCaretaker) throw new StayError("invalid", "This place has no caretaker on EasyStay.");
    const t = stay.tenancy;
    const at = now();
    const data: Doc = {
      ownerId: t.ownerId,
      buildingId: t.buildingId,
      unitId: t.unitId,
      tenancyId: t.id,
      raisedBy: who,
      category: aboutCaretaker ? "OTHER" : input.category,
      about: aboutCaretaker ? "CARETAKER" : "ROOM",
      text: body,
      photos: input.photos,
      status: "OPEN",
      createdAt: at,
      updatedAt: at,
      resolvedAt: null,
      lastBy: "TENANT",
      lastEvent: "CREATED",
    };
    // The owner is told once it has reached the server, also when that takes a while.
    await network(setDoc(ref("complaints", id), data).then(() => event({ type: "complaint", id })), true);
    return id;
  }

  /** The tenant's reply on a complaint they raised. `id`: as for raiseComplaint, the same reply sent again stays one message. */
  async function replyToComplaint(c: Complaint, text: string, id?: string): Promise<void> {
    const who = me();
    const body = text.trim();
    if (!replyValid(body)) throw new StayError("invalid", "Write a reply of up to 1,000 characters.");
    const at = now();
    const messages = collection(db, COLLECTIONS.complaints, c.id, "messages");
    const batch = writeBatch(db);
    batch.set(id ? doc(messages, id) : doc(messages), { by: who, fromOwner: false, text: body, at });
    batch.update(ref("complaints", c.id), { updatedAt: at, lastBy: "TENANT", lastEvent: "REPLY" });
    await network(batch.commit().then(() => event({ type: "complaint", id: c.id })), true);
  }

  /** Not fixed after all: back to Open, within 7 days of "Resolved". */
  async function reopenComplaint(c: Complaint): Promise<void> {
    const who = me();
    if (c.raisedBy !== who) throw new StayError("notFound");
    const at = now();
    if (!canReopen(c, at)) throw new StayError("invalid", "A complaint can be reopened for 7 days after it was resolved. Raise a new one instead.");
    await network(updateDoc(ref("complaints", c.id), { status: "OPEN", updatedAt: at, resolvedAt: null, lastBy: "TENANT", lastEvent: "REOPENED" }).then(() => event({ type: "complaint", id: c.id })), true);
  }

  // ───────────── Notice board ─────────────

  /** What the owner posted for the building: not expired, pinned first, then newest. */
  function observeBoard(buildingId: string, onData: (all: BoardNotice[]) => void): Unsubscribe {
    return onSnapshot(
      query(collection(db, COLLECTIONS.notices), where("buildingId", "==", buildingId)),
      (s) => onData(liveBoard(s.docs.flatMap((x) => boardNoticeFromFirestore(x.id, x.data()) ?? []), now())),
      () => onData([]),
    );
  }

  // ───────────── Notifications (users/{uid}/inbox, written by the Worker) ─────────────

  /** The person's latest notifications, newest first: rent due, the owner's answers, complaints, notices… */
  function observeInbox(userId: string, onData: (all: InboxNotice[]) => void): Unsubscribe {
    return onSnapshot(
      query(collection(db, COLLECTIONS.users, userId, "inbox"), orderBy("createdAt", "desc"), limit(INBOX_LIMIT)),
      (s) =>
        onData(
          s.docs.flatMap((x) => {
            const d = x.data();
            const at = int(d.createdAt);
            if (typeof d.body !== "string" || at === null) return [];
            return [{ id: x.id, kind: str(d.type), title: str(d.title), body: d.body, at, read: d.read === true, propertyId: typeof d.propertyId === "string" ? d.propertyId : null }];
          }),
        ),
      () => onData([]),
    );
  }

  /** The rules let a person change only `read`, and only to true. */
  async function markInboxRead(userId: string, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + 400)) batch.update(doc(db, COLLECTIONS.users, userId, "inbox", id), { read: true });
      await network(batch.commit(), true);
    }
  }

  return {
    /** A fresh document id, for a form to keep and pass to raiseComplaint or replyToComplaint. */
    newId,
    observeStay,
    checkInvite,
    acceptInvite,
    reportPaid,
    meterReading,
    giveNotice,
    withdrawNotice,
    observeMyComplaints,
    observeMessages,
    raiseComplaint,
    replyToComplaint,
    reopenComplaint,
    observeBoard,
    observeInbox,
    markInboxRead,
  };
}
