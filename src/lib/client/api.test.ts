import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for Firebase Auth that restores a saved sign-in only when asked to. */
const session = vi.hoisted(() => {
  const state = {
    configured: true,
    saved: null as { getIdToken: () => Promise<string> } | null,
    currentUser: null as { getIdToken: () => Promise<string> } | null,
    restore: () => {},
    ready: Promise.resolve(),
    reset() {
      state.configured = true;
      state.saved = null;
      state.currentUser = null;
      state.ready = new Promise<void>((resolve) => {
        state.restore = () => {
          state.currentUser = state.saved;
          resolve();
        };
      });
    },
  };
  return state;
});

vi.mock("./firebase-auth", () => ({
  firebaseConfigured: () => session.configured,
  firebaseAuth: () => ({
    get currentUser() {
      return session.currentUser;
    },
    authStateReady: () => session.ready,
  }),
}));

import { api } from "./api";

const fetchMock = vi.fn();
const sentHeaders = () => fetchMock.mock.calls[0][1].headers as Record<string, string>;

beforeEach(() => {
  session.reset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api requests on a fresh page load", () => {
  it("waits for the saved sign-in, so the request is sent as that person", async () => {
    session.saved = { getIdToken: async () => "owner-token" };

    const pending = api.property("p1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled();

    session.restore();
    await pending;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentHeaders().Authorization).toBe("Bearer owner-token");
  });

  it("sends no sign-in for a visitor who isn't logged in", async () => {
    session.restore();
    await api.property("p1");
    expect(sentHeaders().Authorization).toBeUndefined();
  });

  it("doesn't touch Firebase when it isn't configured", async () => {
    session.configured = false;
    await api.property("p1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentHeaders().Authorization).toBeUndefined();
  });
});
