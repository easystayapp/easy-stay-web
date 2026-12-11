/**
 * The owner's side of complaints, the notice board, visits, the waitlist and who's away, and the
 * premium tools (expenses, electricity, staff, inventory, tenant documents, featured listing), in
 * Firestore under the shared rules. Ports of the app's firebase_*_repository.dart files and the
 * use cases in front of them. Like repo.ts it takes the Firestore instance, so the same code runs
 * in the browser and against the emulator with the real rules.
 */
import { type Unsubscribe, collection, deleteDoc, deleteField, doc, getDoc, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import {
  type AwayPeriod,
  type BoardNotice,
  type Complaint,
  type ComplaintMessage,
  type ComplaintStatus,
  MAX_BOARD_TEXT,
  type MealSkip,
  type Visit,
  type WaitlistEntry,
  awayFromFirestore,
  boardExpiry,
  boardNoticeFromFirestore,
  boardNoticeToFirestore,
  bookableSlots,
  complaintFromFirestore,
  complaintMessageFromFirestore,
  mealSkipFromFirestore,
  replyValid,
  visitFromFirestore,
  visitIsOpen,
  waitlistFromFirestore,
} from "./community";
import { COLLECTIONS, type Doc } from "./mappers";
import { type Building, ManageError, type Tenancy } from "./models";
import { entitlementFromUser } from "./plans";
import {
  type Expense,
  type ExpenseInput,
  type InventoryItem,
  type ItemInput,
  MAX_EXPENSE_AMOUNT,
  MAX_SALARY,
  type MeterReading,
  type Staff,
  type StaffInput,
  type TenantDoc,
  type TenantDocInput,
  expenseFromFirestore,
  expenseInputValid,
  expenseToFirestore,
  inventoryFromFirestore,
  inventoryToFirestore,
  itemInputValid,
  meterCostOf,
  meterId,
  meterProblem,
  meterReadingFromFirestore,
  meterReadingToFirestore,
  parseRate,
  salaryExpenseId,
  salaryPayment,
  splitCost,
  staffFromFirestore,
  staffInputValid,
  staffToFirestore,
  tenantDocFromFirestore,
  tenantDocInputValid,
  tenantDocToFirestore,
  tenantsDuring,
} from "./premium";
import { type ManageRepoDeps, type Scope, WorkerError, mergeLive, network } from "./repo";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 2026" for "202612". */
const monthName = (m: string) => `${MONTH_NAMES[parseInt(m.slice(4), 10) - 1]} ${m.slice(0, 4)}`;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const refused = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "permission-denied";

export type ToolsRepo = ReturnType<typeof createToolsRepo>;

export function createToolsRepo({ db, uid, now, event, call }: ManageRepoDeps) {
  const col = (name: keyof typeof COLLECTIONS) => collection(db, COLLECTIONS[name]);
  const ref = (name: keyof typeof COLLECTIONS, id: string) => doc(db, COLLECTIONS[name], id);
  const newId = () => doc(col("expenses")).id;

  function me(): string {
    const id = uid();
    if (!id) throw new ManageError("ownerToolsOff");
    return id;
  }

  /** Everything of one collection that names `owner` (or one building), kept current. */
  function watch<T>(name: keyof typeof COLLECTIONS, field: "ownerId" | "buildingId", value: string, from: (id: string, d: Doc) => T | null, onData: (all: T[]) => void, onError: (e: Error) => void, ...more: ReturnType<typeof where>[]): Unsubscribe {
    return onSnapshot(query(col(name), where(field, "==", value), ...more), (s) => onData(s.docs.flatMap((x) => from(x.id, x.data()) ?? [])), onError);
  }

  /**
   * One list for everything the person manages: what they own, and the same for each building they
   * look after for another owner (`more` narrows only those: what a caretaker may not see).
   */
  function watchScope<T>(name: keyof typeof COLLECTIONS, scope: Scope, from: (id: string, d: Doc) => T | null, onData: (all: T[]) => void, onError: (e: Error) => void, ...more: ReturnType<typeof where>[]): Unsubscribe {
    const owner = scope.owner;
    return mergeLive<T>(
      [
        ...(owner ? [(ok: (all: T[]) => void, fail: (e: Error) => void) => watch(name, "ownerId", owner, from, ok, fail)] : []),
        ...scope.cared.map((id) => (ok: (all: T[]) => void, fail: (e: Error) => void) => watch(name, "buildingId", id, from, ok, fail, ...more)),
      ],
      onData,
      onError,
    );
  }

  /**
   * The premium tools work while the building owner's free trial or a plan runs. An owner's own
   * plan is checked here; a caretaker can't read the owner's account, so for them the rules decide
   * (they check the same thing) and a refusal says the owner's plan may have ended.
   */
  async function premium(b: Pick<Building, "ownerId">): Promise<string> {
    const id = me();
    if (b.ownerId !== id) return id;
    const on = entitlementFromUser((await network(getDoc(ref("users", id)))).data() ?? {}, now()).premiumOn;
    if (!on) throw new ManageError("planRequired");
    return id;
  }

  // ───────────── Complaints ─────────────

  /** A caretaker sees the complaints of their buildings, except those about a caretaker. */
  const observeComplaints = (scope: Scope, onData: (all: Complaint[]) => void, onError: (e: Error) => void) => watchScope("complaints", scope, complaintFromFirestore, onData, onError, where("about", "==", "ROOM"));

  /** A complaint's thread, oldest first. */
  function observeMessages(complaintId: string, onData: (all: ComplaintMessage[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      collection(db, COLLECTIONS.complaints, complaintId, "messages"),
      (s) => onData(s.docs.map((x) => complaintMessageFromFirestore(x.id, x.data())).sort((a, b) => a.at - b.at)),
      onError,
    );
  }

  /** Every write names who made it and what it was, so the Worker knows whom to tell. */
  async function replyToComplaint(c: Complaint, text: string): Promise<void> {
    const who = me();
    const body = text.trim();
    if (!replyValid(body)) throw new ManageError("invalid", "Write a reply of up to 1,000 characters.");
    const at = now();
    const batch = writeBatch(db);
    batch.set(doc(collection(db, COLLECTIONS.complaints, c.id, "messages")), { by: who, fromOwner: true, text: body, at });
    batch.update(ref("complaints", c.id), { updatedAt: at, lastBy: "OWNER", lastEvent: "REPLY" });
    await network(batch.commit());
    event({ type: "complaint", id: c.id });
  }

  async function setComplaintStatus(c: Complaint, status: ComplaintStatus): Promise<void> {
    me();
    if (status === c.status) return;
    const at = now();
    await network(updateDoc(ref("complaints", c.id), { status, updatedAt: at, resolvedAt: status === "RESOLVED" ? at : null, lastBy: "OWNER", lastEvent: "STATUS" }));
    event({ type: "complaint", id: c.id });
  }

  // ───────────── Notice board ─────────────

  const observeBoard = (scope: Scope, onData: (all: BoardNotice[]) => void, onError: (e: Error) => void) => watchScope("notices", scope, boardNoticeFromFirestore, onData, onError);

  /** Shown to the building's tenants until the end of `until` (from today up to 60 days ahead). */
  async function postNotice(b: Pick<Building, "id" | "ownerId">, text: string, pinned: boolean, until: Date): Promise<BoardNotice> {
    me();
    const body = text.trim();
    const at = now();
    const expiresAt = boardExpiry(until, at);
    if (body === "" || body.length > MAX_BOARD_TEXT || expiresAt === null) throw new ManageError("invalid", "Write the notice (up to 500 characters) and pick a day within the next 60 days.");
    const notice: BoardNotice = { id: doc(col("notices")).id, ownerId: b.ownerId, buildingId: b.id, text: body, pinned, createdAt: at, expiresAt };
    await network(setDoc(ref("notices", notice.id), boardNoticeToFirestore(notice)));
    event({ type: "notice", id: notice.id }); // tells the tenants
    return notice;
  }

  const setNoticePinned = (n: BoardNotice, pinned: boolean) => network(updateDoc(ref("notices", n.id), { pinned }));
  const deleteNotice = (n: BoardNotice) => network(deleteDoc(ref("notices", n.id)));

  // ───────────── Visits ─────────────

  const observeVisits = (owner: string, onData: (all: Visit[]) => void, onError: (e: Error) => void) => watch("visits", "ownerId", owner, visitFromFirestore, onData, onError);

  async function answerVisit(v: Visit, change: { status: Visit["status"]; date?: number; slot?: string }): Promise<void> {
    me();
    try {
      await network(updateDoc(ref("visits", v.id), { ...change, updatedAt: now(), lastBy: "OWNER" }));
    } catch (e) {
      // e.g. the listing went offline or the slot was removed meanwhile.
      if (refused(e)) throw new ManageError("invalid", "This visit can’t be changed any more.");
      throw e;
    }
    event({ type: "visit", id: v.id }); // tells the seeker
  }

  /** Confirms the time the seeker asked for. */
  async function acceptVisit(v: Visit): Promise<void> {
    if (v.status !== "REQUESTED") throw new ManageError("invalid", "This visit has already been answered.");
    await answerVisit(v, { status: "ACCEPTED" });
  }

  /** Proposes another day and one of the listing's slots; the seeker accepts or cancels. */
  async function suggestVisit(v: Visit, listingSlots: string[], day: Date, slot: string): Promise<void> {
    if (!visitIsOpen(v) || !bookableSlots(listingSlots, day, now()).includes(slot)) throw new ManageError("invalid", "Pick one of the listing’s visiting hours, at least 2 hours from now and within 14 days.");
    await answerVisit(v, { status: "RESCHEDULED", date: midnight(day), slot });
  }

  /** Declines a request, or cancels a visit that was agreed. */
  async function cancelVisit(v: Visit): Promise<void> {
    if (!visitIsOpen(v)) throw new ManageError("invalid", "This visit is already over.");
    await answerVisit(v, { status: "CANCELLED" });
  }

  // ───────────── Waitlist, away days, meals ─────────────

  const observeWaitlist = (owner: string, onData: (all: WaitlistEntry[]) => void, onError: (e: Error) => void) => watch("waitlist", "ownerId", owner, waitlistFromFirestore, onData, onError);
  const observeAway = (buildingId: string, onData: (all: AwayPeriod[]) => void, onError: (e: Error) => void) => watch("away", "buildingId", buildingId, awayFromFirestore, onData, onError);

  /** The meals the building's tenants skip on `day` (yyyymmdd). */
  function observeMealSkips(buildingId: string, day: number, onData: (all: MealSkip[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(query(col("mealSkips"), where("buildingId", "==", buildingId), where("day", "==", day)), (s) => onData(s.docs.flatMap((x) => mealSkipFromFirestore(x.data()) ?? [])), onError);
  }

  // ───────────── Expenses ─────────────

  const observeExpenses = (scope: Scope, onData: (all: Expense[]) => void, onError: (e: Error) => void) => watchScope("expenses", scope, expenseFromFirestore, onData, onError);

  /** Adds an expense of `b`, or changes `existing`. */
  async function saveExpense(b: Building, x: ExpenseInput, existing?: Expense): Promise<Expense> {
    const who = await premium(b);
    const at = now();
    if (!expenseInputValid(x, at) || (existing && existing.buildingId !== b.id)) throw new ManageError("invalid", "Enter an amount and a day that isn’t in the future.");
    const e: Expense = {
      id: existing?.id ?? newId(),
      ownerId: b.ownerId,
      buildingId: b.id,
      unitId: x.unitId,
      category: x.category,
      amount: x.amount,
      date: midnight(x.date),
      note: x.note.trim(),
      createdBy: existing?.createdBy ?? who,
      createdAt: existing?.createdAt ?? at,
      updatedBy: who,
    };
    await network(setDoc(ref("expenses", e.id), expenseToFirestore(e)));
    return e;
  }

  /** The owner may always delete their own records, also when premium is off. */
  const deleteExpense = (id: string) => network(deleteDoc(ref("expenses", id)));

  // ───────────── Electricity ─────────────

  const observeMeterReadings = (scope: Scope, onData: (all: MeterReading[]) => void, onError: (e: Error) => void) =>
    watchScope("meterReadings", scope, (_id, d) => meterReadingFromFirestore(d), onData, onError);

  /** The price per unit, e.g. "8.5" → 850 paise. */
  async function setElectricityRate(b: Building, rupees: string): Promise<void> {
    await premium(b);
    const paise = parseRate(rupees);
    if (paise === null) throw new ManageError("invalid", "Enter the price of one unit, up to ₹100.");
    await network(updateDoc(ref("buildings", b.id), { electricityRate: paise }));
  }

  /**
   * The meter of a room at the end of `month` (after `previous`). The cost is split equally between
   * the room's tenants that month and added to their rent due. Saving again within 24 hours corrects it.
   */
  async function saveMeterReading(
    b: Building,
    unitId: string,
    month: string,
    x: { previous: number; reading: number; tenancies: Tenancy[]; existing?: MeterReading | null; before?: MeterReading | null; after?: MeterReading | null; photo?: string | null },
  ): Promise<MeterReading> {
    const who = await premium(b);
    const at = now();
    const existing = x.existing ?? null;
    const problem = meterProblem({ rate: b.electricityRate, month, previous: x.previous, reading: x.reading, existing, before: x.before ?? null, after: x.after ?? null }, at);
    if (problem === "rateMissing") throw new ManageError("invalid", "Set the price per unit for this property first.");
    if (problem === "locked") throw new ManageError("invalid", "This reading is locked: it can be corrected for 24 hours, and not once next month’s reading is saved.");
    if (problem) throw new ManageError("invalid", "Check the reading: it can’t be lower than the previous one, and the previous one must match last month’s.");
    const tenants = tenantsDuring(x.tenancies, unitId, month).map((t) => t.id);
    const r: MeterReading = {
      id: meterId(unitId, month),
      ownerId: b.ownerId,
      buildingId: b.id,
      unitId,
      month,
      previous: x.previous,
      reading: x.reading,
      rate: b.electricityRate,
      shares: splitCost(meterCostOf(x.reading - x.previous, b.electricityRate), tenants),
      by: who,
      at,
      photo: x.photo === undefined ? (existing?.photo ?? null) : x.photo,
      createdAt: existing?.createdAt ?? at,
    };
    const batch = writeBatch(db);
    batch.set(ref("meterReadings", r.id), meterReadingToFirestore(r));
    for (const [id, share] of Object.entries(r.shares)) batch.update(ref("tenancies", id), { [`electricity.${month}`]: share, updatedBy: who });
    // Tenants who had a share before the correction and no longer do.
    for (const id of Object.keys(existing?.shares ?? {})) if (!tenants.includes(id)) batch.update(ref("tenancies", id), { [`electricity.${month}`]: deleteField(), updatedBy: who });
    await network(batch.commit());
    return r;
  }

  // ───────────── Staff ─────────────

  const observeStaff = (scope: Scope, onData: (all: Staff[]) => void, onError: (e: Error) => void) => watchScope("staff", scope, staffFromFirestore, onData, onError);
  const writeStaff = (s: Staff, who: string) => network(setDoc(ref("staff", s.id), staffToFirestore(s, who)));
  const writeExpense = (e: Expense) => network(setDoc(ref("expenses", e.id), expenseToFirestore(e)));

  async function saveStaff(b: Building, x: StaffInput, existing?: Staff): Promise<Staff> {
    const who = await premium(b);
    if (!staffInputValid(x)) throw new ManageError("invalid", "Enter a name and a monthly salary.");
    const fields = { name: x.name.trim(), role: x.role, phone: x.phone.trim(), salary: x.salary, joinedAt: midnight(x.joinedAt) };
    const s: Staff = existing
      ? { ...existing, ...fields }
      : { id: doc(col("staff")).id, ownerId: b.ownerId, buildingId: b.id, ...fields, leftAt: null, advances: [], paid: {}, createdBy: who, createdAt: now() };
    await writeStaff(s, who);
    return s;
  }

  /** Pays `month`: the salary less what is still owed of advances. Also an expense (Salaries), so profit stays right. */
  async function paySalary(s: Staff, month: string): Promise<void> {
    const who = await premium(s);
    if (s.paid[month]) return;
    const at = now();
    const payment = salaryPayment(s, at);
    await writeStaff({ ...s, paid: { ...s.paid, [month]: payment } }, who);
    if (payment.amount > 0) {
      await writeExpense({
        id: salaryExpenseId(s.id, month),
        ownerId: s.ownerId,
        buildingId: s.buildingId,
        unitId: null,
        category: "SALARIES",
        amount: payment.amount,
        date: at,
        note: `${s.name} · ${monthName(month)}`,
        createdBy: who,
        createdAt: at,
        updatedBy: who,
      });
    }
  }

  /** Takes back the payment of `month` (and its expense). */
  async function unpaySalary(s: Staff, month: string): Promise<void> {
    const who = await premium(s);
    if (!s.paid[month]) return;
    const paid = { ...s.paid };
    delete paid[month];
    await writeStaff({ ...s, paid }, who);
    // Nothing was added to expenses when the whole salary went to recovering advances.
    if (s.paid[month].amount > 0) await network(deleteDoc(ref("expenses", salaryExpenseId(s.id, month))));
  }

  /** An advance on salary, recovered from the next payments; an expense now. */
  async function addAdvance(s: Staff, amount: number, note = ""): Promise<void> {
    const who = await premium(s);
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_SALARY || note.trim().length > 100) throw new ManageError("invalid", "Enter the amount of the advance.");
    const at = now();
    await writeStaff({ ...s, advances: [...s.advances, { amount, at, note: note.trim() }] }, who);
    await writeExpense({
      id: `staff_${s.id}_adv_${at}`,
      ownerId: s.ownerId,
      buildingId: s.buildingId,
      unitId: null,
      category: "SALARIES",
      amount,
      date: at,
      note: `${s.name} · advance`,
      createdBy: who,
      createdAt: at,
      updatedBy: who,
    });
  }

  /** They stopped working on `day` (null: they're back). */
  async function setStaffLeft(s: Staff, day: Date | null): Promise<void> {
    const who = await premium(s);
    await writeStaff({ ...s, leftAt: day === null ? null : midnight(day) }, who);
  }

  /** The owner may always delete; their expenses stay. */
  const deleteStaff = (id: string) => network(deleteDoc(ref("staff", id)));

  // ───────────── Inventory ─────────────

  const observeInventory = (scope: Scope, onData: (all: InventoryItem[]) => void, onError: (e: Error) => void) => watchScope("inventory", scope, inventoryFromFirestore, onData, onError);
  /** Merged, so the Worker's remindedFor stays. */
  const writeItem = (i: InventoryItem, who: string) => network(setDoc(ref("inventory", i.id), inventoryToFirestore(i, who), { merge: true }));

  async function saveItem(b: Building, x: ItemInput, existing?: InventoryItem): Promise<InventoryItem> {
    const who = await premium(b);
    const at = now();
    if (!itemInputValid(x, at)) throw new ManageError("invalid", "Check the count (1–500) and the last service day.");
    const fields = { unitId: x.unitId, kind: x.kind, name: x.name.trim(), count: x.count, serviceEveryDays: x.serviceEveryDays, lastServiceAt: x.lastServiceAt === null ? null : midnight(x.lastServiceAt) };
    const i: InventoryItem = existing ? { ...existing, ...fields } : { id: doc(col("inventory")).id, ownerId: b.ownerId, buildingId: b.id, ...fields, createdBy: who, createdAt: at };
    await writeItem(i, who);
    return i;
  }

  /** Serviced today; `cost` (optional) becomes a Maintenance expense. */
  async function markServiced(i: InventoryItem, cost = 0, label = ""): Promise<void> {
    const who = await premium(i);
    if (!Number.isInteger(cost) || cost < 0 || cost > MAX_EXPENSE_AMOUNT) throw new ManageError("invalid", "Enter the cost of the service, or leave it empty.");
    const at = now();
    await writeItem({ ...i, lastServiceAt: at }, who);
    if (cost > 0) {
      await writeExpense({
        id: `inv_${i.id}_${at}`,
        ownerId: i.ownerId,
        buildingId: i.buildingId,
        unitId: i.unitId,
        category: "MAINTENANCE",
        amount: cost,
        date: at,
        note: label === "" ? "Service" : `${label} service`,
        createdBy: who,
        createdAt: at,
        updatedBy: who,
      });
    }
  }

  const deleteItem = (id: string) => network(deleteDoc(ref("inventory", id)));

  // ───────────── Tenant documents ─────────────

  const observeTenantDocs = (scope: Scope, onData: (all: TenantDoc[]) => void, onError: (e: Error) => void) => watchScope("tenantDocs", scope, tenantDocFromFirestore, onData, onError);

  /**
   * Records a document of tenant `t`, kept with their consent. `fileKey` is the picture already
   * uploaded to the owner's own docs folder (never a public address); Aadhaar has none, only its
   * last 4 digits.
   */
  async function addTenantDoc(t: Tenancy, b: Building, x: TenantDocInput, fileKey: string | null): Promise<TenantDoc> {
    const who = await premium(b);
    if (t.buildingId !== b.id || !tenantDocInputValid({ ...x, hasFile: fileKey !== null })) {
      throw new ManageError("invalid", "The tenant’s consent is needed. Aadhaar: the last 4 digits only; anything else: a picture.");
    }
    const kind = x.type === "ID_PROOF" ? x.idKind : null;
    const d: TenantDoc = {
      id: doc(col("tenantDocs")).id,
      ownerId: b.ownerId,
      buildingId: b.id,
      tenancyId: t.id,
      type: x.type,
      idKind: kind,
      idLast4: x.idLast4.trim() === "" ? null : x.idLast4.trim(),
      fileKey: kind === "AADHAAR" ? null : fileKey,
      note: x.note.trim(),
      addedBy: who,
      createdAt: now(),
    };
    await network(setDoc(ref("tenantDocs", d.id), tenantDocToFirestore(d)));
    return d;
  }

  /**
   * Removes the record and, through the Worker, its file. A caretaker always asks the Worker: the
   * rules let only the owner delete a record directly.
   */
  async function deleteTenantDoc(d: TenantDoc): Promise<void> {
    const who = me();
    if (d.fileKey === null && d.ownerId === who) return network(deleteDoc(ref("tenantDocs", d.id)));
    try {
      await call("doc_delete", { id: d.id });
    } catch (e) {
      throw new ManageError(e instanceof WorkerError && e.status === 403 ? "ownerToolsOff" : "network");
    }
  }

  // ───────────── Requests the Worker carries out ─────────────

  /**
   * Adds (or removes) a move-in or move-out photo of a stay. The Worker checks who is asking, dates
   * the photo and writes the tenancy; `url` is a photo the owner uploaded to their own stays folder.
   */
  async function stayPhoto(tenancyId: string, stage: "IN" | "OUT", url: string, remove = false): Promise<void> {
    me();
    try {
      await call("stay_photo", { id: tenancyId, stage, url, ...(remove ? { remove: true } : {}) });
    } catch (e) {
      const code = e instanceof WorkerError ? e.code : "";
      if (code === "too_many") throw new ManageError("invalid", "Up to 10 photos can be kept for each of move-in and move-out.");
      throw new ManageError(code === "not_yours" || code === "not_found" ? "ownerToolsOff" : "network");
    }
  }

  /** Shows one live listing first in its locality for 7 days (one at a time). Returns until when. */
  async function featureListing(listingId: string): Promise<number> {
    me();
    try {
      const r = await call("feature", { id: listingId });
      return typeof r.featuredUntil === "number" ? r.featuredUntil : 0;
    } catch (e) {
      const code = e instanceof WorkerError ? e.code : "";
      if (code === "premium_required") throw new ManageError("planRequired");
      if (code === "not_live") throw new ManageError("invalid", "Only a listing that is online can be featured.");
      if (code === "one_at_a_time") throw new ManageError("invalid", "One listing can be featured at a time. Another of yours is featured now.");
      throw new ManageError(code === "not_yours" || code === "not_found" ? "ownerToolsOff" : "network");
    }
  }

  return {
    observeComplaints,
    observeMessages,
    replyToComplaint,
    setComplaintStatus,
    observeBoard,
    postNotice,
    setNoticePinned,
    deleteNotice,
    observeVisits,
    acceptVisit,
    suggestVisit,
    cancelVisit,
    observeWaitlist,
    observeAway,
    observeMealSkips,
    observeExpenses,
    saveExpense,
    deleteExpense,
    observeMeterReadings,
    setElectricityRate,
    saveMeterReading,
    observeStaff,
    saveStaff,
    paySalary,
    unpaySalary,
    addAdvance,
    setStaffLeft,
    deleteStaff,
    observeInventory,
    saveItem,
    markServiced,
    deleteItem,
    observeTenantDocs,
    addTenantDoc,
    deleteTenantDoc,
    stayPhoto,
    featureListing,
  };
}
