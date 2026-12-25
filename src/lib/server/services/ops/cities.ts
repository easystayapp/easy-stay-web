/**
 * Cities and their localities: what owners choose from when listing and what seekers search in.
 * A city's canonical `name` is stored on every listing in it, so it is fixed once made; the
 * short `label` shown on the site can change freely.
 */
import { DomainError } from "@/lib/domain/errors";
import type { City } from "@/lib/domain/content";
import type { AdminCities, AdminCity } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { propertiesRaw, text } from "./team-shared";

const MAX_LOCALITIES = 600;
const MAX_POPULAR = 12;
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/** Trimmed, no blanks, no repeats (whatever the capitals), in the order given. */
function names(v: unknown, max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const s = text(x, 60).replace(/\s+/g, " ");
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out.slice(0, max);
}

export async function listAdminCities(repos: Repositories, auth: AuthUser): Promise<AdminCities> {
  await requireAdmin(repos, auth);
  const [cities, app] = await Promise.all([repos.content.listCities(), repos.content.getDoc("app")]);
  const counts = await Promise.all(cities.map((c) => propertiesRaw(repos).count([["city", "==", c.name]])));
  const defaultId = app?.defaultCityId ?? cities.find((c) => c.active)?.id ?? null;
  return { items: cities.map((c, i): AdminCity => ({ ...c, listings: counts[i], isDefault: c.id === defaultId })) };
}

/** Body: { label, name?, state, localities, popular, order, active }. `id` edits that city; without it one is added. */
export async function saveCity(repos: Repositories, auth: AuthUser, id: string | null, body: Record<string, unknown>): Promise<AdminCities> {
  await requireAdmin(repos, auth);
  const cities = await repos.content.listCities();
  const cur = id ? cities.find((c) => c.id === id) : undefined;
  if (id && !cur) throw new DomainError("not_found", "City not found.");
  const errors: Record<string, string> = {};
  const label = text(body.label, 40);
  if (label.length < 2) errors.label = "Enter the city’s name.";
  const name = cur ? cur.name : text(body.name, 80) || label;
  const state = text(body.state, 40);
  if (state.length < 2) errors.state = "Enter the state.";
  const localities = names(body.localities, MAX_LOCALITIES);
  if (localities.length === 0) errors.localities = "Add at least one locality.";
  const known = new Map(localities.map((l) => [l.toLowerCase(), l]));
  const popular = names(body.popular, MAX_POPULAR).flatMap((p) => known.get(p.toLowerCase()) ?? []);
  const order = Number.isFinite(Number(body.order)) ? Math.max(0, Math.min(999, Math.trunc(Number(body.order)))) : (cur?.order ?? cities.length + 1);
  const active = typeof body.active === "boolean" ? body.active : (cur?.active ?? true);
  const newId = cur?.id ?? slug(label);
  if (!cur && !newId) errors.label = "Use letters or numbers in the name.";
  const others = cities.filter((c) => c.id !== cur?.id);
  if (others.some((c) => c.label.toLowerCase() === label.toLowerCase() || c.name.toLowerCase() === name.toLowerCase() || c.id === newId)) errors.label = "This city is already in the list.";
  const app = await repos.content.getDoc("app");
  const isDefault = cur && (app?.defaultCityId ?? cities.find((c) => c.active)?.id) === cur.id;
  if (isDefault && !active) errors.active = "This is the default city. Make another city the default first.";
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);

  const city: City = { id: newId, name, label, state, localities, popular, order, active };
  await repos.content.upsertCity(city);
  await audit(repos, {
    actorId: auth.uid, action: cur ? "city.edit" : "city.add", targetType: "city", targetId: city.id,
    before: cur ? { label: cur.label, localities: cur.localities.length, active: cur.active } : null,
    after: { label, localities: localities.length, active },
  });
  return listAdminCities(repos, auth);
}

/** The city a new visitor sees first. */
export async function setDefaultCity(repos: Repositories, auth: AuthUser, id: string): Promise<AdminCities> {
  await requireAdmin(repos, auth);
  const city = (await repos.content.listCities()).find((c) => c.id === id);
  if (!city) throw new DomainError("not_found", "City not found.");
  if (!city.active) throw new DomainError("conflict", "Turn this city on before making it the default.");
  const app = await repos.content.getDoc("app");
  await repos.content.putDoc("app", { greetings: { pg: "", room: "", flat: "", hotel: "" }, ...app, defaultCityId: id });
  await audit(repos, { actorId: auth.uid, action: "city.default", targetType: "city", targetId: id, before: app?.defaultCityId ?? null, after: id });
  return listAdminCities(repos, auth);
}

/** Only a city with no listings, and never the default. A city with listings is turned off instead. */
export async function deleteCity(repos: Repositories, auth: AuthUser, id: string): Promise<AdminCities> {
  await requireAdmin(repos, auth);
  const cities = await repos.content.listCities();
  const city = cities.find((c) => c.id === id);
  if (!city) throw new DomainError("not_found", "City not found.");
  const app = await repos.content.getDoc("app");
  if ((app?.defaultCityId ?? cities.find((c) => c.active)?.id) === id) throw new DomainError("conflict", "This is the default city. Make another city the default first.");
  const listings = await propertiesRaw(repos).count([["city", "==", city.name]]);
  if (listings > 0) throw new DomainError("conflict", `${listings === 1 ? "1 listing is" : `${listings} listings are`} in ${city.label}. Turn the city off instead: it stops being offered, and those listings keep working.`);
  await repos.content.deleteCity(id);
  await audit(repos, { actorId: auth.uid, action: "city.delete", targetType: "city", targetId: id, before: { label: city.label, localities: city.localities.length }, after: null });
  return listAdminCities(repos, auth);
}
