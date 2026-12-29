import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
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
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return ["/manage/:path*", "/my-listings/:path*", "/profile/:path*", "/saved", "/notifications", "/owner/:path*", "/login", "/welcome", "/search"].map((source) => ({ source, headers: noindex }));
  },
};

export default nextConfig;
