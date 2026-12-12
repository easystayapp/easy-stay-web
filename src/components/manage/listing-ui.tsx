import { Pill } from "@/components/admin/ui";
import type { ListingStatus } from "@/lib/domain/types";

const STATUS: Record<ListingStatus, { label: string; tone: "green" | "amber" | "blue" | "gray" }> = {
  active: { label: "Active", tone: "green" },
  expired: { label: "Expired", tone: "amber" },
  rented: { label: "Rented", tone: "blue" },
  paused: { label: "Paused", tone: "gray" },
  draft: { label: "Draft", tone: "gray" },
};

/** Where a marketplace listing stands; a listing EasyStay blocked says so instead. */
export const ListingStatusPill = ({ status, blocked = false }: { status: ListingStatus; blocked?: boolean }) =>
  blocked ? <Pill tone="red">Blocked by EasyStay</Pill> : <Pill tone={STATUS[status].tone}>{STATUS[status].label}</Pill>;
