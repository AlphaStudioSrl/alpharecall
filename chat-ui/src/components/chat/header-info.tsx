import * as React from "react";
import { Mail, MapPin, Phone } from "lucide-react";
import { openingStatus, type OpeningStatus } from "@/lib/opening-hours";
import type { ChatStrings } from "@/strings";

/**
 * What the header adds besides who answers (owner, 2026-12-09: "something good
 * and useful in the header"): the business's opening state, its direct
 * contacts, both, or the Chat | Domande switch. Data comes from the business's
 * public details (config.business, Assistente > Dati attività).
 */
export type HeaderInfoMode = "none" | "hours" | "contacts" | "hours-contacts" | "faq";
const MODES: HeaderInfoMode[] = ["none", "hours", "contacts", "hours-contacts", "faq"];

export type BusinessInfo = { phone?: string; email?: string; mapUrl?: string; hours?: Record<string, string>; timezone?: string };

/** Default "hours-contacts": each part shows only when the business entered it (owner, 2026-12-09). */
export function headerInfoMode(config: { headerInfo?: unknown }): HeaderInfoMode {
  return MODES.includes(config.headerInfo as HeaderInfoMode) ? (config.headerInfo as HeaderInfoMode) : "hours-contacts";
}

export const showsHours = (mode: HeaderInfoMode) => mode === "hours" || mode === "hours-contacts";
export const showsContacts = (mode: HeaderInfoMode) => mode === "contacts" || mode === "hours-contacts";

export function openingLine(status: OpeningStatus, strings: ChatStrings, language: string): string {
  if ("closesAt" in status) return status.closesAt === null ? strings.hoursOpenAlways : strings.hoursOpenUntil.replace("{time}", status.closesAt);
  if (!status.opensAt) return strings.hoursClosed;
  if (status.when === "today") return strings.hoursOpensToday.replace("{time}", status.opensAt);
  if (status.when === "tomorrow") return strings.hoursOpensTomorrow.replace("{time}", status.opensAt);
  // A fixed Monday (2024-01-01) shifted to the weekday, named in the tenant's language.
  const index = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].indexOf(status.when as string);
  let day = String(status.when);
  try { day = new Intl.DateTimeFormat(language || "it", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + index))); } catch { /* keep the key */ }
  return strings.hoursOpensDay.replace("{day}", day).replace("{time}", status.opensAt);
}

/** The "open now" line, recomputed every minute while the widget is up; null when hours can't be read. */
export function useOpeningLine(business: BusinessInfo | undefined, strings: ChatStrings, language: string, enabled: boolean) {
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [enabled]);
  return React.useMemo(() => {
    if (!enabled || !business?.hours) return null;
    const status = openingStatus(business.hours, business.timezone || "Europe/Rome");
    return status ? { open: status.open, text: openingLine(status, strings, language) } : null;
    // tick re-runs the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, business, strings, language, tick]);
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** Up to two direct contacts, beside the menu: call first, then e-mail, else directions. */
export function HeaderContacts({ business, strings }: { business: BusinessInfo | undefined; strings: ChatStrings }) {
  if (!business) return null;
  const items: { key: string; href: string; label: string; icon: React.ReactNode; external?: boolean }[] = [];
  if (business.phone && /\d{5,}/.test(business.phone.replace(/\D/g, ""))) items.push({ key: "call", href: telHref(business.phone), label: `${strings.callBusiness} ${business.phone}`, icon: <Phone aria-hidden="true" /> });
  if (business.email) items.push({ key: "email", href: `mailto:${business.email}`, label: `${strings.emailBusiness}: ${business.email}`, icon: <Mail aria-hidden="true" /> });
  if (business.mapUrl && /^https:\/\//.test(business.mapUrl)) items.push({ key: "map", href: business.mapUrl, label: strings.directionsBusiness, icon: <MapPin aria-hidden="true" />, external: true });
  return (
    <>
      {items.slice(0, 2).map((item) => (
        <a key={item.key} className="ar-chat-header-btn ar-chat-header-btn--contact" href={item.href} aria-label={item.label} title={item.label}
          {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {item.icon}
        </a>
      ))}
    </>
  );
}
