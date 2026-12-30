/**
 * Fills one owner account with a complete set of demo data, so every page of the Manage dashboard
 * has something to show: two properties with rooms and tenants, rent history, electricity,
 * expenses, staff, inventory, notices, complaints, away days, visits, a waitlist and listings.
 *
 *   npm run seed:account -- <email>                    # emulators (FIRESTORE_EMULATOR_HOST set)
 *   npm run seed:account -- <email> --live             # the testing database
 *   npm run seed:account -- <email> --remove [--live]  # deletes exactly what the seed wrote (production: --env=prod --live)
 *
 * What the owner could do in the dashboard is done the same way: signed in as the account, through
 * the Manage repository, so the security rules check every record. What only tenants, seekers or
 * the Worker write (complaints, away days, visit requests, rent reported by UPI, view counts) and
 * the backdating of history is written with the Admin SDK. Nothing is sent to the Worker, so
 * nobody is notified; the app's feeds pick the listings up on their own within about 35 minutes.
 *
 * The account must be an approved owner with nothing in it yet. Everything written is listed in
 * .seed/<project>-<uid>.json, which --remove reads.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { FieldValue, type Firestore as AdminDb } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithCustomToken } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { loadEnv } from "./lib/env";

// Demo data never goes into production, but what an earlier run left there can be taken out.
loadEnv(undefined, { prod: process.argv.includes("--remove") });

const DAY = 86_400_000;
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const email = args.find((a) => !a.startsWith("--"))?.toLowerCase() ?? "";
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;

/** Collections whose documents name their owner in `ownerId`. */
const OWNED = ["buildings", "units", "tenancies", "properties", "listingDrafts", "expenses", "staff", "inventory", "notices", "meterReadings", "tenantDocs", "complaints", "away", "mealSkips", "rentMonths", "visits", "waitlist", "invites"] as const;

const log = (...a: unknown[]) => console.log(...a);
const pad = (n: number) => String(n).padStart(2, "0");
const utcDayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
};
/** A stable pseudo-random number in [0, n) for `key`, so a re-run writes the same data. */
function pick(key: string, n: number): number {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Math.abs(h) % n;
}

