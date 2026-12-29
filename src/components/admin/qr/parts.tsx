"use client";

import { Pill } from "@/components/admin/ui";
import { buildingHref, listingHref } from "@/components/admin/field/parts";
import type { ListingFormBackend } from "@/components/manage/listing-form";
import { adminFetch } from "@/lib/client/admin-api";
import type { QrProperty, QrRow, QrTarget } from "@/types/api";

export const QR = "/qr";
export const qrHref = (code: string) => `${QR}/${encodeURIComponent(code)}`;
export const qrPrintHref = (by: { batch: string } | { code: string }) => `${QR}/print?${new URLSearchParams(by)}`;

/** Where the console manages a property: with the team's own while it is theirs, else with the owners'. */
export const propertyHref = (p: QrProperty) =>
  p.kind === "building" ? (p.team ? buildingHref(p.id) : `/buildings/${encodeURIComponent(p.id)}`) : p.team ? listingHref(p.id) : `/listings?id=${encodeURIComponent(p.id)}`;

export const assignQr = (code: string, t: QrTarget) => adminFetch(qrHref(code), { method: "PUT", body: { kind: t.kind, id: t.id } });

export function QrStatus({ row }: { row: QrRow }) {
  if (!row.target) return <Pill tone="amber">Not assigned</Pill>;
  return row.property ? <Pill tone="green">Assigned</Pill> : <Pill tone="red">Property deleted</Pill>;
}

/** Adding the property a blank code was scanned for: once saved the code is assigned to it, and its page opens. */
export function withQr(backend: ListingFormBackend, kind: QrTarget["kind"], code: string | null): ListingFormBackend {
  if (!code) return backend;
  return {
    ...backend,
    create: async (input, publish) => {
      const made = await backend.create(input, publish);
      // The property is saved either way: should this fail, the code's page still offers to assign it.
      await assignQr(code, { kind, id: made.id }).catch(() => {});
      return made;
    },
    publishedHref: () => qrHref(code),
  };
}
