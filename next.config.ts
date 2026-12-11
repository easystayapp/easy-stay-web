import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The web-only enquiry inbox is off (spec §12): contact is call or WhatsApp, as in the app.
  async redirects() {
    return [
      { source: "/inbox", destination: "/profile", permanent: false },
      { source: "/inbox/:id", destination: "/profile", permanent: false },
    ];
  },
  async headers() {
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return ["/manage/:path*", "/my-listings/:path*", "/profile/:path*", "/saved", "/notifications", "/owner/:path*", "/login", "/welcome", "/search"].map((source) => ({ source, headers: noindex }));
  },
};

export default nextConfig;
