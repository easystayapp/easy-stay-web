/** Reports from "Report this listing" (admin guide §4.6). The reporter is never shown. */
import { DomainError } from "@/lib/domain/errors";
import type { AdminReportGroup } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Case } from "@/lib/domain/ops";
import { PATHS, type BatchOp, type Repositories } from "../../repositories/types";
import { audit, notify, requireAdmin } from "./guard";
import { chunked, listingRow, ms, propertiesRaw, str, text, type Raw } from "./team-shared";

const reportsRaw = (repos: Repositories) => repos.docs<Raw>("reports");

export async function listOpenReports(repos: Repositories, auth: AuthUser): Promise<{ items: AdminReportGroup[] }> {
  await requireAdmin(repos, auth);
  const rows = await reportsRaw(repos).query({ where: [["status", "==", "OPEN"]], limit: 500 });
  const groups = new Map<string, Raw[]>();
  for (const r of rows) {
    const pid = String(r.propertyId ?? "");
    if (pid) groups.set(pid, [...(groups.get(pid) ?? []), r]);
  }
  const listings = new Map((await propertiesRaw(repos).getMany([...groups.keys()])).map((p) => [p.id, listingRow(p)]));
  const items = [...groups].map(([propertyId, list]) => {
    const reports = list
      .map((r) => ({ id: r.id, reason: String(r.reason ?? "OTHER"), text: str(r.text) ?? "", createdAt: ms(r.createdAt) ?? 0 }))
      .sort((a, b) => b.createdAt - a.createdAt);
    return { propertyId, listing: listings.get(propertyId) ?? null, count: reports.length, latestAt: reports[0]?.createdAt ?? 0, reports };
  });
  return { items: items.sort((a, b) => b.latestAt - a.latestAt) };
}

/** What the reporter reads on a case closed from here: the note typed on this page is the team's own. */
const CLOSED_RESOLUTION = "Reviewed and closed by the EasyStay team.";

/**
 * Marks every open report on the listing DONE, with who handled it and when. A report made on
 * the website also has a case with the same id (see `fileCase`): that case is resolved in the
 * same write, so it doesn't stay in the Cases queue, and its reporter is told.
 */
export async function closeReports(repos: Repositories, auth: AuthUser, propertyId: string, body: { note?: unknown }) {
  await requireAdmin(repos, auth);
  const note = text(body.note, 300);
  const open = await reportsRaw(repos).query({ where: [["propertyId", "==", propertyId], ["status", "==", "OPEN"]], limit: 200 });
  if (!open.length) throw new DomainError("conflict", "There are no open reports on this listing.");
  const now = Date.now();
  const twins = new Map((await repos.docs<Case>(PATHS.cases).getMany(open.map((r) => r.id))).filter((c) => c.status === "open" || c.status === "acknowledged").map((c) => [c.id, c]));
  const pairs = open.map((r): BatchOp[] => {
    const c = twins.get(r.id);
    return [
      { op: "merge", path: "reports", id: r.id, data: { status: "DONE", handledBy: auth.uid, handledAt: now, ...(note ? { note } : {}) } },
      ...(c
        ? [{ op: "merge" as const, path: PATHS.cases, id: c.id, data: { status: "resolved", resolution: CLOSED_RESOLUTION, resolvedAt: now, acknowledgedAt: c.acknowledgedAt ?? now, assigneeId: c.assigneeId ?? auth.uid, updatedAt: now } }]
        : []),
    ];
  });
  // A report and its case always land in the same write (200 pairs fit in one).
  for (const part of chunked(pairs, 200)) await repos.batch(part.flat());
  await audit(repos, { actorId: auth.uid, action: "report.close", targetType: "property", targetId: propertyId, before: open.length, after: "DONE", note: note || null });
  await Promise.all([...twins.values()].map((c) => notify(repos, { userId: c.reporterId, type: "case_update", title: "Your report was reviewed", body: CLOSED_RESOLUTION, href: "/profile/reports" })));
  return { ok: true, closed: open.length };
}
