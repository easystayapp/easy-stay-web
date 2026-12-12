import { describe, expect, test } from "vitest";
import { GENDER, SIZE, TYPE } from "@/lib/server/repositories/firestore/schema";
import {
  ALERT_TYPES,
  DEFAULT_ALERT_KM,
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
  type AlertPrefs,
} from "./alerts";

const MMR = "Mumbai Metropolitan Region (MMR)";
const cities = [
  { name: "Hyderabad", localities: ["Gachibowli (Telecom Nagar)", "Madhapur", "Kondapur", "Kukatpally"] },
  { name: MMR, localities: ["Andheri", "Powai"] },
];

/** A map exactly as the app's `alertPrefsToFirestore` writes it. */
const stored = {
  enabled: true,
  city: "Hyderabad",
  localities: ["Gachibowli (Telecom Nagar)", "Madhapur"],
  nearMe: null,
  types: ["PG_HOSTEL", "FLAT"],
  maxRent: 12000,
  gender: "FEMALE",
  sizes: ["SHARING_2", "BHK_1"],
  frequency: "DAILY",
};

const prefs: AlertPrefs = {
  enabled: true,
  city: "Hyderabad",
  localities: ["Gachibowli (Telecom Nagar)", "Madhapur"],
  nearMe: null,
  types: ["pg", "flat"],
  maxRent: 12000,
  gender: "female",
  sizes: ["2_sharing", "1bhk"],
  frequency: "daily",
};

describe("the stored map", () => {
  test("reads what the app writes, and writes it back unchanged", () => {
    expect(alertPrefsFromFirestore(stored)).toEqual(prefs);
    expect(alertPrefsToFirestore(prefs)).toEqual(stored);
    expect(alertPrefsToFirestore(alertPrefsFromFirestore(stored)!)).toEqual(stored);
  });

  test("Near me round-trips as { lat, lng, km } with no localities", () => {
    const near = { ...stored, localities: [], nearMe: { lat: 17.4401, lng: 78.3489, km: 5 } };
    const read = alertPrefsFromFirestore(near)!;
    expect(read.nearMe).toEqual({ lat: 17.4401, lng: 78.3489, km: 5 });
    expect(alertPrefsToFirestore(read)).toEqual(near);
  });

  test("always writes every key, so the old map is replaced whole", () => {
    const out = alertPrefsToFirestore(defaultAlertPrefs(MMR));
    expect(Object.keys(out).sort()).toEqual(["city", "enabled", "frequency", "gender", "localities", "maxRent", "nearMe", "sizes", "types"]);
    expect(out).toEqual({ enabled: false, city: MMR, localities: [], nearMe: null, types: [], maxRent: null, gender: null, sizes: [], frequency: "INSTANT" });
  });

  test("the city is stored by its canonical name, as listings store it", () => {
    expect(alertPrefsToFirestore({ ...prefs, city: MMR, localities: ["Powai"] }).city).toBe(MMR);
  });

  test("uses the same codes as listings", () => {
    for (const t of ALERT_TYPES) expect(alertPrefsToFirestore({ ...prefs, types: [t] }).types).toEqual([TYPE.out(t)]);
    for (const s of alertSizesFor([])) expect(alertPrefsToFirestore({ ...prefs, sizes: [s] }).sizes).toEqual([SIZE.out(s)]);
    for (const g of ["male", "female"] as const) expect(alertPrefsToFirestore({ ...prefs, gender: g }).gender).toBe(GENDER.out(g));
  });

  test("nothing stored, or not a map, reads as never set up", () => {
    for (const v of [undefined, null, "on", 1, []]) expect(alertPrefsFromFirestore(v)).toBeNull();
  });

  test("reads a damaged map safely", () => {
    const read = alertPrefsFromFirestore({
      enabled: "yes",
      city: 7,
      localities: ["A", 2, "B", "C", "D"],
      nearMe: { lat: "17", lng: 78 },
      types: ["HOTEL", "ROOM", "ROOM"],
      maxRent: "9000",
      gender: "ANYONE",
      sizes: ["BHK_9", "RK_1"],
      frequency: "HOURLY",
    })!;
    expect(read).toEqual({ ...defaultAlertPrefs(""), localities: ["A", "B", "C"], types: ["room"], sizes: ["1rk"] });
  });

  test("a radius the website doesn't offer falls back to 10 km", () => {
    expect(DEFAULT_ALERT_KM).toBe(10);
    expect(alertPrefsFromFirestore({ ...stored, nearMe: { lat: 17, lng: 78, km: 25 } })!.nearMe?.km).toBe(10);
  });
});

