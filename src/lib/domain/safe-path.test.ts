import { expect, test } from "vitest";
import { safeInternalPath } from "./safe-path";

test("a path on this site is kept as it is", () => {
  for (const ok of ["/", "/profile", "/manage/listings/abc123?tab=stats#views", "/search?q=pg%20in%20gachibowli&city=Hyderabad", "/properties/sunrise-pg-kukatpally-hyderabad", "/a//b", "/claim/tok_en-1.2~3", "/search?next=https://evil.example/"]) {
    expect(safeInternalPath(ok)).toBe(ok);
  }
});

test("nothing given goes home", () => {
  for (const none of [null, "", " "]) expect(safeInternalPath(none)).toBe("/");
});

test("another site, however it is spelled, goes home", () => {
  for (const bad of [
    "https://evil.example/",
    "http://evil.example",
    "//evil.example",
    "//evil.example/path",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\\/evil.example",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "evil.example",
    "profile",
    "./profile",
    "../profile",
    "?next=/profile",
    "#/profile",
    " /profile",
    " //evil.example",
    "@evil.example",
    "https:/evil.example",
  ]) {
    expect([bad, safeInternalPath(bad)]).toEqual([bad, "/"]);
  }
});

test("backslashes and control characters, raw or percent-encoded, go home", () => {
  for (const bad of [
    "/profile\\x",
    "/a\tb",
    "/a\nb",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    "/a\u0000b",
    "/a\u007fb",
    "/a\u0085b",
    "/%09/evil.example",
    "/%0a/evil.example",
    "/%0D%0Aset-cookie:x=1",
    "/%00",
    "/%5Cevil.example",
    "/%5c%5cevil.example",
    "/a%7fb",
    // Not valid percent-encoding: can't be told what it would decode to.
    "/search?q=100%",
    "/%E0%A4%A",
  ]) {
    expect([bad, safeInternalPath(bad)]).toEqual([bad, "/"]);
  }
});
