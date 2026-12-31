"use client";

import { CalendarPlus, Phone } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { CONTACT_LOGIN_COPY, ContactSheet } from "@/components/property/contact-sheet";
import { VISIT_LOGIN_COPY, takesVisits } from "@/components/property/visit-state";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { api, errorMessage } from "@/lib/client/api";
import type { ContactChannel } from "@/lib/domain/types";
import type { ContactInfo, PropertyDetail } from "@/types/api";

const loadCardVisit = () => import("@/components/property/card-visit");
const CardVisit = dynamic(() => loadCardVisit().then((m) => m.CardVisit), { ssr: false });

const ICON_BUTTON = "size-10 rounded-[14px] pointer-coarse:size-11";

/**
 * The actions on a listing's card, as icons with their names in tooltips: call and WhatsApp (only
 * the ways the owner accepts) and booking a visit. As on the listing's own page, everything is asked
 * for on tap, after login; the card never holds the owner's number.
 */
export function ContactButtons({ id, title, channels }: { id: string; title: string; channels: ContactChannel[] }) {
  const { user, requireLogin } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState<ContactChannel | "visit" | null>(null);
  const [info, setInfo] = useState<ContactInfo | null>(null);
  const [visiting, setVisiting] = useState<PropertyDetail | null>(null);
  const canCall = channels.includes("call");
  const canWhatsapp = channels.includes("whatsapp");

  const connect = async (channel: ContactChannel) => {
    if (!(await requireLogin(CONTACT_LOGIN_COPY))) return;
    setBusy(channel);
    try {
      setInfo(await api.contact(id, channel));
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const bookVisit = async () => {
    if (!(await requireLogin(VISIT_LOGIN_COPY))) return;
    setBusy("visit");
    try {
      const [p] = await Promise.all([api.property(id), loadCardVisit()]);
      if (takesVisits(p)) return setVisiting(p); // busy until its sheet is up
      toast(p.viewerIsOwner ? "This is your own listing." : "This place isn’t taking visits right now.", "error");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  };

  return (
    // Above the card's stretched link, so a tap here doesn't open the listing.
    <div className="relative z-10 flex gap-1.5">
      {canCall && (
        <Tooltip text="Call the owner">
          <Button variant="dark" size="icon" className={ICON_BUTTON} aria-label={`Call the owner of ${title}`} loading={busy === "call"} disabled={busy !== null} onClick={() => connect("call")}>
            {busy !== "call" && <Phone aria-hidden />}
          </Button>
        </Tooltip>
      )}
      {canWhatsapp && (
        <Tooltip text="WhatsApp the owner">
          <Button variant="whatsapp" size="icon" className={ICON_BUTTON} aria-label={`WhatsApp the owner of ${title}`} loading={busy === "whatsapp"} disabled={busy !== null} onClick={() => connect("whatsapp")}>
            {busy !== "whatsapp" && <WhatsAppIcon />}
          </Button>
        </Tooltip>
      )}
      <Tooltip text="Book a visit">
        <Button variant="soft" size="icon" className={ICON_BUTTON} aria-label={`Book a visit to ${title}`} loading={busy === "visit"} disabled={busy !== null} onClick={bookVisit}>
          {busy !== "visit" && <CalendarPlus aria-hidden />}
        </Button>
      </Tooltip>
      {visiting && user && (
        <CardVisit
          p={visiting}
          uid={user.uid}
          onReady={() => setBusy(null)}
          onClose={() => {
            setVisiting(null);
            setBusy(null);
          }}
        />
      )}
      {info && (
        <ContactSheet
          info={info}
          canCall={canCall}
          canWhatsapp={canWhatsapp}
          closeLabel="Back to listings"
          onClose={() => setInfo(null)}
          onSwitch={(c) => {
            setInfo(null);
            void connect(c);
          }}
        />
      )}
    </div>
  );
}
