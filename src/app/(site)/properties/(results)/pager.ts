/**
 * The pages a results pager offers: the first, the last, and the current one with two either
 * side; "gap" stands for the pages left out between them. A gap that would hide a single page
 * shows that page instead.
 */
export function pageWindow(page: number, pageCount: number, around = 2): (number | "gap")[] {
  const last = Math.max(1, Math.floor(pageCount) || 1);
  const current = Math.min(Math.max(1, Math.floor(page) || 1), last);
  const shown = new Set<number>([1, last]);
  for (let n = current - around; n <= current + around; n++) if (n >= 1 && n <= last) shown.add(n);
  const out: (number | "gap")[] = [];
  let prev = 0;
  for (const n of [...shown].sort((a, b) => a - b)) {
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push("gap");
    out.push(n);
    prev = n;
  }
  return out;
}
