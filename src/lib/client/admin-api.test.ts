import { afterEach, beforeEach, expect, test, vi } from "vitest";

const session = vi.hoisted(() => ({
  currentUser: null as { getIdToken: () => Promise<string> } | null,
}));

vi.mock("./firebase", () => ({
  firebaseAuth: () => ({
    get currentUser() {
      return session.currentUser;
    },
  }),
}));

import { ADMIN_OFFLINE, ADMIN_SESSION_EXPIRED, AdminApiError, adminFetch, ago, count, fieldProblem, monthName, ordinal, until } from "./admin-api";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 29, 6);
const fetchMock = vi.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let expired = 0;
const failure = (p: Promise<unknown>) => p.then(() => { throw new Error("it did not fail"); }, (e: unknown) => e as AdminApiError);

beforeEach(() => {
  session.currentUser = { getIdToken: async () => "token" };
  fetchMock.mockReset();
  expired = 0;
  const win = new EventTarget();
  win.addEventListener(ADMIN_SESSION_EXPIRED, () => expired++);
  vi.stubGlobal("window", win);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("ago counts whole units and keeps hours until two days have passed", () => {
  expect(ago(NOW - 20_000, NOW)).toBe("just now");
  expect(ago(NOW - 59.9 * 60_000, NOW)).toBe("59m ago");
  expect(ago(NOW - 1.9 * HOUR, NOW)).toBe("1h ago");
  expect(ago(NOW - 36 * HOUR, NOW)).toBe("36h ago"); // was "2d ago"
  expect(ago(NOW - 47.9 * HOUR, NOW)).toBe("47h ago");
  expect(ago(NOW - 48 * HOUR, NOW)).toBe("2d ago");
  expect(ago(NOW - 71 * HOUR, NOW)).toBe("2d ago");
});

test("until shows days once more than 48 hours are left or overdue", () => {
  expect(until(NOW + 5.9 * HOUR, NOW)).toBe("5h left");
  expect(until(NOW + 47 * HOUR, NOW)).toBe("47h left");
  expect(until(NOW + 71 * HOUR, NOW)).toBe("2d left");
  expect(until(NOW - 30 * 60_000, NOW)).toBe("0h overdue");
  expect(until(NOW - 30.5 * HOUR, NOW)).toBe("30h overdue");
  expect(until(NOW - 312 * HOUR, NOW)).toBe("13d overdue"); // was "312h overdue"
});

test("a successful call sends the token and returns the answer", async () => {
  fetchMock.mockResolvedValue(json(200, { ok: 1 }));
  await expect(adminFetch("/me")).resolves.toEqual({ ok: 1 });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/admin/me");
  expect(init.headers.Authorization).toBe("Bearer token");
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(expired).toBe(0);
});

test("a refusal carries the server's message, code and problems by field", async () => {
  fetchMock.mockResolvedValue(json(400, { error: { code: "invalid_input", message: "Check the form.", details: { name: "Enter a name." } } }));
  const e = await failure(adminFetch("/cities", { method: "POST", body: {} }));
  expect(e).toBeInstanceOf(AdminApiError);
  expect(e).toMatchObject({ status: 400, message: "Check the form.", code: "invalid_input", details: { name: "Enter a name." } });
  expect(expired).toBe(0);
});

test("a 401 from the API tells the console the session has ended; a 403 does not", async () => {
  fetchMock.mockResolvedValue(json(403, { error: { code: "forbidden", message: "Not allowed." } }));
  expect((await failure(adminFetch("/users"))).status).toBe(403);
  expect(expired).toBe(0);
  fetchMock.mockResolvedValue(json(401, { error: { code: "unauthenticated", message: "Sign in again." } }));
  expect((await failure(adminFetch("/users"))).status).toBe(401);
  expect(expired).toBe(1);
});

test("no connection reads as a plain message, not the browser's", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  const e = await failure(adminFetch("/users"));
  expect(e).toBeInstanceOf(AdminApiError);
  expect(e).toMatchObject({ status: 0, message: ADMIN_OFFLINE });
  expect(ADMIN_OFFLINE).toBe("Couldn’t reach EasyStay. Check your connection and try again.");
  expect(expired).toBe(0);
});

test("a token that can't be refreshed offline reads the same way", async () => {
  session.currentUser = { getIdToken: () => Promise.reject(Object.assign(new Error("Firebase: Error (auth/network-request-failed)."), { code: "auth/network-request-failed" })) };
  expect(await failure(adminFetch("/users"))).toMatchObject({ status: 0, message: ADMIN_OFFLINE });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(expired).toBe(0);
});

test("a sign-in Firebase has ended counts as a session that ended", async () => {
  session.currentUser = { getIdToken: () => Promise.reject(Object.assign(new Error("expired"), { code: "auth/user-token-expired" })) };
  expect((await failure(adminFetch("/users"))).status).toBe(401);
  expect(expired).toBe(1);
});

test("a call that hangs is given up after 20 seconds", async () => {
  vi.useFakeTimers();
  // Node's own AbortSignal.timeout runs on a real clock: stand in one the fake clock drives.
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
    return c.signal;
  });
  fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))));
  const pending = failure(adminFetch("/overview"));
  await vi.advanceTimersByTimeAsync(19_000);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1_500);
  expect(await pending).toMatchObject({ status: 0, message: ADMIN_OFFLINE });
  expect(timeout).toHaveBeenCalledWith(20_000);
  timeout.mockRestore();
});

test("a caller's own abort stays an abort", async () => {
  fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))));
  const mine = new AbortController();
  const pending = failure(adminFetch("/overview", { signal: mine.signal }));
  await Promise.resolve();
  await Promise.resolve();
  mine.abort();
  const e = (await pending) as unknown as Error;
  expect(e).not.toBeInstanceOf(AdminApiError);
  expect(e.name).toBe("AbortError");
});

test("a refused field shows its own problem; a bare code falls back to the message", () => {
  const top = "Enter the tenant’s name.";
  // Forms checked field by field send the words for each.
  const words = { name: "Enter the tenant’s name.", phone: "Enter a valid 10-digit mobile number." };
  expect(fieldProblem(words, "name", top)).toBe("Enter the tenant’s name.");
  expect(fieldProblem(words, "phone", top)).toBe("Enter a valid 10-digit mobile number."); // not the first field's message
  expect(fieldProblem(words, "rent", top)).toBeNull();
  // Single checks send a code beside the message that explains it.
  expect(fieldProblem({ number: "duplicate" }, "number", "Room 101 is already on this floor.")).toBe("Room 101 is already on this floor.");
  expect(fieldProblem(null, "number", "Request failed.")).toBeNull();
  expect(fieldProblem({}, "number", null)).toBeNull();
});

test("count names one thing in the singular and any other number in the plural", () => {
  expect(count(1, "payment")).toBe("1 payment");
  expect(count(0, "payment")).toBe("0 payments");
  expect(count(3, "property", "properties")).toBe("3 properties");
});

test("monthName reads a rent month key", () => {
  expect(monthName("202611")).toBe("Nov 2026");
  expect(monthName("202701")).toBe("Jan 2027");
});

test("ordinal names a day of the month", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "28th"]);
});