describe("localities or Near me, one at a time", () => {
  const both: AlertPrefs = { ...prefs, nearMe: { lat: 17.44, lng: 78.35, km: 10 } };

  test("with Near me set the localities are written empty", () => {
    expect(alertPrefsToFirestore(both)).toMatchObject({ localities: [], nearMe: { lat: 17.44, lng: 78.35, km: 10 } });
  });

  test("a stored map with both reads as Near me", () => {
    expect(alertPrefsFromFirestore({ ...stored, nearMe: { lat: 17.44, lng: 78.35, km: 2 } })).toMatchObject({ localities: [], nearMe: { km: 2 } });
  });

  test("saving for one way clears the other", () => {
    expect(forAlertArea(both, "nearMe")).toMatchObject({ localities: [], nearMe: both.nearMe });
    expect(forAlertArea(both, "localities")).toMatchObject({ localities: prefs.localities, nearMe: null });
  });

  test("both at once is refused", () => {
    expect(validateAlertPrefs(both, cities)).toBe("Choose localities or Near me, not both.");
    expect(validateAlertPrefs(forAlertArea(both, "nearMe"), cities)).toBeNull();
    expect(validateAlertPrefs(forAlertArea(both, "localities"), cities)).toBeNull();
  });
});

describe("limits", () => {
  const ok = (p: Partial<AlertPrefs>) => validateAlertPrefs({ ...prefs, ...p }, cities);

  test("what the form normally saves is accepted", () => {
    expect(ok({})).toBeNull();
    expect(ok({ localities: [], types: [], sizes: [], maxRent: null, gender: null })).toBeNull();
    expect(ok({ localities: [], nearMe: { lat: 17.44, lng: 78.35, km: 10 } })).toBeNull();
  });

  test("a city from the list is needed", () => {
    expect(ok({ city: "" })).toBe("Choose a city.");
    expect(ok({ city: "Mumbai", localities: [] })).toBe("Choose a city."); // the short label is not what listings store
    expect(ok({ city: MMR, localities: ["Powai"] })).toBeNull();
  });

  test("at most 3 localities, all from that city's list", () => {
    expect(ok({ localities: ["Madhapur", "Kondapur", "Kukatpally"] })).toBeNull();
    expect(ok({ localities: ["Gachibowli (Telecom Nagar)", "Madhapur", "Kondapur", "Kukatpally"] })).toBe("Choose up to 3 localities.");
    expect(ok({ localities: ["Powai"] })).toBe("Choose localities from the list for this city.");
    expect(ok({ localities: ["Gachibowli"] })).toBe("Choose localities from the list for this city."); // exactly as in the list
  });

  test("the radius is 2, 5 or 10 km and the position must be real", () => {
    for (const km of [2, 5, 10] as const) expect(ok({ localities: [], nearMe: { lat: 17, lng: 78, km } })).toBeNull();
    expect(ok({ localities: [], nearMe: { lat: 17, lng: 78, km: 3 as 2 } })).toBe("Choose 2, 5 or 10 km.");
    expect(ok({ localities: [], nearMe: { lat: Number.NaN, lng: 78, km: 10 } })).toBe(NEAR_ME_NEEDED);
    expect(ok({ localities: [], nearMe: { lat: 117, lng: 78, km: 10 } })).toBe(NEAR_ME_NEEDED);
  });

  test("the budget is empty or from ₹500 to ₹10,00,000", () => {
    for (const maxRent of [500, 12000, 1_000_000]) expect(ok({ maxRent })).toBeNull();
    for (const maxRent of [0, 499, 1_000_001, 8000.5]) expect(ok({ maxRent })).toMatch(/budget/);
  });

  test("hotels and unknown sizes are not alert choices", () => {
    expect(ok({ types: ["hotel" as "pg"] })).toBe("Choose PG, room or flat.");
    expect(ok({ sizes: ["studio" as "1rk"] })).toMatch(/size/);
  });

  test("alerts that are off are saved as they are", () => {
    expect(validateAlertPrefs({ ...prefs, enabled: false, city: "", maxRent: 1 }, cities)).toBeNull();
  });
});

describe("editing", () => {
  test("changing the city drops the old city's localities", () => {
    expect(withAlertCity(prefs, MMR)).toMatchObject({ city: MMR, localities: [] });
    expect(withAlertCity(prefs, "Hyderabad")).toBe(prefs);
  });

  test("changing the types drops sizes that no longer apply", () => {
    expect(withAlertTypes(prefs, ["flat"])).toMatchObject({ types: ["flat"], sizes: ["1bhk"] });
    expect(withAlertTypes(prefs, [])).toMatchObject({ types: [], sizes: ["2_sharing", "1bhk"] });
    expect(alertSizesFor(["room"])).toEqual(["single_room", "1rk"]);
    expect(alertSizesFor([])).toHaveLength(12);
  });

  test("a typed budget", () => {
    expect([parseAlertRent(""), parseAlertRent("12,000"), parseAlertRent("₹ 9000 ")]).toEqual([null, 12000, 9000]);
  });
});
