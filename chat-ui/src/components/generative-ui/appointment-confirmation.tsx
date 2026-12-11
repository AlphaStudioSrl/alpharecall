import * as React from "react";
import { CalendarPlus } from "lucide-react";
import { DrawnCheck } from "@/lib/card-motion";
import { cardCopy, cardLocale, widgetNames } from "@/lib/card-copy";
import { buildIcs, downloadIcs, eventWindow } from "@/lib/appointment-ics";

/** What the server sends with a booked appointment (app/agent.py `_appointment_card_data`). */
export interface AppointmentDetails {
  status?: string | null;
  deduped?: boolean;
  /** The time as the visitor or the assistant wrote it ("domani pomeriggio"). */
  timeslot?: string | null;
  /** UTC instants; null when only a free-text time was given. */
  starts_at?: string | null;
  ends_at?: string | null;
  /** The business's IANA zone: the card shows its wall-clock time. */
  timezone?: string | null;
  service?: string | null;
  name?: string | null;
  business_name?: string | null;
  location?: string | null;
  /** The site demo: nothing was booked. */
  demo?: boolean;
}

export interface AppointmentConfirmationProps {
  component: {
    status?: string;
    title?: string;
    description?: string;
    appointment?: AppointmentDetails | null;
  };
}

/** Component statuses that mean the appointment was booked or requested. */
const BOOKED = new Set(["scheduled", "pending", "saved", "confirmed"]);

export function isBookedAppointment(component: { status?: unknown; appointment?: unknown }): boolean {
  const status = String(component.status || "").toLowerCase();
  return BOOKED.has(status) && !!component.appointment && typeof component.appointment === "object";
}

function format(timeZone: string | null | undefined, options: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat(cardLocale(), { ...options, timeZone: timeZone || undefined });
  } catch {
    // An unknown zone must not break the chat: the visitor's own clock instead.
    return new Intl.DateTimeFormat(cardLocale(), options);
  }
}

const capital = (value: string) => (value ? value[0].toLocaleUpperCase(cardLocale()) + value.slice(1) : value);

function zoneDiffers(timeZone: string | null | undefined) {
  if (!timeZone) return false;
  try {
    const zone = new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone;
    return Intl.DateTimeFormat().resolvedOptions().timeZone !== zone;
  } catch {
    return false;
  }
}

/** "martedì 15 dicembre" (with the year when it is not this year) and "15:30" / "15:30-16:00", in the business's zone. */
export function appointmentWhen(appointment: AppointmentDetails, now = new Date()): { day: string; time: string; start: string } | null {
  const span = appointment.starts_at ? eventWindow(appointment.starts_at, appointment.ends_at) : null;
  if (!span) return null;
  const zone = appointment.timezone;
  const year = format(zone, { year: "numeric" });
  const otherYear = year.format(span.start) !== year.format(now);
  const day = format(zone, { weekday: "long", day: "numeric", month: "long", ...(otherYear ? { year: "numeric" } : {}) }).format(span.start);
  const clock = format(zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const end = appointment.ends_at ? Date.parse(appointment.ends_at) : NaN;
  const start = clock.format(span.start);
  // The default length fills only the calendar entry: the card shows an end the server sent.
  const time = end > span.start.getTime() ? `${start}-${clock.format(span.end)}` : start;
  return { day, time, start };
}

/**
 * The booking confirmation (owner, 2026-12-11): a check and what happened,
 * the day big, the time under it in the business's zone, the service and the
 * name, then "Aggiungi al calendario" (an .ics made here). A time given only
 * in words ("domani pomeriggio") shows as written, with no calendar button.
 */
export function AppointmentConfirmation({ component }: AppointmentConfirmationProps) {
  const copy = cardCopy();
  const titleId = React.useId();
  const appointment = component.appointment || {};
  const when = appointmentWhen(appointment);
  const status = String(appointment.status || component.status || "").toLowerCase();
  const repeated = !!appointment.deduped || String(component.status || "").toLowerCase() === "saved";
  const confirmed = !repeated && status === "confirmed";
  const title = repeated ? copy.apptAlready : confirmed ? copy.apptConfirmed : copy.apptRequested;
  // "Ti confermeremo..." would contradict a confirmed appointment.
  const description = confirmed ? "" : String(component.description || "").trim();
  const timeslot = String(appointment.timeslot || "").trim();
  const service = String(appointment.service || "").trim();
  const name = String(appointment.name || "").trim();
  const dayLine = when ? capital(when.day) : timeslot;
  if (!dayLine) return null;

  const addToCalendar = () => {
    if (!appointment.starts_at) return;
    // A real name from the server (the demo sends the site's title) beats the widget header, which in the demo is
    // "Assistente di ..."; a bare host ("studiorossi.it", all a real install's server knows) loses to the header.
    const fromServer = String(appointment.business_name || "").trim();
    const serverHasName = /\s/.test(fromServer) || !fromServer.includes(".");
    const business = (serverHasName && fromServer) || widgetNames().business || fromServer;
    const summary = `${service || copy.apptDefault}${business ? ` - ${business}` : ""}`;
    const text = buildIcs({ start: appointment.starts_at, end: appointment.ends_at, summary, location: appointment.location });
    if (text) downloadIcs(text);
  };

  return (
    <section className="ar-card ar-appt-card ar-m-card" aria-labelledby={titleId} data-state={repeated ? "repeated" : confirmed ? "confirmed" : "requested"}>
      <div className="ar-card-head">
        <span className="ar-draft-done-mark" aria-hidden="true"><DrawnCheck /></span>
        <h3 id={titleId} className="ar-card-title">{title}</h3>
      </div>
      <div className="ar-appt-when">
        <p className="ar-appt-day">{dayLine}</p>
        {when ? <p className="ar-appt-time">{when.time}</p> : null}
      </div>
      {service || name ? (
        <dl className="ar-appt-rows">
          {service ? <div><dt>{copy.apptService}</dt><dd>{service}</dd></div> : null}
          {name ? <div><dt>{copy.apptName}</dt><dd>{name}</dd></div> : null}
        </dl>
      ) : null}
      {description ? <p className="ar-appt-note">{description}</p> : null}
      {when && zoneDiffers(appointment.timezone) ? <p className="ar-appt-note">{copy.bookingTimezone(String(appointment.timezone))}</p> : null}
      {when ? (
        <button type="button" className="ar-btn ar-btn--secondary ar-appt-add" onClick={addToCalendar}
          aria-label={copy.apptAddToCalendarLabel(copy.apptAt(when.day, when.start))}>
          <CalendarPlus aria-hidden="true" />{copy.apptAddToCalendar}
        </button>
      ) : null}
    </section>
  );
}