async function main() {
  if (!email.includes("@")) throw new Error("Usage: npm run seed:account -- <email> [--live] [--remove]");
  if (emulator && flag("live")) throw new Error("--live with FIRESTORE_EMULATOR_HOST set: unset one of them.");
  if (emulator && !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("Set FIREBASE_AUTH_EMULATOR_HOST too (the Auth emulator).");
  if (!emulator && !flag("live")) throw new Error("Refusing to write to the live database (shared with the Android app). Use the emulators, or pass --live.");

  const { getAdminApp, adminDb } = await import("@/lib/server/firebase-admin");
  const adminApp = getAdminApp();
  const admin = adminDb();
  const project = String(adminApp.options.projectId ?? process.env.FIREBASE_PROJECT_ID ?? "");
  log(`Target: ${emulator ? "EMULATORS" : "LIVE"} · project ${project} · account ${email}`);

  // ── The account ──
  let user = await adminAuth(adminApp).getUserByEmail(email).catch(() => null);
  if (!user && emulator) {
    user = await adminAuth(adminApp).createUser({ email, emailVerified: true, displayName: "Demo Owner" });
    await admin.doc(`users/${user.uid}`).set({
      name: "Demo Owner",
      email,
      role: "owner",
      phone: "+91 98765 43210",
      ownerSettings: { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", enabledAt: Date.now(), expiryReminders: true, newRating: true, weeklySummary: false, greeting: null },
      trialEndsAt: Date.now() + 90 * DAY,
      createdAt: Date.now(),
    });
    log("Created the emulator account.");
  }
  if (!user) throw new Error(`No account with the email ${email}.`);
  const uid = user.uid;
  const manifestPath = `.seed/${project}-${uid}.json`;

  if (flag("remove")) return remove(admin, uid, manifestPath);

  const account = (await admin.doc(`users/${uid}`).get()).data() ?? {};
  if (String(account.role ?? "").toLowerCase() !== "owner" || !account.ownerSettings) throw new Error("This account is not an approved owner with owner settings.");
  const { entitlementFromUser } = await import("@/lib/manage/plans");
  if (!entitlementFromUser(account, Date.now()).premiumOn) throw new Error("The premium tools are off for this account (no trial or plan): expenses, staff, electricity and inventory can't be written.");
  for (const c of OWNED) {
    const n = (await admin.collection(c).where("ownerId", "==", uid).count().get()).data().count;
    if (n > 0) throw new Error(`The account already has ${n} record(s) in ${c}. This seed only fills an empty account.`);
  }

  // ── Signed in as the account, through the dashboard's own repository ──
  const app = initializeApp({ apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "fake-api-key", authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, projectId: project, appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID }, "seed-account");
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (emulator) {
    connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST!.split(":");
    connectFirestoreEmulator(db, host, Number(port));
  }
  await signInWithCustomToken(auth, await adminAuth(adminApp).createCustomToken(uid));

  // Visiting hours go on every listing; without them seekers can't book a visit. Set in the app otherwise.
  const hadSlots = Array.isArray(account.ownerSettings.visitSlots) && account.ownerSettings.visitSlots.length > 0;
  if (!hadSlots) await admin.doc(`users/${uid}`).set({ ownerSettings: { visitSlots: ["10-12", "16-18"] } }, { merge: true });

  const { createManageRepo, WorkerError } = await import("@/lib/manage/repo");
  const { createToolsRepo } = await import("@/lib/manage/repo-tools");
  const { monthKey, tenancyMonths, WHOLE_UNIT } = await import("@/lib/manage/models");
  const { staffFromFirestore, salaryExpenseId } = await import("@/lib/manage/premium");
  const { dayKey } = await import("@/lib/manage/community");
  type Repo = ReturnType<typeof createManageRepo>;
  type Loaded = Awaited<ReturnType<Repo["loadOwner"]>>;
  type Tenancy = Loaded["tenancies"][number];

  /** null = the real time. A past time backdates what the rules don't compare with the server clock. */
  let clock: number | null = null;
  const deps = {
    db,
    uid: () => auth.currentUser?.uid ?? null,
    now: () => clock ?? Date.now(),
    event: () => {}, // nobody is notified
    call: async () => {
      throw new WorkerError(0, "offline");
    },
  };
  const repo = createManageRepo(deps);
  const tools = createToolsRepo(deps);
  const at = async <T,>(when: number | null, work: () => Promise<T>): Promise<T> => {
    clock = when;
    try {
      return await work();
    } finally {
      clock = null;
    }
  };

  const nowMs = Date.now();
  const today = new Date(nowMs);
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  /** `d` of the month `n` months back, at noon. */
  const monthsAgo = (n: number, d: number) => new Date(today.getFullYear(), today.getMonth() - n, d, 12).getTime();
  const thisMonth = monthKey(nowMs);
  const monthBack = (n: number) => monthKey(monthsAgo(n, 1));
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://uat.easystay.in").replace(/\/+$/, "");
  const photos = (...names: string[]) => names.map((n) => `${site}/demo/photos/${n}.jpg`);
  /** Never a real mobile number: Indian mobiles start with 6 to 9. */
  const phone = (n: number) => `55501${String(n).padStart(5, "0")}`;
  const shownPhone = (n: number) => `+91 55501 ${String(n).padStart(5, "0")}`;

  const load = () => repo.loadOwner(uid);
  let data: Loaded;
  const building = (id: string) => data.buildings.find((b) => b.id === id)!;
  const unit = (buildingId: string, number: string) => data.units.find((u) => u.buildingId === buildingId && u.number === number)!;
  const tenancy = (name: string) => data.tenancies.find((t) => t.name === name)!;

  try {
    // ── 1. Two properties and their rooms ──
    log("Properties and rooms…");
    const pgId = await at(monthsAgo(6, 3), () =>
      repo.saveBuilding(
        {
          name: "Shanti Residency PG",
          location: { city: "Bengaluru", state: "Karnataka", locality: "Koramangala", houseNumber: "No. 42, 5th Cross, 6th Block", landmark: "Near Sony World Signal", pinCode: "560095", latitude: 12.9352, longitude: 77.6245 },
          gender: "MALE",
          photoUrls: photos("hostel-twin-room", "hostel-bunk-room", "pg-common-room", "hostel-single-room", "apartment-building"),
          furnishing: "FURNISHED",
          food: true,
          amenities: ["WIFI", "ATTACHED_BATH"],
          electricity: "METERED",
          description: "Clean, well-kept PG for working men and students. Home-style food three times a day, daily housekeeping, hot water and high-speed Wi-Fi. Ten minutes from Sony World Signal.",
        },
        "PG",
        null,
        { floors: [{ floor: 1, rooms: 3 }, { floor: 2, rooms: 3 }], showWhenFull: true },
      ),
    );
    const flatsId = await at(monthsAgo(6, 10), () =>
      repo.saveBuilding(
        {
          name: "Lakeview Apartments",
          location: { city: "Bengaluru", state: "Karnataka", locality: "HSR Layout", houseNumber: "No. 18, 27th Main, Sector 2", landmark: "Near Agara Lake", pinCode: "560102", latitude: 12.9116, longitude: 77.6474 },
          gender: "ANYONE",
          photoUrls: photos("flat-living-room", "flat-kitchen", "flat-open-plan", "flat-hallway", "apartment-building"),
          furnishing: "SEMI",
          food: false,
          amenities: ["PARKING", "ATTACHED_BATH"],
          electricity: "FIXED",
          description: "Bright, semi-furnished flats in a quiet lane near Agara Lake. Covered parking, 24-hour water and power backup for lifts and common areas.",
        },
        "FLATS",
        null,
        { floors: [{ floor: 1, rooms: 2 }, { floor: 2, rooms: 2 }] },
      ),
    );
    data = await load();
    const rooms: [string, number, string[], "PG_HOSTEL" | "FLAT" | "ROOM", string, number, number][] = [
      [pgId, 1, ["101", "102"], "PG_HOSTEL", "SHARING_2", 8500, 8500],
      [pgId, 1, ["103"], "PG_HOSTEL", "SHARING_3", 7000, 7000],
      [pgId, 2, ["201"], "PG_HOSTEL", "SHARING_1", 13000, 13000],
      [pgId, 2, ["202"], "PG_HOSTEL", "SHARING_2", 9000, 9000],
      [pgId, 2, ["203"], "PG_HOSTEL", "SHARING_3", 7000, 7000],
      [flatsId, 1, ["A-101"], "FLAT", "BHK_2", 24000, 72000],
      [flatsId, 1, ["A-102"], "FLAT", "BHK_1", 16000, 48000],
      [flatsId, 2, ["B-201"], "ROOM", "RK_1", 11000, 22000],
      [flatsId, 2, ["B-202"], "FLAT", "BHK_2", 25000, 75000],
    ];
    for (const [b, floor, numbers, type, size, rent, deposit] of rooms) await repo.addUnits(building(b), { floor, numbers, type, size, rent, deposit });
    data = await load();

    // ── 2. Tenants, each added on the day they joined (so rent is tracked from then) ──
    log("Tenants…");
    interface Stay {
      b: string;
      room: string;
      bed: string;
      name: string;
      joined: number;
      dueDay: number | null;
      left?: { at: number; reason: "MOVED_CITY" | "OTHER_PLACE" | "PRICE" };
    }
    const U = WHOLE_UNIT;
    const stays: Stay[] = [
      { b: pgId, room: "101", bed: "A", name: "Arjun Mehta", joined: monthsAgo(5, 4), dueDay: 5 },
      { b: pgId, room: "101", bed: "B", name: "Rohit Verma", joined: monthsAgo(4, 12), dueDay: 5 },
      { b: pgId, room: "102", bed: "A", name: "Karthik Iyer", joined: monthsAgo(5, 8), dueDay: 5 },
      { b: pgId, room: "102", bed: "B", name: "Deepak Yadav", joined: monthsAgo(5, 15), dueDay: 5, left: { at: monthsAgo(1, 2), reason: "MOVED_CITY" } },
      { b: pgId, room: "103", bed: "A", name: "Sandeep Reddy", joined: monthsAgo(4, 1), dueDay: 5 },
      { b: pgId, room: "103", bed: "B", name: "Imran Khan", joined: monthsAgo(3, 6), dueDay: 10 },
      { b: pgId, room: "201", bed: "A", name: "Vivek Nair", joined: monthsAgo(5, 20), dueDay: null },
      { b: pgId, room: "202", bed: "A", name: "Manoj Tiwari", joined: monthsAgo(3, 2), dueDay: 5 },
      { b: pgId, room: "203", bed: "A", name: "Suresh Babu", joined: monthsAgo(2, 9), dueDay: 10 },
      { b: pgId, room: "203", bed: "B", name: "Nikhil Jain", joined: monthsAgo(1, 3), dueDay: 5 },
      { b: pgId, room: "203", bed: "C", name: "Rahul Das", joined: monthsAgo(4, 18), dueDay: 5, left: { at: monthsAgo(1, 20), reason: "OTHER_PLACE" } },
      { b: flatsId, room: "A-101", bed: U, name: "Ananya Sharma", joined: monthsAgo(5, 1), dueDay: 1 },
      { b: flatsId, room: "A-102", bed: U, name: "Vikram Singh", joined: monthsAgo(3, 15), dueDay: 5 },
      { b: flatsId, room: "B-201", bed: U, name: "Meera Pillai", joined: monthsAgo(2, 1), dueDay: 3 },
    ];
    for (const [i, s] of stays.entries()) {
      const u = unit(s.b, s.room);
      await at(s.joined, () => repo.addTenant(u.id, s.bed, { name: s.name, phone: phone(i + 1), rent: u.rent, deposit: u.deposit ?? u.rent, joinedAt: s.joined, dueDay: s.dueDay }));
    }
    data = await load();
    for (const s of stays.filter((x) => x.left)) await at(s.left!.at, () => repo.vacate(tenancy(s.name), { toLet: false, reason: s.left!.reason }));
    // The bed Deepak left was taken again three weeks later.
    const pranavJoined = day(-19).getTime() + 12 * 3_600_000;
    await at(pranavJoined, () => repo.addTenant(unit(pgId, "102").id, "B", { name: "Pranav Kulkarni", phone: phone(15), rent: 8500, deposit: 8500, joinedAt: pranavJoined, dueDay: 5 }));
    data = await load();

    // ── 3. Electricity: the PG's meters for the last three full months (before rent, so it is in what was due) ──
    log("Electricity…");
    await tools.setElectricityRate(building(pgId), "9");
    data = await load();
    const meters: [string, number, number[]][] = [
      ["101", 4210, [152, 141, 118]],
      ["102", 3875, [139, 127, 96]],
      ["103", 5120, [171, 163, 134]],
      ["201", 2960, [208, 187, 142]],
    ];
    const meterDocs: { id: string; month: string }[] = [];
    for (const [room, start, used] of meters) {
      const u = unit(pgId, room);
      let previous = start;
      let before: Awaited<ReturnType<typeof tools.saveMeterReading>> | null = null;
      for (const [i, units] of used.entries()) {
        const month = monthBack(3 - i);
        before = await tools.saveMeterReading(building(pgId), u.id, month, { previous, reading: previous + units, tenancies: data.tenancies, before });
        meterDocs.push({ id: before.id, month });
        previous += units;
      }
    }
    data = await load();

    // ── 4. Rent: every past month paid, except one tenant who is a month behind; this month is half in ──
    log("Rent…");
    const paidThisMonth = new Set(["Arjun Mehta", "Karthik Iyer", "Sandeep Reddy", "Manoj Tiwari", "Suresh Babu", "Ananya Sharma"]);
    const paid: { t: Tenancy; month: string }[] = [];
    for (const t of data.tenancies) {
      for (const month of tenancyMonths(t, nowMs).reverse()) {
        if (month === thisMonth && !paidThisMonth.has(t.name)) continue;
        if (t.name === "Imran Khan" && month === monthBack(1)) continue;
        await repo.setPaid(t, month, true);
        paid.push({ t, month });
      }
    }

    // ── 5. Deposits ──
    for (const t of data.tenancies) {
      const s = stays.find((x) => x.name === t.name);
      if (s?.name === "Deepak Yadav") {
        await repo.setDeposit(t, { receivedAt: t.joinedAt, deductions: [{ amount: 1500, reason: "Repainting a wall", at: s.left!.at }], returned: t.deposit - 1500, returnedAt: s.left!.at + 2 * DAY });
      } else if (s?.left) {
        await repo.setDeposit(t, { receivedAt: t.joinedAt, deductions: [], returned: t.deposit, returnedAt: s.left.at + DAY });
      } else if (t.name !== "Nikhil Jain") {
        await repo.setDeposit(t, { receivedAt: t.joinedAt, deductions: [], returned: null, returnedAt: null });
      }
    }

    // ── 6. Around the buildings ──
    log("House info, menu, notices…");
    await repo.saveHouseInfo(building(pgId), {
      wifis: [
        { floor: 0, name: "Shanti_Residency_G", password: "shanti@2026" },
        { floor: 1, name: "Shanti_Residency_5G", password: "shanti@2026" },
      ],
      gateTime: "Gate closes at 11 PM. Call the warden after that.",
      rules: "No smoking inside the rooms.\nVisitors until 8 PM, in the common room only.\nKeep music low after 10 PM.\nTell the warden a day ahead if you will miss meals.",
      contacts: [
        { label: "Warden", phone: shownPhone(101) },
        { label: "Electrician", phone: shownPhone(102) },
      ],
    });
    await repo.saveHouseInfo(building(flatsId), {
      wifis: [],
      gateTime: "Security at the gate round the clock.",
      rules: "Park only in your own slot.\nGarbage is collected at 8 AM: keep it outside your door.",
      contacts: [{ label: "Plumber", phone: shownPhone(103) }],
    });
    const meal = (items: string, time: string) => ({ items, time });
    const breakfast = ["Idli, sambar, chutney", "Poha, boiled egg", "Dosa, chutney", "Upma, banana", "Aloo paratha, curd", "Puri, sagu", "Masala dosa, coffee"];
    const lunch = ["Rice, dal, beans palya", "Rice, sambar, cabbage", "Chapati, rajma, rice", "Rice, rasam, aloo fry", "Veg pulao, raita", "Rice, dal, bhindi", "Chicken or paneer curry, rice"];
    const dinner = ["Chapati, mixed veg, rice", "Chapati, dal tadka, rice", "Rice, sambar, papad", "Chapati, chana masala", "Fried rice, gobi manchurian", "Chapati, egg curry", "Curd rice, pickle"];
    await repo.saveFoodMenu(
      building(pgId),
      Object.fromEntries(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d, i) => [d, { BREAKFAST: meal(breakfast[i], "7:30 – 9:30 AM"), LUNCH: meal(lunch[i], "12:30 – 2:30 PM"), DINNER: meal(dinner[i], "8 – 10 PM") }])),
    );
    data = await load();
    await tools.postNotice(building(pgId), "Rent is due by the 5th of every month. Pay by UPI from the app or tell the warden once you have paid.", true, day(45));
    await tools.postNotice(building(pgId), "The water tank will be cleaned this Sunday, 10 AM to 1 PM. Please store water before that.", false, day(4));
    await tools.postNotice(building(flatsId), "Lift maintenance on Tuesday between 11 AM and 2 PM. Please use the stairs.", false, day(5));

    // ── 7. Expenses of the last five months ──
    log("Expenses, staff, inventory…");
    type Cost = [string, number, number, "MAINTENANCE" | "ELECTRICITY" | "WATER" | "INTERNET" | "REPAIRS" | "OTHER", number, string, string?];
    const costs: Cost[] = [];
    for (let m = 4; m >= 0; m--) {
      const k = String(m);
      const past = (d: number) => m > 0 || d <= today.getDate();
      if (past(3)) costs.push([pgId, m, 3, "INTERNET", 1499, "ACT Fibernet, 300 Mbps"]);
      if (past(6)) costs.push([pgId, m, 6, "OTHER", 17500 + pick(`g${k}`, 9) * 400, "Groceries and LPG for the kitchen"]);
      if (past(9)) costs.push([pgId, m, 9, "WATER", 2400 + pick(`w${k}`, 5) * 200, "Water tanker, two loads"]);
      if (past(14)) costs.push([pgId, m, 14, "ELECTRICITY", 6200 + pick(`e${k}`, 8) * 250, "BESCOM bill, common areas"]);
      if (past(7)) costs.push([flatsId, m, 7, "WATER", 1800, "BWSSB water bill"]);
      if (past(12)) costs.push([flatsId, m, 12, "ELECTRICITY", 2100 + pick(`f${k}`, 6) * 150, "Lift, pump and stair lights"]);
    }
    costs.push([pgId, 3, 18, "REPAIRS", 1800, "Bathroom tap and flush", "103"]);
    costs.push([pgId, 2, 22, "MAINTENANCE", 2500, "Pest control, whole building"]);
    costs.push([pgId, 1, 16, "REPAIRS", 950, "Geyser heating element", "202"]);
    costs.push([flatsId, 3, 20, "OTHER", 9600, "Property tax, half-year"]);
    costs.push([flatsId, 2, 5, "MAINTENANCE", 4500, "Lift annual maintenance contract"]);
    costs.push([flatsId, 1, 24, "REPAIRS", 12000, "Painting before the next tenant", "B-202"]);
    for (const [b, m, d, category, amount, note, room] of costs) {
      await tools.saveExpense(building(b), { unitId: room ? unit(b, room).id : null, category, amount, date: new Date(monthsAgo(m, d)), note });
    }

    // ── 8. Staff: salaries paid up to last month, one advance being recovered ──
    const staffRef = async (id: string) => staffFromFirestore(id, (await admin.doc(`staff/${id}`).get()).data() ?? {})!;
    const team: [string, string, "COOK" | "CLEANER" | "SECURITY", number, number, number][] = [
      [pgId, "Lakshmi Devi", "COOK", 14000, 5, 201],
      [pgId, "Ramesh Kumar", "CLEANER", 9000, 5, 202],
      [pgId, "Bahadur Thapa", "SECURITY", 12000, 4, 203],
      [flatsId, "Savitri Bai", "CLEANER", 5000, 3, 204],
    ];
    const salaries: { staffId: string; month: string }[] = [];
    let advance: { staffId: string; expenseId: string; when: number } | null = null;
    for (const [b, name, role, salary, sinceMonths, n] of team) {
      let s = await tools.saveStaff(building(b), { name, role, phone: shownPhone(n), salary, joinedAt: new Date(monthsAgo(sinceMonths, 1)) });
      for (let m = sinceMonths; m >= 1; m--) {
        if (name === "Ramesh Kumar" && m === 1) {
          const before = new Set(s.advances.map((a) => a.at));
          await tools.addAdvance(s, 3000, "Festival advance");
          s = await staffRef(s.id);
          const made = s.advances.find((a) => !before.has(a.at))!;
          advance = { staffId: s.id, expenseId: `staff_${s.id}_adv_${made.at}`, when: monthsAgo(1, 8) };
        }
        await tools.paySalary(s, monthBack(m));
        salaries.push({ staffId: s.id, month: monthBack(m) });
        s = await staffRef(s.id);
      }
    }

    // ── 9. Inventory: one service overdue, one due soon, one done today ──
    const things: [string, string | null, "BED" | "MATTRESS" | "AC" | "GEYSER" | "WATER_PURIFIER" | "FRIDGE" | "WASHING_MACHINE" | "WIFI_ROUTER" | "FAN", string, number, number, number | null][] = [
      [pgId, null, "WATER_PURIFIER", "Kent RO, dining hall", 1, 90, 101],
      [pgId, null, "WASHING_MACHINE", "LG 7 kg front load", 2, 182, 172],
      [pgId, null, "GEYSER", "Racold 15 L", 6, 182, 60],
      [pgId, "201", "AC", "Voltas 1.5 ton split", 1, 365, 300],
      [pgId, null, "BED", "Single cot with storage", 13, 0, null],
      [pgId, null, "MATTRESS", "Sleepwell 4 inch", 13, 0, null],
      [pgId, null, "WIFI_ROUTER", "TP-Link Archer, one per floor", 2, 0, null],
      [pgId, null, "FRIDGE", "Samsung 253 L, kitchen", 1, 0, null],
      [flatsId, "A-101", "AC", "Daikin 1 ton", 2, 365, 210],
      [flatsId, "A-101", "GEYSER", "AO Smith 25 L", 2, 182, 95],
      [flatsId, "B-202", "FAN", "Crompton ceiling fan", 4, 0, null],
    ];
    for (const [b, room, kind, name, count, serviceEveryDays, lastDaysAgo] of things) {
      const item = await tools.saveItem(building(b), { unitId: room ? unit(b, room).id : null, kind, name, count, serviceEveryDays, lastServiceAt: lastDaysAgo === null ? null : day(-lastDaysAgo) });
      if (name.startsWith("Racold")) await tools.markServiced(item, 1200, "Geyser");
    }

    // ── 10. Tenant documents: Aadhaar is kept as its last four digits only ──
    for (const [name, last4] of [["Arjun Mehta", "4821"], ["Karthik Iyer", "7305"], ["Ananya Sharma", "1964"]] as const) {
      const t = tenancy(name);
      await tools.addTenantDoc(t, building(t.buildingId), { type: "ID_PROOF", idKind: "AADHAAR", idLast4: last4, hasFile: false, note: "", consent: true }, null);
    }

    // ── 11. Listings of managed rooms: a vacant bed, a vacant flat, a room listed ahead of a move-out, a full room ──
    log("Rooms online…");
    await repo.makeToLet(unit(pgId, "103").id);
    await repo.makeToLet(unit(flatsId, "B-202").id);
    data = await load();
    await repo.recordNotice(tenancy("Vivek Nair"), day(18));
    data = await load();
    await repo.listFromMoveOut(tenancy("Vivek Nair"));
    await repo.makeToLet(unit(pgId, "202").id);
    const adityaJoined = day(-3).getTime() + 12 * 3_600_000;
    await repo.addTenant(unit(pgId, "202").id, "B", { name: "Aditya Rao", phone: phone(16), rent: 9000, deposit: 9000, joinedAt: adityaJoined, dueDay: 5 });
    data = await load();
    // He paid his first month when he moved in.
    await repo.setPaid(tenancy("Aditya Rao"), thisMonth, true);
    paid.push({ t: tenancy("Aditya Rao"), month: thisMonth });
    data = await load();

    // ── 12. What tenants, seekers and the Worker write, and the dates of the history (Admin SDK) ──
    log("Backdating history; tenant and seeker records…");
    const set = (path: string, value: Record<string, unknown>) => admin.doc(path).set(value);

    // Rent was paid around its due day, not today: mostly on time, sometimes a few days late.
    for (const t of data.tenancies) {
      const mine = paid.filter((p) => p.t.id === t.id);
      if (mine.length === 0) continue;
      const doc = (await admin.doc(`tenancies/${t.id}`).get()).data() ?? {};
      const due = t.dueDay ?? Math.min(28, new Date(t.joinedAt).getDate());
      const when = (month: string) => {
        const first = new Date(parseInt(month.slice(0, 4), 10), parseInt(month.slice(4), 10) - 1, 1);
        const offset = [-3, -2, -1, 0, 0, 0, 2, 5][pick(`${t.name}${month}`, 8)];
        const paidAt = new Date(first.getFullYear(), first.getMonth(), Math.max(1, due + offset), 10 + pick(`h${t.name}${month}`, 9), pick(`m${t.name}${month}`, 60)).getTime();
        // Not before they moved in, and not in the future.
        return Math.min(Math.max(paidAt, t.joinedAt + 3_600_000), nowMs - 3_600_000);
      };
      const paidOn = Object.fromEntries(mine.map((p) => [p.month, when(p.month)]));
      const rentLog = (Array.isArray(doc.rentLog) ? doc.rentLog : []).map((l: Record<string, unknown>) => ({ ...l, at: paidOn[String(l.month)] ?? l.at }));
      await admin.doc(`tenancies/${t.id}`).update({ paidOn, rentLog });
    }
    // Meters were read on the first days of the next month; salaries were paid on the last day of theirs.
    for (const m of meterDocs) {
      const read = new Date(parseInt(m.month.slice(0, 4), 10), parseInt(m.month.slice(4), 10), 1 + pick(m.id, 2), 9, 30).getTime();
      await admin.doc(`meterReadings/${m.id}`).update({ at: read, createdAt: read });
    }
    for (const s of salaries) {
      const end = new Date(parseInt(s.month.slice(0, 4), 10), parseInt(s.month.slice(4), 10), 0, 18).getTime();
      await admin.doc(`staff/${s.staffId}`).update({ [`paid.${s.month}.at`]: end });
      const expense = admin.doc(`expenses/${salaryExpenseId(s.staffId, s.month)}`);
      if ((await expense.get()).exists) await expense.update({ date: end, createdAt: end });
    }
    if (advance) {
      const s = (await admin.doc(`staff/${advance.staffId}`).get()).data() ?? {};
      await admin.doc(`staff/${advance.staffId}`).update({ advances: (s.advances as Record<string, unknown>[]).map((a) => ({ ...a, at: advance!.when })) });
      await admin.doc(`expenses/${advance.expenseId}`).update({ date: advance.when, createdAt: advance.when });
    }

    // Four tenants use the EasyStay app. Their accounts are stand-ins: no such user exists.
    const linked = ["Arjun Mehta", "Rohit Verma", "Sandeep Reddy", "Vikram Singh"];
    const tenantUid = (name: string) => `demo-tenant-${linked.indexOf(name) + 1}`;
    for (const name of linked) await admin.doc(`tenancies/${tenancy(name).id}`).update({ linkedUid: tenantUid(name), linkedAt: tenancy(name).joinedAt + 2 * DAY });
    await admin.doc(`buildings/${pgId}`).update({ tenantUids: linked.filter((n) => tenancy(n).buildingId === pgId).map(tenantUid) });
    await admin.doc(`buildings/${flatsId}`).update({ tenantUids: linked.filter((n) => tenancy(n).buildingId === flatsId).map(tenantUid) });
    data = await load();

    // Rent two of them say they paid by UPI this month: waiting for the owner's answer.
    for (const [name, utr, hoursAgo] of [["Rohit Verma", "634518207719", 20], ["Vikram Singh", "634522960148", 3]] as const) {
      const t = tenancy(name);
      await set(`rentMonths/${t.id}_${thisMonth}`, { tenancyId: t.id, buildingId: t.buildingId, ownerId: uid, tenantUid: tenantUid(name), month: thisMonth, amount: t.rent + (t.electricity[thisMonth] ?? 0), status: "SENT", utr, sentAt: nowMs - hoursAgo * 3_600_000 });
    }

    // Complaints, with their threads.
    const complaints: { name: string; category: string; text: string; daysAgo: number; status: "OPEN" | "IN_PROGRESS" | "RESOLVED"; thread: [boolean, string, number][] }[] = [
      { name: "Rohit Verma", category: "WIFI", text: "Wi-Fi keeps dropping in room 101 after 9 PM. Video calls are impossible.", daysAgo: 1, status: "OPEN", thread: [] },
      { name: "Sandeep Reddy", category: "PLUMBING", text: "The bathroom tap in 103 is leaking again and the floor stays wet.", daysAgo: 4, status: "IN_PROGRESS", thread: [[true, "Thanks for telling us. The plumber is coming tomorrow before noon.", 3.6]] },
      { name: "Arjun Mehta", category: "ELECTRICITY", text: "The tube light in 101 flickers and the fan regulator is not working.", daysAgo: 16, status: "RESOLVED", thread: [[true, "The electrician will come this evening.", 15.8], [false, "He came, the light is fine now. The regulator still needs changing.", 15], [true, "Regulator replaced today. Tell us if anything else comes up.", 14]] },
      { name: "Vikram Singh", category: "OTHER", text: "The neighbour's car is parked in my slot most evenings.", daysAgo: 2, status: "OPEN", thread: [[true, "We have spoken to them and put a note on the board. Please tell us if it happens again.", 1.5]] },
    ];
    for (const [i, c] of complaints.entries()) {
      const t = tenancy(c.name);
      const createdAt = nowMs - c.daysAgo * DAY;
      const last = c.thread.at(-1);
      const updatedAt = last ? nowMs - last[2] * DAY : createdAt;
      const id = `seed-${uid.slice(0, 6)}-c${i + 1}`;
      await set(`complaints/${id}`, {
        ownerId: uid,
        buildingId: t.buildingId,
        unitId: t.unitId,
        tenancyId: t.id,
        raisedBy: tenantUid(c.name),
        category: c.category,
        about: "ROOM",
        text: c.text,
        photos: [],
        status: c.status,
        createdAt,
        updatedAt,
        resolvedAt: c.status === "RESOLVED" ? updatedAt : null,
        lastBy: last ? (last[0] ? "OWNER" : "TENANT") : "TENANT",
        lastEvent: !last ? "CREATED" : c.status === "OPEN" ? "REPLY" : "STATUS",
      });
      for (const [j, [fromOwner, text, daysAgo]] of c.thread.entries()) {
        await set(`complaints/${id}/messages/m${j + 1}`, { by: fromOwner ? uid : tenantUid(c.name), fromOwner, text, at: nowMs - daysAgo * DAY });
      }
    }

    // Away days and skipped meals.
    const dk = (offset: number) => dayKey(day(offset));
    const expires = nowMs + 30 * DAY;
    const arjun = tenancy("Arjun Mehta");
    const sandeep = tenancy("Sandeep Reddy");
    const rohit = tenancy("Rohit Verma");
    await set(`away/seed-${uid.slice(0, 6)}-a1`, { tenancyId: arjun.id, buildingId: pgId, ownerId: uid, tenantUid: tenantUid("Arjun Mehta"), from: dk(-1), to: dk(3), note: "Home for a cousin's wedding", createdAt: nowMs - 3 * DAY, expiresAt: expires });
    await set(`away/seed-${uid.slice(0, 6)}-a2`, { tenancyId: sandeep.id, buildingId: pgId, ownerId: uid, tenantUid: tenantUid("Sandeep Reddy"), from: dk(6), to: dk(9), note: "Office trip to Pune", createdAt: nowMs - DAY, expiresAt: expires });
    for (const [t, name, offset, meals] of [[rohit, "Rohit Verma", 0, ["DINNER"]], [rohit, "Rohit Verma", 1, ["BREAKFAST", "LUNCH"]], [sandeep, "Sandeep Reddy", 0, ["LUNCH"]]] as const) {
      await set(`mealSkips/${t.id}_${dk(offset)}`, { tenancyId: t.id, buildingId: pgId, ownerId: uid, tenantUid: tenantUid(name), day: dk(offset), meals: [...meals], expiresAt: expires });
    }

    // Seekers: visit requests on the rooms that are online, and two people waiting for the full room.
    const listingOf = (b: string, room: string) => data.listings.find((p) => p.id === unit(b, room).listingId)!;
    const visits: [string, string, string, number, string, string, string, number][] = [
      [pgId, "103", "Kiran Joshi", 1, "10-12", "REQUESTED", "Can I see the room and the mess before deciding?", 0.3],
      [flatsId, "B-202", "Neha Gupta", 2, "16-18", "REQUESTED", "Coming with my husband. Is covered parking included?", 0.1],
      [pgId, "201", "Farhan Ali", 3, "16-18", "ACCEPTED", "", 1.2],
      [pgId, "103", "Tarun Bose", -2, "10-12", "DONE", "", 4],
    ];
    for (const [i, [b, room, name, inDays, slot, status, note, askedDaysAgo]] of visits.entries()) {
      const p = listingOf(b, room);
      const seeker = `demo-seeker-${i + 1}`;
      await set(`visits/${p.id}_${seeker}`, { propertyId: p.id, ownerId: uid, seekerUid: seeker, seekerName: name, seekerPhone: shownPhone(300 + i), propertyName: p.name, date: day(inDays).getTime(), slot, note, status, createdAt: nowMs - askedDaysAgo * DAY, updatedAt: nowMs - (status === "REQUESTED" ? askedDaysAgo : askedDaysAgo / 2) * DAY, lastBy: status === "ACCEPTED" ? "OWNER" : "SEEKER" });
    }
    const full = listingOf(pgId, "202");
    for (const [i, name] of ["Siddharth Menon", "Gaurav Patil"].entries()) {
      const seeker = `demo-seeker-${10 + i}`;
      await set(`waitlist/${full.id}_${seeker}`, { propertyId: full.id, ownerId: uid, uid: seeker, name, joinedAt: nowMs - (i + 1) * DAY, expiresAt: nowMs + 55 * DAY });
    }

    // ── 13. Listings made on the website (My listings): live, about to expire, expired, rented, paused and a draft ──
    log("Website listings…");
    const { getRepositories } = await import("@/lib/server/repositories");
    const { emptySummary } = await import("@/lib/domain/rating");
    const repos = await getRepositories();
    const owner = await repos.users.get(uid);
    if (!owner?.owner) throw new Error("The account's owner settings can't be read by the website.");
    const contact = { phone: owner.owner.contactPhone, whatsapp: owner.owner.whatsappPhone, method: owner.owner.contactMethod };
    const sitePhotos = (...names: string[]) => names.map((n) => ({ url: `${site}/demo/photos/${n}.jpg`, path: `demo/photos/${n}.jpg` }));
    const adverts = [
      { title: "2 BHK near Forum Mall", type: "flat", sharing: "2bhk", rent: 28000, deposit: 100000, locality: "Koramangala", geo: { lat: 12.9345, lng: 77.6112 }, gender: "anyone", furnishing: "semi", food: false, amenities: ["parking", "attached_bath"], photos: ["flat-kitchen-living", "flat-open-plan-2", "flat-kitchen-2", "flat-hallway"], status: "active", publishedDaysAgo: 4, views: 86, description: "Second-floor 2 BHK with a balcony, modular kitchen and covered parking. Five minutes' walk to Forum Mall." },
      { title: "Single room for working women", type: "room", sharing: "single_room", rent: 9500, deposit: 20000, locality: "BTM Layout", geo: { lat: 12.9166, lng: 77.6101 }, gender: "female", furnishing: "furnished", food: false, amenities: ["wifi", "attached_bath"], photos: ["room-wardrobe", "studio-room", "flat-hallway"], status: "active", publishedDaysAgo: 13, views: 143, description: "Furnished single room with an attached bathroom in a family building. Safe lane, bus stop at the corner." },
      { title: "1 RK in Indiranagar", type: "room", sharing: "1rk", rent: 14000, deposit: 40000, locality: "Indiranagar", geo: { lat: 12.9719, lng: 77.6412 }, gender: "anyone", furnishing: "semi", food: false, amenities: ["wifi"], photos: ["studio-room", "flat-kitchen-2", "flat-hallway"], status: "active", publishedDaysAgo: 19, views: 212, description: "Compact 1 RK on 12th Main, close to the metro. Suits one person or a couple." },
      { title: "3 BHK family flat, Whitefield", type: "flat", sharing: "3bhk", rent: 38000, deposit: 150000, locality: "Whitefield", geo: { lat: 12.9698, lng: 77.7499 }, gender: "anyone", furnishing: "furnished", food: false, amenities: ["ac", "parking", "attached_bath"], photos: ["flat-living-room", "flat-open-plan", "flat-kitchen", "flat-open-plan-2"], status: "rented", publishedDaysAgo: 9, views: 174, description: "Spacious 3 BHK in a gated community near ITPL, with a clubhouse and play area." },
      { title: "Studio near Manyata Tech Park", type: "room", sharing: "1rk", rent: 12500, deposit: 30000, locality: "Hebbal", geo: { lat: 13.0452, lng: 77.6208 }, gender: "anyone", furnishing: "furnished", food: false, amenities: ["wifi", "ac"], photos: ["hotel-style-room", "studio-room", "apartment-building"], status: "paused", publishedDaysAgo: 6, views: 58, description: "Furnished studio with AC and a kitchenette, ten minutes from Manyata Tech Park." },
      { title: "Twin-sharing PG for students", type: "pg", sharing: "2_sharing", rent: 7500, deposit: 7500, locality: "Marathahalli", geo: null, gender: "male", furnishing: "furnished", food: true, amenities: ["wifi"], photos: ["hostel-twin-room"], status: "draft", publishedDaysAgo: 0, views: 0, description: "" },
    ] as const;
    const websiteListings: { id: string; views: number; publishedAt: number }[] = [];
    for (const a of adverts) {
      const publishedAt = new Date(nowMs - a.publishedDaysAgo * DAY);
      const draft = a.status === "draft";
      const p = await repos.properties.create({
        ownerId: uid,
        type: a.type,
        sharing: a.sharing,
        title: a.title,
        rent: a.rent,
        deposit: a.deposit,
        location: { city: "Bengaluru", locality: a.locality, address: "", geo: a.geo },
        photos: sitePhotos(...a.photos),
        availableFor: a.gender,
        contact,
        furnishing: a.furnishing,
        food: a.food,
        amenities: [...a.amenities],
        electricity: draft ? null : "included",
        availableFrom: null,
        description: a.description,
        status: a.status,
        publishedAt: draft ? null : publishedAt,
        expiresAt: draft ? null : new Date(publishedAt.getTime() + 15 * DAY),
        availabilityConfirmedAt: null,
        viewCount: 0,
        ratingSummary: emptySummary(),
        unitId: null,
        availableBeds: null,
        adminBlocked: false,
        adminBlockReason: null,
        featuredUntil: null,
        createdAt: publishedAt,
        updatedAt: publishedAt,
      });
      if (!draft) websiteListings.push({ id: p.id, views: a.views, publishedAt: publishedAt.getTime() });
    }

    // Views, as the Worker counts them: a total, the current period's and one number per day.
    data = await load();
    const viewed = [...websiteListings, ...data.listings.filter((p) => p.unitId !== null).map((p) => ({ id: p.id, views: 12 + pick(p.id, 30), publishedAt: nowMs - 2 * DAY }))];
    for (const v of viewed) {
      const days = Math.max(1, Math.min(15, Math.ceil((nowMs - v.publishedAt) / DAY)));
      const daily: Record<string, number> = {};
      let left = v.views;
      for (let i = days - 1; i >= 0 && left > 0; i--) {
        const n = i === 0 ? left : Math.min(left, Math.max(1, Math.round((v.views / days) * (0.5 + pick(`${v.id}${i}`, 100) / 100))));
        daily[utcDayKey(nowMs - i * DAY)] = n;
        left -= n;
      }
      await admin.doc(`properties/${v.id}`).update({ totalViews: v.views, periodViews: v.views, dailyViews: daily });
    }
  } finally {
    // Whatever happened, what exists is written down, so it can be removed.
    const paths = await written(admin, uid);
    mkdirSync(".seed", { recursive: true });
    writeFileSync(manifestPath, JSON.stringify({ project, uid, email, at: new Date().toISOString(), addedVisitSlots: !hadSlots, paths }, null, 1));
    log(`${paths.length} records are listed in ${manifestPath}`);
  }
  const final = await load();
  log(`Done: ${final.buildings.length} properties, ${final.units.length} rooms, ${final.tenancies.length} tenants (${final.tenancies.filter((t) => t.leftAt === null).length} staying), ${final.listings.length} listings.`);
}

