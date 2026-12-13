import { ContentPage, contentMetadata } from "@/components/content/content-page";

/** Google Play's "Delete account URL". Text lives in code (seed/legal.ts), matching the app. Opens without signing in. */
export const revalidate = 60;

export const generateMetadata = () => contentMetadata("delete-account");

export default function DeleteAccountPage() {
  return <ContentPage slug="delete-account" />;
}
