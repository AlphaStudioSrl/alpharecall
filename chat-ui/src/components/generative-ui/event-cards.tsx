import * as React from "react";
import { MapPin, Minus, Plus } from "lucide-react";
import { cardCopy, cardLocale } from "@/lib/card-copy";
import { NumberTicker } from "@/lib/card-motion";
import { CarouselFrame } from "./card-carousel";

interface EventItem {
  title: string;
  date?: string;
  start_at?: string;
  location?: string;
  description?: string;
  image?: string;
  image_url?: string;
  max_capacity?: number;
  current_registrations?: number;
  cta_label?: string;
}

interface EventCardsProps {
  component: {
    title?: string;
    items?: EventItem[];
    events?: EventItem[];
  };
  onSendMessage?: (text: string) => void;
}

/** How many people one registration from the chat can bring. */
const MAX_PEOPLE = 4;
/** The seat meter: ten notches, lit for the share of seats still free. */
const NOTCHES = 10;

const safeImage = (value?: string) => (value && /^https?:\/\//i.test(value) ? value : null);

function when(raw?: string) {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  const locale = cardLocale();
  const weekday = date.toLocaleString(locale, { weekday: "long" });
  return {
    month: date.toLocaleString(locale, { month: "short" }).replace(/\.$/, ""),
    day: date.getDate(),
    time: `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} · ${date.toLocaleString(locale, { hour: "2-digit", minute: "2-digit" })}`,
  };
}

/** The day and month stamped on a ticket. */
function DateStub({ date }: { date: NonNullable<ReturnType<typeof when>> }) {
  return <span className="ar-ticket-when" aria-hidden="true"><b>{date.day}</b><small>{date.month}</small></span>;
}

function EventTicket({ event, onSendMessage }: { event: EventItem; onSendMessage?: (text: string) => void }) {
  const copy = cardCopy();
  const [people, setPeople] = React.useState(1);
  const date = when(event.start_at || event.date);
  const image = safeImage(event.image_url || event.image);
  const max = Number(event.max_capacity) || 0;
  const taken = Math.max(0, Number(event.current_registrations) || 0);
  const left = Math.max(0, max - taken);
  // The server refuses a registration once every seat is taken.
  const full = max > 0 && left === 0;
  const most = max > 0 ? Math.min(MAX_PEOPLE, left) : MAX_PEOPLE;
  const lit = max > 0 ? Math.round((left / max) * NOTCHES) : 0;
  const label = event.cta_label && !/^register$/i.test(event.cta_label) && event.cta_label.length <= 18 ? event.cta_label : copy.eventRegister;

  return (
    <li className="ar-carousel-card ar-ticket-card" data-full={full ? "true" : undefined}>
      {image ? (
        <span className="ar-ticket-img">
          <img src={image} alt="" loading="lazy" decoding="async" draggable={false} />
          {date ? <DateStub date={date} /> : null}
        </span>
      ) : null}
      <div className="ar-ticket-body">
        {date && !image ? <DateStub date={date} /> : null}
        {date ? <span className="ar-ticket-time">{date.time}</span> : null}
        <b className="ar-ticket-title">{event.title}</b>
        {event.location ? <small className="ar-ticket-place"><MapPin aria-hidden="true" />{event.location}</small> : null}
        {max > 0 ? (
          <span className="ar-ticket-seats" role="img" aria-label={full ? copy.eventFull : copy.eventSeatsOf(left, max)}>
            <span className="ar-ticket-pips" aria-hidden="true">
              {Array.from({ length: NOTCHES }, (_, i) => (
                <i key={i} data-on={i < lit ? "true" : "false"} style={{ "--i": i } as React.CSSProperties} />
              ))}
            </span>
            <small aria-hidden="true">{full ? copy.eventFull : copy.eventSeatsLeft(left)}</small>
          </span>
        ) : null}
        {full ? (
          <button type="button" className="ar-btn ar-btn--secondary ar-btn--sm ar-ticket-full" disabled>{copy.eventFull}</button>
        ) : (
          <div className="ar-ticket-foot">
            <span className="ar-ticket-step">
              <button type="button" aria-label={copy.eventLess} disabled={people <= 1} onClick={() => setPeople((n) => Math.max(1, n - 1))}>
                <Minus aria-hidden="true" />
              </button>
              <b className="ar-ticket-qty" aria-live="polite" aria-label={copy.eventPeople(people)}><NumberTicker value={String(people)} /></b>
              <button type="button" aria-label={copy.eventMore} disabled={people >= most} onClick={() => setPeople((n) => Math.min(most, n + 1))}>
                <Plus aria-hidden="true" />
              </button>
            </span>
            <button type="button" className="ar-btn ar-btn--primary ar-btn--sm"
              aria-label={label === event.title ? undefined : `${label}: ${event.title}`}
              onClick={() => onSendMessage?.(copy.eventRegisterFor(event.title, people))}>
              {label}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * Upcoming events as tickets to swipe through (picker B "Biglietti con posti"):
 * a date stub, the seats left on ten notches, how many people come, and a
 * registration sent from the chat.
 */
export function EventCards({ component, onSendMessage }: EventCardsProps) {
  const copy = cardCopy();
  const events = (component.items || component.events || []).slice(0, 8);
  if (!events.length) return null;

  return (
    <section className="ar-events" aria-label={component.title || undefined}>
      <CarouselFrame label={component.title} meta={copy.eventsOn(events.length)} count={events.length}
        className="ar-carousel--tickets" trackClassName="ar-events-track">
        {events.map((event, idx) => (
          <EventTicket key={`${event.title}-${idx}`} event={event} onSendMessage={onSendMessage} />
        ))}
      </CarouselFrame>
    </section>
  );
}
