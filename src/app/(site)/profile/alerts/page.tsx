import type { Metadata } from "next";
import { AlertSettingsPage } from "@/components/profile/alert-settings";

export const metadata: Metadata = {
  title: "New place alerts",
  description: "Choose the city, area, type and budget you want to hear about when a new place is listed.",
  robots: { index: false, follow: false },
};

/** New place alerts: what the signed-in person wants to hear about (`users/{uid}.alertPrefs`, as in the app). */
export default function AlertsPage() {
  return <AlertSettingsPage />;
}
