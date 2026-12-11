import type { Count } from "@/types/api";

const IN = new Intl.NumberFormat("en-IN");

/** Indian digit grouping; "—" when the count couldn't be taken. */
export const fmtCount = (n: Count) => (n == null ? "—" : IN.format(n));

/** "12:04 pm" in India time. */
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
