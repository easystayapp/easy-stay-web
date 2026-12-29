import { expect, test } from "vitest";
import { citySpellings, type City } from "./content";

const cities = [
  { id: "mumbai", name: "Mumbai Metropolitan Region (MMR)", label: "Mumbai" },
  { id: "pune", name: "Pune", label: "Pune" },
] as City[];

test("a city's spellings are its stored name and its label, as written and in lower and upper case", () => {
  expect(citySpellings("Mumbai", cities)).toEqual([
    "Mumbai Metropolitan Region (MMR)",
    "mumbai metropolitan region (mmr)",
    "MUMBAI METROPOLITAN REGION (MMR)",
    "Mumbai",
    "mumbai",
    "MUMBAI",
  ]);
});

test("the same spelling is listed once", () => {
  expect(citySpellings("Pune", cities)).toEqual(["Pune", "pune", "PUNE"]);
});

test("the city is found by its label or its stored name, whatever the letter case or outer spaces", () => {
  const mumbai = citySpellings("Mumbai", cities);
  expect(citySpellings(" mumbai ", cities)).toEqual(mumbai);
  expect(citySpellings("mumbai metropolitan region (mmr)", cities)).toEqual(mumbai);
});

test("no city, or one the catalog doesn't have, has no spellings: the caller reads every city", () => {
  expect(citySpellings("", cities)).toEqual([]);
  expect(citySpellings("Atlantis", cities)).toEqual([]);
  expect(citySpellings("Pune", [])).toEqual([]);
});
