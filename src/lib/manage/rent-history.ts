/**
 * Rent history: every Mark paid and Undo of a month, with who did it and when (tenancies.rentLog,
 * which the rules only ever let grow). The owner, caretakers and the linked tenant read the same
 * lines. A port of the app's `rentChangeLine` and `Tenancy.changesOf`.
 */
import type { RentChange, Tenancy } from "./models";
import { upperMeridiem } from "@/lib/domain/format";

/** The changes of `month`, oldest first (as stored). */
export const rentChangesOf = (t: Pick<Tenancy, "rentLog">, month: string): RentChange[] => t.rentLog.filter((c) => c.month === month);

/** A month whose payment was ever taken back: worth a second look. */
export const everUndone = (changes: RentChange[]) => changes.some((c) => !c.paid);

/** "the owner", "Ravi (caretaker)", or "a caretaker" once that person was removed from the place. */
export function rentChangeBy(c: Pick<RentChange, "by">, ownerId: string, caretakers: Record<string, string>): string {
  if (c.by === ownerId) return "the owner";
  const name = caretakers[c.by];
  return name ? `${name} (caretaker)` : "a caretaker";
}

/** "03 Dec 2026, 10:42 AM". */
export const rentChangeWhen = (at: number) =>
  upperMeridiem(new Date(at).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }));

/** "Marked paid by the owner · 03 Dec 2026, 10:42 am" / "Marked not paid by Ravi (caretaker) · …". */
export const rentChangeLine = (c: RentChange, ownerId: string, caretakers: Record<string, string>) =>
  `${c.paid ? "Marked paid" : "Marked not paid"} by ${rentChangeBy(c, ownerId, caretakers)} · ${rentChangeWhen(c.at)}`;

/** "History · 2 changes". */
export const historyLabel = (n: number) => (n === 1 ? "History · 1 change" : `History · ${n} changes`);
