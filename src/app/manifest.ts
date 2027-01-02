import type { MetadataRoute } from "next";
import { DEFAULT_DESCRIPTION, SITE_NAME, SITE_TAGLINE } from "@/lib/seo";

/**
 * Lets a phone keep the site on its home screen.
 *
 * Android (Chrome reads `display_override` first): installs as an app, in a window of its own.
 * iPhone (only `display` is read): the icon opens Safari. In a window of its own there, Firebase can't
 * follow the Google sign-in window, which runs on another domain (firebaseapp.com), so people might
 * never get signed in. Once sign-in is served from the site's own domain and checked on an iPhone,
 * `display` can be "standalone" too. See iosHomeScreenApp in lib/client/in-app-browser.ts.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${SITE_NAME}: ${SITE_TAGLINE}`,
    short_name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    lang: "en-IN",
    start_url: "/",
    scope: "/",
    display: "browser",
    display_override: ["standalone"],
    background_color: "#fbf0f1",
    theme_color: "#D62843",
    categories: ["lifestyle", "travel"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android crops this one to its own shape, so the mark stays inside the middle 80%.
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Find a stay", url: "/properties" },
      { name: "My Stay", url: "/my-stay" },
      { name: "Manage properties", url: "/manage" },
    ],
  };
}
