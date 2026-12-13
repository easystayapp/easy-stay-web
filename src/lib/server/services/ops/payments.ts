/**
 * Fixing a plan payment the team recorded by mistake: correct its amount, UTR or paid date, or void
 * it (and restore it). Only the planPayments record changes, never the owner's plan: the plan and
 * months set users.plan's dates when the plan was activated, so they can't be edited here.
 *
 * Nothing is deleted. Each change needs a reason, is kept on the record (`history`, with the values
 * before and after) and goes to the audit log. `seen` is how many changes the form saw, so two
 * people fixing the same record can't overwrite each other.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { ms, str, text, withoutId, type Raw } from "./team-shared";

const DAY_MS = 86_400_000;
export const REASON_MAX = 300;

export type PaymentChange = {
  kind: "correct" | "void" | "restore";
  at: number;
  by: string;
  reason: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

export const historyOf = (p: Raw | null | undefined): PaymentChange[] => (Array.isArray(p?.history) ? (p.history as PaymentChange[]) : []);

type Fields = { amount: number; utr: string | null; paidOn: number | null };
const fieldsOf = (p: Raw): Fields => ({ amount: Number(p.amount ?? 0), utr: str(p.utr), paidOn: ms(p.paidOn) });

function reasonOf(v: unknown) {
  const reason = text(v, REASON_MAX);
  if (reason.length < 3) throw new DomainError("invalid_input", "Say why, so the team can see it later.", { reason: "required" });
  return reason;
}

function seenOf(v: unknown) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new DomainError("invalid_input", "Reload the payment, then try again.");
  return v;
}

type Outcome<T> = { error: "missing" | "changed" | "voided" | "not_voided" | "same" } | T;

function fail(error: string): never {
  if (error === "missing") throw new DomainError("not_found", "Payment record not found.");
  if (error === "changed") throw new DomainError("conflict", "Someone changed this payment while the form was open. Reload it and check before trying again.");
  if (error === "voided") throw new DomainError("conflict", "This payment is voided. Restore it first to correct it.");
  if (error === "already_voided") throw new DomainError("conflict", "This payment is already voided.");
  if (error === "not_voided") throw new DomainError("conflict", "This payment isn't voided.");
  throw new DomainError("invalid_input", "Nothing changed: the amount, UTR and date are the same as before.");
}

/** Body: { amount?, utr?, paidOn?, reason, seen }. Only the fields given are changed. */
export async function correctPayment(
  repos: Repositories,
  auth: AuthUser,
  id: string,
  body: { amount?: unknown; utr?: unknown; paidOn?: unknown; reason?: unknown; seen?: unknown },
  { now = Date.now() }: { now?: number } = {},
) {
  await requireAdmin(repos, auth);
  const reason = reasonOf(body.reason);
  const seen = seenOf(body.seen);
  const wanted: Partial<Fields> = {};
  if (body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) throw new DomainError("invalid_input", "Enter the amount paid in whole rupees.", { amount: "invalid" });
    wanted.amount = amount;
  }
  if (body.utr !== undefined) wanted.utr = text(body.utr, 40) || null;
  if (body.paidOn !== undefined) {
    const paidOn = Number(body.paidOn);
    if (!Number.isFinite(paidOn) || paidOn <= 0) throw new DomainError("invalid_input", "Enter the date it was paid.", { paidOn: "invalid" });
    if (paidOn > now + DAY_MS) throw new DomainError("invalid_input", "The paid date can’t be in the future.", { paidOn: "future" });
    wanted.paidOn = paidOn;
  }

  const outcome = await repos.docs<Raw>("planPayments").update<Outcome<{ before: Partial<Fields>; after: Partial<Fields>; uid: string }>>(id, (cur) => {
    if (!cur) return { result: { error: "missing" } };
    const history = historyOf(cur);
    if (history.length !== seen) return { result: { error: "changed" } };
    if (cur.voided === true) return { result: { error: "voided" } };
    const was = fieldsOf(cur);
    const keys = (Object.keys(wanted) as (keyof Fields)[]).filter((k) => wanted[k] !== was[k]);
    if (!keys.length) return { result: { error: "same" } };
    const before = Object.fromEntries(keys.map((k) => [k, was[k]])) as Partial<Fields>;
    const after = Object.fromEntries(keys.map((k) => [k, wanted[k]])) as Partial<Fields>;
    const change: PaymentChange = { kind: "correct", at: now, by: auth.uid, reason, before, after };
    return { next: { ...withoutId(cur), ...after, history: [...history, change] }, result: { before, after, uid: String(cur.uid ?? "") } };
  });
  if ("error" in outcome) fail(outcome.error);

  await audit(repos, { actorId: auth.uid, action: "payment.correct", targetType: "planPayment", targetId: id, before: outcome.before, after: outcome.after, note: reason });
  return { ok: true };
}

/** Body: { void: true | false, reason, seen }. A voided payment stays listed but counts towards no total. */
export async function setPaymentVoid(
  repos: Repositories,
  auth: AuthUser,
  id: string,
  body: { void?: unknown; reason?: unknown; seen?: unknown },
  { now = Date.now() }: { now?: number } = {},
) {
  await requireAdmin(repos, auth);
  if (typeof body.void !== "boolean") throw new DomainError("invalid_input", "Choose void or restore.");
  const voiding = body.void;
  const reason = reasonOf(body.reason);
  const seen = seenOf(body.seen);

  const outcome = await repos.docs<Raw>("planPayments").update<Outcome<{ ok: true }>>(id, (cur) => {
    if (!cur) return { result: { error: "missing" } };
    const history = historyOf(cur);
    if (history.length !== seen) return { result: { error: "changed" } };
    if (voiding && cur.voided === true) return { result: { error: "voided" } };
    if (!voiding && cur.voided !== true) return { result: { error: "not_voided" } };
    const change: PaymentChange = { kind: voiding ? "void" : "restore", at: now, by: auth.uid, reason };
    return { next: { ...withoutId(cur), voided: voiding, history: [...history, change] }, result: { ok: true } };
  });
  if ("error" in outcome) fail(outcome.error === "voided" && voiding ? "already_voided" : outcome.error);

  await audit(repos, { actorId: auth.uid, action: voiding ? "payment.void" : "payment.restore", targetType: "planPayment", targetId: id, before: { voided: !voiding }, after: { voided: voiding }, note: reason });
  return { ok: true };
}
