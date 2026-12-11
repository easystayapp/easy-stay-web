import { ContentPage, contentMetadata } from "@/components/content/content-page";

/** The app's text, from code (seed/legal.ts), so the site and the app say the same. */
export const revalidate = 60;

export const generateMetadata = () => contentMetadata("privacy");

export default function PrivacyPage() {
  return <ContentPage slug="privacy" />;
}
