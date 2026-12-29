import { NextResponse } from "next/server";
import { DomainError, HTTP_STATUS } from "@/lib/domain/errors";
import { verifyBearer, type AuthUser } from "./auth";
import { getRepositories, type Repositories } from "./repositories";
import { ensureUser } from "./services/users";

export interface RequestContext {
  req: Request;
  repos: Repositories;
  /** Verified caller, or null for anonymous requests. */
  auth: AuthUser | null;
}

type Handler<P> = (ctx: RequestContext, params: P) => Promise<unknown>;

/** For everything that may depend on who is asking, and for every error. */
const PRIVATE = "private, no-store";

function failure(err: unknown): NextResponse {
  // Errors are never stored by a browser or CDN, on a public route either.
  const headers = { "Cache-Control": PRIVATE };
  if (err instanceof DomainError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details ?? null } },
      { status: HTTP_STATUS[err.code], headers },
    );
  }
  console.error(err);
  return NextResponse.json(
    { error: { code: "internal", message: "Something went wrong. Please try again.", details: null } },
    { status: 500, headers },
  );
}

export interface RouteOptions {
  /**
   * For a write that changes nothing of the caller's and is sent on every page view (the view
   * counter): skip the extra call to Firebase Auth that every other write makes.
   */
  skipRevocationCheck?: boolean;
}

/**
 * The caller's network address as the platform reports it (Vercel sets x-forwarded-for itself and
 * drops what the client sent), or null when the server can't tell.
 */
export function clientAddress(req: Request): string | null {
  const first = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim();
  return first || null;
}

/**
 * Wraps a route handler: resolves repositories and the caller, serialises
 * the result as JSON and maps DomainErrors to HTTP responses. What it returns may depend
 * on who is asking, so it is marked private: no browser or CDN keeps it.
 */
export function route<P = Record<string, never>>(handler: Handler<P>, opts: RouteOptions = {}) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const repos = await getRepositories();
      // A write also checks that the session wasn't revoked (a banned or deleted account stops at
      // once, not when its token runs out). Reads skip that extra call to Firebase Auth.
      const read = req.method === "GET" || req.method === "HEAD";
      const auth = await verifyBearer(req.headers.get("authorization"), { checkRevoked: !read && !opts.skipRevocationCheck });
      if (auth) await ensureUser(repos, auth);
      const result = await handler({ req, repos, auth }, await ctx.params);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": PRIVATE } });
    } catch (err) {
      return failure(err);
    }
  };
}

/* ------------------------------------------------------------ public caching */

/** How long a shared cache (the CDN) may keep a public response, in seconds. */
export interface PublicCache {
  /** Answered from the cache without asking the server. */
  sMaxAge: number;
  /** After that: answered from the cache once more while a fresh copy is fetched. */
  staleWhileRevalidate: number;
}

/**
 * The longest any public response is served as fresh. A paused, expired or blocked listing has to
 * leave every list within about a minute, so nothing may claim more than this.
 */
export const MAX_S_MAXAGE = 60;

/**
 * Lists of listings (search, featured, top owners, suggestions) and a listing's ratings. The data
 * behind them is in the shared cache (src/lib/server/cache.ts), expired the moment Firestore
 * changes; but a CDN copy isn't, so it is kept short and never served stale: a change reaches
 * these within 10 s, and each refresh costs a cache read, not a Firestore query.
 */
export const LISTINGS_CACHE: PublicCache = { sMaxAge: 10, staleWhileRevalidate: 0 };
/** A listing's public ratings (see LISTINGS_CACHE). */
export const RATINGS_CACHE: PublicCache = { sMaxAge: 10, staleWhileRevalidate: 0 };
/** Cities and home content, edited rarely. */
export const CATALOG_CACHE: PublicCache = { sMaxAge: 60, staleWhileRevalidate: 600 };

export function publicCacheControl({ sMaxAge, staleWhileRevalidate }: PublicCache): string {
  const fresh = Math.max(0, Math.min(Math.floor(sMaxAge), MAX_S_MAXAGE));
  return `public, s-maxage=${fresh}, stale-while-revalidate=${Math.max(0, Math.floor(staleWhileRevalidate))}`;
}

/**
 * The Cache-Control for a response of a public route: shareable only for a successful read.
 * Anything else (a write, an error, a redirect) stays out of every cache.
 */
export function cacheControlFor(method: string, status: number, cache: PublicCache): string {
  const read = method === "GET" || method === "HEAD";
  return read && status === 200 ? publicCacheControl(cache) : PRIVATE;
}

/** A public request: no caller. What a handler can't see, its response can't depend on. */
export type PublicContext = Omit<RequestContext, "auth">;

/**
 * Wraps a public, non-personalised GET handler whose JSON is the same for every caller, and lets
 * the CDN keep it for `cache`. The sign-in token is not read at all (the handler gets no `auth`),
 * so a response can't vary by who asked, and a shared copy is safe to hand to anyone.
 * Never use it for anything that carries contact numbers, a person's own data, or admin or owner data.
 */
export function publicRoute<P = Record<string, never>>(cache: PublicCache, handler: (ctx: PublicContext, params: P) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const result = await handler({ req, repos: await getRepositories() }, await ctx.params);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": cacheControlFor(req.method, 200, cache) } });
    } catch (err) {
      return failure(err);
    }
  };
}

export function requireAuth(ctx: RequestContext): AuthUser {
  if (!ctx.auth) throw new DomainError("unauthenticated", "Please log in to continue.");
  return ctx.auth;
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new DomainError("invalid_input", "Invalid request body.");
  }
}
