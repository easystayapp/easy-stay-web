/** Reports from "Report this listing" (admin guide §4.6). The reporter is never shown. */
import { DomainError } from "@/lib/domain/errors";
import type { AdminReportGroup } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { listingRow, ms, propertiesRaw, str, text, type Raw } from "./team-shared";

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

/** Marks every open report on the listing DONE, with who handled it and when. */
export async function closeReports(repos: Repositories, auth: AuthUser, propertyId: string, body: { note?: unknown }) {
  await requireAdmin(repos, auth);
  const note = text(body.note, 300);
  const open = (await reportsRaw(repos).query({ where: [["propertyId", "==", propertyId]], limit: 200 })).filter((r) => r.status === "OPEN");
  if (!open.length) throw new DomainError("conflict", "There are no open reports on this listing.");
  const now = Date.now();
  await Promise.all(open.map((r) => reportsRaw(repos).merge(r.id, { status: "DONE", handledBy: auth.uid, handledAt: now, ...(note ? { note } : {}) })));
  await audit(repos, { actorId: auth.uid, action: "report.close", targetType: "property", targetId: propertyId, before: open.length, after: "DONE", note: note || null });
  return { ok: true, closed: open.length };
}
