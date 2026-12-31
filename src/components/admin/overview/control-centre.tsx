import Link from "@/components/ui/link";
import { NAV_ITEMS } from "@/components/admin/shell/nav";

interface Module {
  /** A sidebar page: the tile takes that page's name and icon, so one thing has one name. */
  href: string;
  /** What can be done there, in a few words. `superCan` is added for super admins. */
  can: string;
  superCan?: string;
  actions: { href: string; label: string }[];
  superOnly?: boolean;
}

const MODULES: Module[] = [
  { href: "/owners", can: "Approve, edit, block and change plans.", superCan: "Delete an account.", actions: [{ href: "/field", label: "Add an owner" }, { href: "/owner-requests", label: "Requests" }] },
  { href: "/field", can: "Register an owner’s property with its floors, rooms and beds, print its To-Let board, hand it over.", actions: [] },
  { href: "/listings", can: "Edit, pause, repost, block and hide.", superCan: "Feature or delete a listing.", actions: [{ href: "/reports", label: "Reported" }] },
  { href: "/buildings", can: "See any property’s rooms, tenants and rent.", superCan: "Edit rooms, beds and tenants.", actions: [] },
  { href: "/tenants", can: "Every current stay, with rent due and who is on the app.", actions: [{ href: "/tenants/moved-out", label: "Moved out" }, { href: "/visits", label: "Visit requests" }] },
  { href: "/users", can: "Find anyone; edit or ban their account.", superCan: "Erase an account.", actions: [] },
  { href: "/reviews", can: "Read every review.", superCan: "Remove one that breaks the rules.", actions: [] },
  { href: "/plans", can: "Prices, features, activations and payments.", actions: [{ href: "/plan-requests", label: "Requests" }, { href: "/revenue", label: "Revenue" }, { href: "/plan-features", label: "Features" }] },
  { href: "/cities", can: "Add, edit, hide or delete a city and its localities.", actions: [] },
  { href: "/home-page", can: "The home page’s questions, steps, shortcuts and budgets.", actions: [{ href: "/content", label: "Help, About, legal details" }] },
  { href: "/team", can: "Add or remove the people who can use this console.", actions: [], superOnly: true },
  { href: "/audit", can: "Who changed what, and when.", actions: [] },
];

const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/**
 * What each part of the console is for, as a map for someone new to it: the sidebar lists the
 * same pages by name only. It carries no figures (the cards above have them) and sits last.
 */
export function ControlCentre({ superAdmin }: { superAdmin: boolean }) {
  const shown = MODULES.filter((m) => superAdmin || !m.superOnly);
  return (
    <section aria-labelledby="control-title">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="control-title" className="text-base font-bold">What you can do here</h2>
        <p className="text-xs text-muted-2">{superAdmin ? "You are a super admin: deleting records and editing owners’ rooms and tenants are open to you." : "Deleting records and editing owners’ rooms and tenants are for super admins."}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shown.map((m) => {
          const nav = NAV_ITEMS.find((i) => i.href === m.href);
          if (!nav) return null;
          return (
            <li key={m.href} className="admin-card flex flex-col rounded-2xl p-4">
              <Link href={m.href} className={`group flex min-w-0 items-center gap-2.5 self-start font-bold text-ink no-underline ${ring}`}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blush text-brand-dark" aria-hidden>
                  <nav.icon className="size-[1.125rem]" />
                </span>
                <span className="truncate group-hover:underline">{nav.label}</span>
              </Link>
              <p className="mt-2.5 text-sm text-muted-2">
                {m.can}
                {superAdmin && m.superCan ? ` ${m.superCan}` : ""}
              </p>
              {m.actions.length > 0 && (
                <p className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-3 text-sm font-bold">
                  {m.actions.map((a) => (
                    <Link key={a.href} href={a.href} className={ring}>{a.label}</Link>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
