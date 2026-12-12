import type { Count } from "@/types/api";

const IN = new Intl.NumberFormat("en-IN");

/** Indian digit grouping; "—" when the count couldn't be taken. */
export const fmtCount = (n: Count) => (n == null ? "—" : IN.format(n));
