"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

/**
 * Replaces the root layout when the layout itself fails, so it brings its own <html> and <body>
 * and no stylesheet: the few styles it needs are inline. Never prints the error.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const button = { height: 54, padding: "0 24px", borderRadius: 14, font: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" } as const;
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", color: "#1e1b1f", background: "#ffffff" }}>
        <title>Something went wrong · EasyStay</title>
        <main
          style={{ minHeight: "100dvh", maxWidth: 440, margin: "0 auto", padding: "48px 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, textAlign: "center" }}
        >
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em" }}>Something went wrong</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: "#5f5a60" }}>EasyStay didn&apos;t load. It&apos;s us, not you. Try again in a moment.</p>
          <button type="button" onClick={() => retry()} style={{ ...button, width: "100%", border: 0, background: "#D62843", color: "#ffffff" }}>
            Try again
          </button>
          {/* A full page load: the app that would handle a client-side link is what failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ ...button, width: "100%", boxSizing: "border-box", display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1.5px solid #D62843", color: "#D62843", textDecoration: "none" }}>
            Back to EasyStay
          </a>
        </main>
      </body>
    </html>
  );
}
