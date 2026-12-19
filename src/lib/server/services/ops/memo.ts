/**
 * A short-lived, per-instance memo for admin-only figures (DEC-007: admin reads stay out of the
 * shared Data Cache and the CDN). Within `ttlMs` a key is answered from memory; callers that arrive
 * while it is being worked out share that one computation. `fresh` always starts a new computation,
 * so a recount asked for right after a change can't be handed an answer that began before it.
 */
interface Slot<T> {
  at: number;
  value: T;
}
interface Memo {
  done: Map<string, Slot<unknown>>;
  running: Map<string, { seq: number; promise: Promise<unknown> }>;
  /** Which computation last stored a key: an older one finishing late never overwrites a newer answer. */
  stored: Map<string, number>;
  seq: number;
}

const g = globalThis as unknown as { __easyStayAdminMemo?: Memo };
const memo = (): Memo => (g.__easyStayAdminMemo ??= { done: new Map(), running: new Map(), stored: new Map(), seq: 0 });

export function memoized<T>(
  key: string,
  ttlMs: number,
  compute: () => Promise<T>,
  { now = Date.now(), fresh = false }: { now?: number; fresh?: boolean } = {},
): Promise<T> {
  const m = memo();
  const hit = m.done.get(key) as Slot<T> | undefined;
  if (!fresh && hit && now - hit.at < ttlMs) return Promise.resolve(hit.value);
  const running = m.running.get(key);
  if (!fresh && running) return running.promise as Promise<T>;

  const seq = ++m.seq;
  // A failure is not kept: the next caller tries again.
  const promise = compute()
    .then((value) => {
      if ((m.stored.get(key) ?? 0) < seq) {
        m.done.set(key, { at: now, value });
        m.stored.set(key, seq);
      }
      return value;
    })
    .finally(() => {
      if (m.running.get(key)?.seq === seq) m.running.delete(key);
    });
  m.running.set(key, { seq, promise });
  return promise;
}

/** Drops a key (or every key starting with `prefix*`), so the next read works it out again. */
export function forgetMemo(key: string) {
  const m = memo();
  const prefix = key.endsWith("*") ? key.slice(0, -1) : null;
  for (const k of [...m.done.keys()]) if (prefix ? k.startsWith(prefix) : k === key) m.done.delete(k);
}

/** For tests: forget everything. */
export function resetMemo() {
  g.__easyStayAdminMemo = undefined;
}
