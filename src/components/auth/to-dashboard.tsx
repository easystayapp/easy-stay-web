"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PageSpinner } from "@/components/ui/page-spinner";

/** Sends an owner on from a site page that used to hold part of their profile to where it lives now, in the dashboard. */
export function ToDashboard({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => router.replace(href), [router, href]);
  return <PageSpinner label="Opening your dashboard" />;
}
