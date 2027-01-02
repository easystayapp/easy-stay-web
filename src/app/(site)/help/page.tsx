import Link from "@/components/ui/link";
import { ContentPage, contentMetadata } from "@/components/content/content-page";

/** Text lives in the database (pages/help); edits show up within a minute. */
export const revalidate = 60;

export const generateMetadata = () => contentMetadata("help");

export default function HelpPage() {
  return (
    <ContentPage slug="help">
      <h2>Still need help?</h2>
      <p>
        <Link href="/contact">Contact us</Link> and we&apos;ll look into it.
      </p>
    </ContentPage>
  );
}
