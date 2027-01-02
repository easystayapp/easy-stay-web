import { BadgeCheck, CircleHelp, Flag, Mail, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { buttonClass } from "@/components/ui/button";
import { SUPPORT_EMAIL, supportMail } from "@/lib/support";

export const metadata: Metadata = {
  title: "Contact us",
  description: `Questions about EasyStay, your account or a listing? Write to ${SUPPORT_EMAIL}.`,
  alternates: { canonical: "/contact" },
};

/** Each opens an email with its subject filled in. */
const TOPICS = [
  { icon: CircleHelp, title: "Using EasyStay", body: "Your account, signing in, or something that isn't working.", subject: "Help with EasyStay" },
  { icon: BadgeCheck, title: "Owners", body: "Verification, your listings, or managing rooms and rent.", subject: "Owner support" },
  { icon: Flag, title: "Report a listing", body: "Wrong details or something that looks unsafe. Include the link.", subject: "Report a listing" },
  { icon: ShieldCheck, title: "Privacy and your data", body: "See, correct or delete what we hold, or raise a grievance.", subject: "Privacy request" },
];

export default function ContactPage() {
  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-6 px-4 py-10 sm:px-6 md:py-16">
      <header className="flex flex-col gap-2">
        <h1 className="type-title">Contact us</h1>
        <p className="text-base leading-relaxed text-muted-foreground">Write to us and the EasyStay team will get back to you by email.</p>
      </header>

      <section aria-label="Email" className="glass flex flex-wrap items-center gap-4 rounded-[22px] p-6">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-blush text-brand">
          <Mail className="size-6" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm text-muted-foreground">Email</span>
          <a href={supportMail()} className="text-lg font-extrabold text-ink hover:text-brand-dark">
            {SUPPORT_EMAIL}
          </a>
        </div>
        <a href={supportMail()} className={buttonClass("primary", "default", "max-sm:w-full")}>
          Write an email
        </a>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="type-group">What is it about?</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {TOPICS.map(({ icon: Icon, title, body, subject }) => (
            <li key={title}>
              <a href={supportMail(subject)} className="press glass flex h-full gap-4 rounded-[20px] p-4 text-ink hover:border-blush-line hover:text-ink">
                <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-base leading-snug font-extrabold">{title}</span>
                  <span className="text-sm text-muted-foreground">{body}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-sm text-muted-foreground">
        To ask about a room, call or message its owner from the listing. Common questions are answered in <Link href="/help">Help &amp; support</Link>, and you can{" "}
        <Link href="/delete-account">delete your account</Link> yourself.
      </p>
    </div>
  );
}
