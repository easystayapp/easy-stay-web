import { beforeEach } from "vitest";

process.env.DATA_BACKEND = "memory";
process.env.DEMO_SEED = "0";
process.env.EASYSTAY_WORKER_URL = "off";

beforeEach(() => {
  // A fresh in-memory database for every test.
  delete (globalThis as { __easyStayMemory?: unknown }).__easyStayMemory;
  delete (globalThis as { __easyStayRepos?: unknown }).__easyStayRepos;
  delete (globalThis as { __easyStayDocs?: unknown }).__easyStayDocs;
  delete (globalThis as { __easyStayAdminMemo?: unknown }).__easyStayAdminMemo; // admin counts kept in memory (ops/memo.ts)
});
