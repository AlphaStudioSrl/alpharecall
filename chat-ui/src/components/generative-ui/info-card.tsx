import * as React from "react";
import { Clock, Mail, Navigation, Phone } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { widgetCopy } from "@/lib/widget-copy";
import { Glide } from "@/lib/card-motion";
import { moveRadioFocus } from "./radio-keys";
import { DAY_KEYS, formatTime, localNow, normalizeHours, openState, parseDay, type BusinessHours } from "@/components/tool-ui/geo-map/geo-map-hours";

export type BusinessInfo = {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  hours?: BusinessHours | string | null;
  timezone?: string;
  map_url?: string;
  mapUrl?: string;
  /** The day the visitor asked about ("sun", or 0-6 from Monday): the card opens on it. */
  focus_day?: string | number;
};

/** The index (0 = Monday) of a focus day, or -1 when it cannot be read. */
const focusIndex = (value: unknown): number => {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 && value <= 6 ? value : -1;
  return typeof value === "string" ? (DAY_KEYS as readonly string[]).indexOf(value.trim().toLowerCase()) : -1;
};

const safeHref = (value?: string) => {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};
const telHref = (phone?: string) => {
  const digits = (phone || "").replace(/[^\d+]/g, "");
  return digits.length >= 5 ? `tel:${digits}` : null;
};
const mailHref = (email?: string) => (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? `mailto:${email}` : null);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Business details when the profile has no coordinates for a map (picker C
 * "Settimana a pillole"): seven days in a row with today chosen; a tap on a
 * day shows its time slots in large type below. Call and directions under it.
 */
export function InfoCard({ info }: { info: BusinessInfo }) {
  const copy = cardCopy();
  const wcopy = widgetCopy();
  // Model-written hours use any day keys ("monday", "lun-ven"): normalised to mon..sun or nothing.
  const hours = normalizeHours(info.hours);
  const hoursText = typeof info.hours === "string" ? info.hours.trim() : "";
  const hasHours = !!hours && Object.values(hours).some((v) => typeof v === "string" && v.trim());
  const now = hasHours ? localNow(info.timezone) : null;
  const status = hours && hasHours && now ? openState(hours, now) : null;
  const today = now?.day ?? -1;
  // The day the visitor asked about wins over today; "Oggi" stays on today's pill.
  const focus = hasHours ? focusIndex(info.focus_day) : -1;
  const [day, setDay] = React.useState(focus >= 0 ? focus : today);
  const call = telHref(info.phone);
  const mail = mailHref(info.email);
  const directions = safeHref(info.mapUrl || info.map_url)
    || (info.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.address)}` : null);
  if (!info.name && !info.address && !hasHours && !hoursText && !call && !mail) return null;

  const raw = hours && day >= 0 ? (typeof hours[DAY_KEYS[day]] === "string" ? String(hours[DAY_KEYS[day]]).trim() : "") : "";
  const ranges = raw ? parseDay(raw) : [];
  const dayName = day >= 0 ? capital(wcopy.daysLong[day]) : "";

  return (
    <section className="ar-card ar-info-card ar-info-c ar-m-card" aria-label={info.name || wcopy.hours}>
      {info.name || info.address ? (
        <div className="ar-card-heading">
          {info.name ? <h3 className="ar-card-title">{info.name}</h3> : null}
          {info.address ? <p className="ar-card-sub">{info.address}</p> : null}
        </div>
      ) : null}
      {hours && hasHours && day >= 0 ? (
        <>
          <div className="ar-info-days ar-glide-host" role="radiogroup" aria-label={copy.infoDay}
            onKeyDown={(event) => moveRadioFocus(event, (el) => setDay(Number(el.dataset.day)))}>
            <Glide />
            {DAY_KEYS.map((key, i) => (
              <button key={key} type="button" role="radio" data-day={i} aria-checked={i === day}
                aria-label={i === today ? `${capital(wcopy.daysLong[i])}, ${copy.infoToday.toLowerCase()}` : capital(wcopy.daysLong[i])}
                data-today={i === today ? "true" : undefined} tabIndex={i === day ? 0 : -1} onClick={() => setDay(i)}>
                {i === today ? copy.infoToday : wcopy.days[i]}
              </button>
            ))}
          </div>
          <div className="ar-info-slots" aria-live="polite">
            <p className="ar-info-dayname">
              <span className="ar-m-fade" key={day}>{day === today && status ? `${dayName} · ${(status.open ? wcopy.openNow : wcopy.closedNow).toLowerCase()}` : dayName}</span>
            </p>
            {ranges === null ? (
              <p className="ar-info-slot-text">{raw}</p>
            ) : ranges.length ? (
              ranges.map((range, i) => (
                <div key={`${day}-${i}`} className="ar-info-slot ar-m-in" style={{ "--i": i } as React.CSSProperties}>
                  <b>{formatTime(range.start)}</b><span aria-hidden="true" /><span className="ar-sr-only"> – </span><b>{formatTime(range.end)}</b>
                </div>
              ))
            ) : (
              <p className="ar-info-slot-text ar-m-in">{wcopy.closed}</p>
            )}
          </div>
        </>
      ) : hoursText ? (
        <p className="ar-info-line"><Clock aria-hidden="true" /><span>{hoursText}</span></p>
      ) : null}
      {call || directions || mail ? (
        <div className="ar-btn-row">
          {call ? <a className="ar-btn ar-btn--secondary" href={call}><Phone aria-hidden="true" />{copy.infoCall}</a> : null}
          {!call && mail ? <a className="ar-btn ar-btn--secondary" href={mail}><Mail aria-hidden="true" />{copy.infoEmail}</a> : null}
          {directions ? (
            <a className="ar-btn ar-btn--primary" href={directions} target="_blank" rel="noopener noreferrer">
              <Navigation aria-hidden="true" />{copy.infoDirections}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
