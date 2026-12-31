"use client";

import NextLink from "next/link";
import { useState } from "react";

/**
 * The site's link: next/link that fetches the page behind it when someone is about to open it
 * (pointer over it, or a finger on it) instead of as soon as it is on screen.
 *
 * Next's default asks the server for every link in view. Our pages are mostly links (cards, areas,
 * types, the footer), and each search or listing is rendered per request, so one look at the home
 * page made some fifty requests nobody had asked for. An explicit `prefetch` still wins.
 */
export default function Link({ prefetch, onMouseEnter, onTouchStart, ...props }: React.ComponentProps<typeof NextLink>) {
  const [wanted, setWanted] = useState(false);
  return (
    <NextLink
      {...props}
      prefetch={prefetch ?? (wanted ? null : false)}
      onMouseEnter={(e) => {
        setWanted(true);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        setWanted(true);
        onTouchStart?.(e);
      }}
    />
  );
}
