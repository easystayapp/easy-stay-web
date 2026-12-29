import { expect, test } from "vitest";
import { checkPropertyInput, type PropertyInput } from "./validation";

const photo = (n: number) => ({ url: `https://cdn.test/${n}.jpg`, path: `properties/o1/${n}.jpg` });
const valid: Record<keyof PropertyInput, unknown> = {
  type: "pg",
  sharing: "2_sharing",
  title: "Sunrise PG",
  rent: 8000,
  deposit: null,
  city: "Hyderabad",
  locality: "Gachibowli",
  address: "Road 1",
  geo: null,
  photos: [1, 2, 3, 4, 5, 6].map(photo),
  availableFor: "anyone",
  whatsapp: "",
  furnishing: null,
  food: false,
  amenities: [],
  electricity: null,
  availableFrom: null,
  description: "",
};
const check = (over: Partial<Record<keyof PropertyInput, unknown>>, mode: "draft" | "publish" = "publish", cities?: string[]) =>
  checkPropertyInput({ ...valid, ...over }, mode, cities ? { cities } : undefined);

test("a complete listing passes", () => {
  expect(check({}).errors).toEqual({});
});

test("amounts are plain digits: a number, or a string of digits", () => {
  for (const [given, rent] of [[8000, 8000], ["8000", 8000], [" 8,000 ", 8000], ["8000.4", 8000], [7999.6, 8000]] as const) {
    const r = check({ rent: given });
    expect([r.value.rent, r.errors.rent]).toEqual([rent, undefined]);
  }
});

test("anything else is refused, never read as another amount", () => {
  // "1e5" used to lose its "e" and become 15; "8k" became 8.
  for (const bad of ["1e5", "8k", "₹8000", "-5000", "80 00", "0x1F40", "8000.", ".5", "1.2.3", -1, Infinity, NaN, true, {}, [8000]]) {
    for (const mode of ["draft", "publish"] as const) {
      const r = check({ rent: bad, deposit: bad }, mode);
      expect([bad, r.value.rent, r.value.deposit]).toEqual([bad, null, null]);
      expect(r.errors.rent).toBe("Enter the rent in digits only.");
      expect(r.errors.deposit).toBe("Enter the deposit in digits only.");
    }
  }
});

test("an empty amount is still just empty", () => {
  for (const empty of [null, undefined, "", "  "]) {
    expect(check({ rent: empty, deposit: empty }, "draft").errors).toEqual({});
    expect(check({ rent: empty }).errors.rent).toBe("Enter the monthly rent.");
    expect(check({ deposit: empty }).errors.deposit).toBeUndefined();
  }
});

test("the city must be one EasyStay offers, where the caller knows them", () => {
  const cities = ["Hyderabad", "Bengaluru"];
  expect(check({ city: "Hyderabad" }, "publish", cities).errors.city).toBeUndefined();
  expect(check({ city: "Atlantis" }, "publish", cities).errors.city).toBe("Choose a city from the list.");
  expect(check({ city: "Atlantis" }, "draft", cities).errors.city).toBe("Choose a city from the list.");
  // Stored the way the catalog spells it, so the listing shows up under its city.
  expect(check({ city: " hyderabad " }, "publish", cities).value.city).toBe("Hyderabad");
  // A draft may still have no city.
  expect(check({ city: "" }, "draft", cities).errors.city).toBeUndefined();
  expect(check({ city: "" }, "publish", cities).errors.city).toBe("Enter the city.");
  // Not known to the caller (the browser form, a catalog that didn't load): not checked.
  expect(check({ city: "Atlantis" }).errors.city).toBeUndefined();
  expect(check({ city: "Atlantis" }, "publish", []).errors.city).toBeUndefined();
});
