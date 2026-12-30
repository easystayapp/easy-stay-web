/** Production and UAT are two Firebase projects: nothing of one may reach the other by default. */
import { afterEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { envName, prodProblem, uatProblem, withoutEnv } from "../../../scripts/lib/env";
import { isUatHost } from "@/lib/domain/hosts";
import { adminUrl } from "@/lib/seo";
import { proxy } from "@/proxy";
import { workerUrl } from "./services/events";

afterEach(() => vi.unstubAllEnvs());

test("scripts work on uat unless --env=prod says otherwise, and refuse a misspelt one", () => {
  expect([envName([]), envName(["--env=uat"]), envName(["--live", "--env=prod"])]).toEqual(["uat", "uat", "prod"]);
  for (const bad of [["--env=production"], ["--env"], ["--env="], ["--env=prod", "--env=uat"]]) expect(() => envName(bad)).toThrow();
  expect(withoutEnv(["a@b.c", "--env=prod", "--live"])).toEqual(["a@b.c", "--live"]);
});

const PROD = "easy-stay-b8014";
const key = (project_id: string) => Buffer.from(JSON.stringify({ project_id })).toString("base64");

test("a production file must be production's all through", () => {
  expect(prodProblem({ FIREBASE_PROJECT_ID: PROD, NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROD, FIREBASE_SERVICE_ACCOUNT: key(PROD), NEXT_PUBLIC_SITE_URL: "https://easystay.in" })).toBeNull();
  expect(prodProblem({})).toContain("not filled in");
  expect(prodProblem({ FIREBASE_PROJECT_ID: "es-uat" })).toContain("es-uat");
  expect(prodProblem({ FIREBASE_PROJECT_ID: PROD, NEXT_PUBLIC_SITE_URL: "https://uat.easystay.in" })).toContain("testing site");
  expect(prodProblem({ FIREBASE_PROJECT_ID: PROD, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "es-uat" })).toContain("NEXT_PUBLIC");
  expect(prodProblem({ FIREBASE_PROJECT_ID: PROD, FIREBASE_SERVICE_ACCOUNT: key(PROD), FIREBASE_CLIENT_EMAIL: "x@es-uat.iam.gserviceaccount.com" })).toContain("key belongs to es-uat");
});

test("testing settings with anything of production in them are refused", () => {
  const uat = { FIREBASE_PROJECT_ID: "es-uat", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "es-uat", FIREBASE_SERVICE_ACCOUNT: key("es-uat"), R2_BUCKET: "uat-photos", EASYSTAY_WORKER_URL: "https://easystay-worker-uat.x.workers.dev" };
  const prod = { R2_BUCKET_NAME: "photos" };
  expect(uatProblem(uat, prod)).toBeNull();
  expect(uatProblem({}, {})).toBeNull();
  expect(uatProblem({ ...uat, FIREBASE_PROJECT_ID: PROD })).toContain("production project");
  expect(uatProblem({ ...uat, NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROD })).toContain("production project");
  expect(uatProblem({ ...uat, FIREBASE_CLIENT_EMAIL: `x@${PROD}.iam.gserviceaccount.com` })).toContain("key belongs to");
  expect(uatProblem({ ...uat, R2_BUCKET: "photos" }, prod)).toContain("production's bucket");
  expect(uatProblem({ ...uat, EASYSTAY_WORKER_URL: "https://easystay-worker.easystayapp.workers.dev" })).toContain("Worker");
});

test("only the production project has a Worker by default", () => {
  vi.stubEnv("EASYSTAY_WORKER_URL", "");
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "");
  vi.stubEnv("FIREBASE_PROJECT_ID", "easy-stay-b8014");
  expect(workerUrl()).toContain("easystay-worker");
  vi.stubEnv("FIREBASE_PROJECT_ID", "es-uat");
  expect(workerUrl()).toBeNull();
  vi.stubEnv("EASYSTAY_WORKER_URL", "https://uat-worker.example/");
  expect(workerUrl()).toBe("https://uat-worker.example");
});

/** Where the proxy sends a request: "public" (untouched), "404", or the page it serves instead. */
function served(host: string, path: string) {
  const res = proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }));
  const to = res.headers.get("x-middleware-rewrite");
  return res.status === 404 ? "404" : to ? new URL(to).pathname : "public";
}

test("each console address serves only the console, each site address never does", () => {
  for (const host of ["admin.easystay.in", "uat.admin.easystay.in", "admin.localhost:3000"]) {
    expect([served(host, "/"), served(host, "/login"), served(host, "/api/properties"), served(host, "/admin-site")]).toEqual(["/admin-site", "/admin-site/login", "404", "404"]);
    expect(served(host, "/api/admin/me")).toBe("public");
  }
  for (const host of ["easystay.in", "www.easystay.in", "uat.easystay.in", "localhost:3000", "x.admin.easystay.in"]) {
    expect([served(host, "/"), served(host, "/admin-site"), served(host, "/api/admin/me")]).toEqual(["public", "404", "404"]);
  }
});

test("links to the console stay in the same environment", () => {
  for (const [site, admin] of [
    ["https://easystay.in", "https://admin.easystay.in/login"],
    ["https://www.easystay.in", "https://admin.easystay.in/login"],
    ["https://uat.easystay.in", "https://uat.admin.easystay.in/login"],
    ["http://localhost:3000", "http://admin.localhost:3000/login"],
  ]) {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
    expect(adminUrl("/login")).toBe(admin);
  }
  expect([isUatHost("uat.easystay.in"), isUatHost("uat.admin.easystay.in"), isUatHost("easystay.in"), isUatHost("admin.easystay.in")]).toEqual([true, true, false, false]);
});