/** Every document the account owns in the seed's collections, with their subcollections. */
async function written(admin: AdminDb, uid: string): Promise<string[]> {
  const paths: string[] = [];
  for (const c of OWNED) {
    for (const d of (await admin.collection(c).where("ownerId", "==", uid).get()).docs) {
      for (const sub of await d.ref.listCollections()) for (const s of (await sub.get()).docs) paths.push(s.ref.path);
      paths.push(d.ref.path);
    }
  }
  return paths;
}

async function remove(admin: AdminDb, uid: string, manifestPath: string): Promise<void> {
  let manifest: { paths: string[]; addedVisitSlots?: boolean };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    throw new Error(`Nothing to remove: ${manifestPath} doesn't exist (the seed writes it).`);
  }
  let gone = 0;
  for (let i = 0; i < manifest.paths.length; i += 400) {
    const batch = admin.batch();
    for (const p of manifest.paths.slice(i, i + 400)) batch.delete(admin.doc(p));
    await batch.commit();
    gone += Math.min(400, manifest.paths.length - i);
  }
  if (manifest.addedVisitSlots) await admin.doc(`users/${uid}`).update({ "ownerSettings.visitSlots": FieldValue.delete() });
  rmSync(manifestPath);
  log(`Removed ${gone} records${manifest.addedVisitSlots ? " and the visiting hours the seed had added" : ""}.`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

export {};
