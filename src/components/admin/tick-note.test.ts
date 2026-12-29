import { expect, test } from "vitest";
import { TICK_NOTE_MAX, TICK_NOTE_NEEDED, tickBody, tickNoteProblem } from "./tick-note";

test("giving the tick sends the note, trimmed, under the name that body uses", () => {
  expect(tickBody(true, "  Visited on Monday  ")).toEqual({ verified: true, note: "Visited on Monday" });
  expect(tickBody(true, "Called the owner", "verifiedNote")).toEqual({ verified: true, verifiedNote: "Called the owner" });
});

test("a note is cut at the length the server keeps", () => {
  expect((tickBody(true, "x".repeat(TICK_NOTE_MAX + 50)).note as string).length).toBe(TICK_NOTE_MAX);
});

test("taking the tick off, or leaving it off, sends no note", () => {
  expect(tickBody(false, "left over from before")).toEqual({ verified: false });
  expect(tickBody(false, "", "verifiedNote")).toEqual({ verified: false });
});

test("a refusal for the missing note is told apart from any other, under either name", () => {
  const refused = (details: Record<string, string> | null, message = "Say how this place was confirmed.") => Object.assign(new Error(message), { details });
  expect(tickNoteProblem(refused({ note: "required" }))).toBe("Say how this place was confirmed.");
  expect(tickNoteProblem(refused({ verifiedNote: "required" }))).toBe("Say how this place was confirmed.");
  expect(tickNoteProblem(refused({ title: "required" }))).toBeNull();
  expect(tickNoteProblem(refused(null))).toBeNull();
  expect(tickNoteProblem(new Error("Couldn’t reach EasyStay."))).toBeNull();
  expect(tickNoteProblem(refused({ note: "required" }, ""))).toBe(TICK_NOTE_NEEDED);
});
