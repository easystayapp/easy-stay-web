import { expect, test, vi } from "vitest";
import { _resetWarned, withIndexFallback } from "./index-fallback";

const missingIndex = Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/…"), { code: 9 });

test("uses the ordered query when its index exists", async () => {
  const plain = vi.fn(async () => "plain");
  expect(await withIndexFallback("q1", async () => "ordered", plain)).toBe("ordered");
  expect(plain).not.toHaveBeenCalled();
});

test("falls back to the plain query while the index isn't built, and says so once", async () => {
  _resetWarned();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const ordered = vi.fn(async () => Promise.reject(missingIndex));
  expect(await withIndexFallback("q2", ordered, async () => "plain")).toBe("plain");
  expect(await withIndexFallback("q2", ordered, async () => "plain")).toBe("plain");
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0])).toContain("q2");
  warn.mockRestore();
});

test("any other failure is not hidden", async () => {
  const plain = vi.fn(async () => "plain");
  const denied = Object.assign(new Error("7 PERMISSION_DENIED"), { code: 7 });
  await expect(withIndexFallback("q3", async () => Promise.reject(denied), plain)).rejects.toThrow("PERMISSION_DENIED");
  // FAILED_PRECONDITION for some other reason (not an index) is a real error too.
  const other = Object.assign(new Error("9 FAILED_PRECONDITION: transaction too old"), { code: 9 });
  await expect(withIndexFallback("q3", async () => Promise.reject(other), plain)).rejects.toThrow("too old");
  expect(plain).not.toHaveBeenCalled();
});
