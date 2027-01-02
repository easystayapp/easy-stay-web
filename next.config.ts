import type { NextConfig } from "next";
import { ADMIN_HOST_PATTERN, UAT_HOST_PATTERN } from "./src/lib/domain/hosts";
import { photoRoot } from "./src/lib/domain/photos";

// Read when the site is built: changing R2_PUBLIC_URL needs a new deployment.
const photos = photoRoot(process.env.R2_PUBLIC_URL);

/** Firebase's own copy of its sign-in pages. */
const firebaseProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // For <Photo>, which runs in the browser too.
  env: { PHOTO_ROOT: photos?.href ?? "" },
  images: {
    // Only the public photo folder of our bucket: anything else is refused (400).
    remotePatterns: photos ? [{ protocol: "https", hostname: photos.hostname, port: photos.port, pathname: `${photos.pathname}**`, search: "" }] : [],
    // Each width of each photo is a paid transformation, so few widths, and none above the 1600 px uploads are cut to.
    deviceSizes: [640, 828, 1080, 1600],
    imageSizes: [64, 128, 256, 384],
    // A photo's address never changes what it shows (a new photo gets a new one): keep each size for a month.
    minimumCacheTTL: 31 * 24 * 60 * 60,
  },
  // Google and Apple sign-in on the site's own address, for browsers that block other sites' storage
  // (src/lib/client/redirect-sign-in.ts). Passed through, never redirected: Firebase requires that.
  async rewrites() {
    return firebaseProject ? [{ source: "/__/auth/:path*", destination: `https://${firebaseProject}.firebaseapp.com/__/auth/:path*` }] : [];
  },
  async redirects() {
    return [
      // The web-only enquiry inbox is off (spec §12): contact is call or WhatsApp, as in the app.
      { source: "/inbox", destination: "/profile", permanent: false },
      { source: "/inbox/:id", destination: "/profile", permanent: false },
      // The owner's side of the profile lives in the Manage dashboard; old links and bookmarks follow it there.
      { source: "/my-listings", destination: "/manage/listings", permanent: false },
      { source: "/my-listings/:path*", destination: "/manage/listings/:path*", permanent: false },
      // Owners no longer make QR posters: the team does (admin, To-Let board).
      { source: "/manage/listings/:id/poster", destination: "/manage/listings", permanent: false },
      { source: "/notifications", destination: "/manage/notifications", permanent: false },
      { source: "/owner/verification", destination: "/manage/verification", permanent: false },
      { source: "/profile/owner-settings", destination: "/manage/settings", permanent: false },
    ];
  },
  async headers() {
    // On every response. No Content-Security-Policy yet: it needs its own pass over every script,
    // style, image and connection the pages make (Firebase, R2, maps) before it can be switched on.
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      // Camera and location are used by the site's own pages only (photos, "near me"), never by an embed.
      { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(self)" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      { source: "/:path*", headers: security },
      // Nothing frames the site: no clickjacking. Except Firebase's sign-in helper, which works in a hidden frame.
      { source: "/((?!__/auth/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      // The admin console says nothing about where a link was followed from. src/proxy.ts sets the
      // same header there; a later rule replaces an earlier one, so it holds whichever is applied
      // last, and on the paths the proxy skips (static files).
      { source: "/:path*", has: [{ type: "host" as const, value: ADMIN_HOST_PATTERN }], headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // The testing site copies the real one: search engines must never list it.
      { source: "/:path*", has: [{ type: "host" as const, value: UAT_HOST_PATTERN }], headers: noindex },
      ...["/manage/:path*", "/my-listings/:path*", "/profile/:path*", "/saved", "/notifications", "/owner/:path*", "/login", "/welcome", "/search"].map((source) => ({ source, headers: noindex })),
    ];
  },
};

export default nextConfig;
