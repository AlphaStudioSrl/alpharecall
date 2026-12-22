import * as React from "react";
import { CalendarDays, CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { ChatSheet } from "@/components/chat/sheet";
import { cardCopy, cardLocale, timeZoneLabel } from "@/lib/card-copy";
import { CardHead } from "./card-head";
import { moveRadioFocus, radioTabIndex } from "./radio-keys";

type Slot = { start: string; end: string };
type DaySlot = Slot & { time: string };
type Day = {
  key: string;
  /** "lunedì 5 ottobre": the readable day the server matches back to the slot (app/slot_pick.py). */
  label: string;
  short: string;
  number: string;
  /** "gen", for the confirm label. */
  shortMonth: string;
  month: string;
  year: string;
  slots: DaySlot[];
};

interface AppointmentSlotsProps {
  component: {
    tool?: string;
    timezone?: string;
    reason?: string;
    slots?: Slot[];
  };
  onSendMessage?: (text: string) => void;
  /** Open the picker straight away (a fresh result, not one reloaded from history). */
  autoOpen?: boolean;
  /** A newer answer follows (or the card came back from history): list the days, offer no booking. */
  stale?: boolean;
}

const DAYS_PER_PAGE = 5;
const autoOpened = new Set<string>();

function formatter(timeZone: string | undefined, options: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat(cardLocale(), { ...options, timeZone });
  } catch {
    // An unknown zone from the server must not break the chat.
    return new Intl.DateTimeFormat(cardLocale(), options);
  }
}

const capital = (value: string) => (value ? value[0].toLocaleUpperCase(cardLocale()) + value.slice(1) : value);
const trimDot = (value: string) => value.replace(/\.$/, "");

/**
 * The slots in time order: a day is grouped by its neighbour's label, so the
 * alternatives around a refused time (before and after it) would otherwise
 * show the same day twice.
 */
function inOrder(slots: Slot[] | undefined): Slot[] {
  return (slots || [])
    .map((slot) => ({ slot, at: Date.parse(slot?.start) }))
    .filter(({ at }) => !Number.isNaN(at))
    .sort((a, b) => a.at - b.at)
    .map(({ slot }) => slot);
}

function groupDays(slots: Slot[] | undefined, timeZone: string | undefined): Day[] {
  const dayFormat = formatter(timeZone, { weekday: "long", day: "numeric", month: "long" });
  const weekdayFormat = formatter(timeZone, { weekday: "short" });
  const numberFormat = formatter(timeZone, { day: "numeric" });
  const monthFormat = formatter(timeZone, { month: "long" });
  const shortMonthFormat = formatter(timeZone, { month: "short" });
  const yearFormat = formatter(timeZone, { year: "numeric" });
  const timeFormat = formatter(timeZone, { hour: "numeric", minute: "2-digit" });
  const days: Day[] = [];
  for (const slot of slots || []) {
    const start = new Date(slot.start);
    if (Number.isNaN(start.getTime())) continue;
    const label = dayFormat.format(start);
    const time = timeFormat.format(start);
    const last = days[days.length - 1];
    if (last && last.label === label) {
      last.slots.push({ ...slot, time });
      continue;
    }
    const weekday = trimDot(weekdayFormat.format(start));
    days.push({
      key: `${label}-${days.length}`,
      label,
      short: capital(weekday),
      number: numberFormat.format(start),
      shortMonth: trimDot(shortMonthFormat.format(start)),
      month: capital(monthFormat.format(start)),
      year: yearFormat.format(start),
      slots: [{ ...slot, time }],
    });
  }
  return days;
}

/** "Ottobre 2026", or both ends when the days span two months: "Dicembre 2026 - Gennaio 2027". */
function monthsOf(days: Day[]) {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first) return "";
  if (first.year !== last.year) return `${first.month} ${first.year} - ${last.month} ${last.year}`;
  return first.month === last.month ? `${first.month} ${first.year}` : `${first.month} - ${last.month} ${first.year}`;
}

function slotMinutes(slot: Slot | undefined) {
  if (!slot) return 0;
  const minutes = Math.round((Date.parse(slot.end) - Date.parse(slot.start)) / 60000);
  return Number.isFinite(minutes) && minutes > 0 && minutes <= 8 * 60 ? minutes : 0;
}

function visitorZoneDiffers(timeZone: string | undefined) {
  if (!timeZone) return false;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone !== timeZone;
  } catch {
    return false;
  }
}

export function AppointmentSlots({ component, onSendMessage, autoOpen = false, stale = false }: AppointmentSlotsProps) {
  const copy = cardCopy();
  const timeZone = component.timezone;
  // A time already past is not offered: the newest answer of a thread reopened
  // the next day still holds yesterday's slots. When every one is past the card
  // lists the days like an older answer, with no booking.
  const { days, past } = React.useMemo(() => {
    const all = inOrder(component.slots);
    const now = Date.now();
    const ahead = all.filter((slot) => Date.parse(slot.start) > now);
    return { days: groupDays(ahead.length && !stale ? ahead : all, timeZone), past: all.length > 0 && !ahead.length };
  }, [component.slots, timeZone, stale]);
  const closed = stale || past;
  const signature = React.useMemo(() => (component.slots || []).map((s) => s.start).join("|"), [component.slots]);
  const [open, setOpen] = React.useState(false);
  const [dayIndex, setDayIndex] = React.useState(0);
  const [picked, setPicked] = React.useState<DaySlot | null>(null);
  const [confirmed, setConfirmed] = React.useState<{ day: Day; slot: DaySlot } | null>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    if (!autoOpen || closed || !signature || autoOpened.has(signature)) return;
    autoOpened.add(signature);
    setOpen(true);
  }, [autoOpen, closed, signature]);

  if (!days.length) return null;

  const total = days.reduce((sum, day) => sum + day.slots.length, 0);
  const minutes = slotMinutes(component.slots?.[0]);
  const day = days[Math.min(dayIndex, days.length - 1)];
  const page = Math.floor(dayIndex / DAYS_PER_PAGE);
  const pageDays = days.slice(page * DAYS_PER_PAGE, page * DAYS_PER_PAGE + DAYS_PER_PAGE);
  const pages = Math.ceil(days.length / DAYS_PER_PAGE);
  const reason = component.reason ? copy.bookingReasons[component.reason] : "";
  // How many are free stands on the right of the header; the line under the title keeps the duration.
  // A closed card counts nothing: its times are past, or an older answer's that may be taken by now.
  const status = past ? copy.statusPast : stale ? undefined : copy.statusFree(total);
  const summary = minutes ? copy.bookingMinutes(minutes) : "";
  const shortLabel = (d: Day) => `${d.short.toLocaleLowerCase(cardLocale())} ${d.number} ${d.shortMonth}`;

  const openAt = (index: number) => {
    if (confirmed || closed) return;
    setDayIndex(index);
    setPicked(null);
    setOpen(true);
  };

  const pickDay = (index: number) => {
    if (index === dayIndex) return;
    setDayIndex(index);
    setPicked(null);
  };

  const confirm = () => {
    if (!picked || confirmed) return;
    setConfirmed({ day, slot: picked });
    setOpen(false);
    // Readable local time only: the server matches it back to the exact slot
    // it offered (app/slot_pick.py), so the visitor never sees a raw timestamp.
    onSendMessage?.(copy.bookingMessage(day.label, picked.time));
  };

  if (confirmed) {
    return (
      <section className="ar-card ar-booking-card" data-state="confirmed" role="status">
        <CardHead icon={CalendarCheck} title={copy.bookingRequested(confirmed.day.label, confirmed.slot.time)} sub={copy.bookingRequestedSub} />
      </section>
    );
  }

  return (
    <>
      <section className="ar-card ar-booking-card" aria-label={copy.bookingTitle}>
        <CardHead icon={CalendarDays} title={copy.bookingTitle} sub={summary} status={status} />
        {reason ? <p className="ar-card-text">{reason}</p> : null}
        <div className="ar-days" role="group" aria-label={copy.bookingDays}>
          {days.slice(0, DAYS_PER_PAGE).map((d, index) => (
            <button key={d.key} type="button" className="ar-day" aria-label={closed ? d.label : `${d.label}, ${copy.bookingFreeSlots(d.slots.length)}`}
              disabled={closed} onClick={() => openAt(index)}>
              <span>{d.short}</span><b>{d.number}</b>
            </button>
          ))}
        </div>
        {closed ? null : (
          <button type="button" className="ar-btn ar-btn--primary" onClick={() => openAt(0)}>
            {copy.bookingOpen}
          </button>
        )}
      </section>

      <ChatSheet open={open && !closed} onClose={() => setOpen(false)} labelledBy={titleId} closeLabel={copy.close} className="ar-booking-sheet">
        <div className="ar-sheet-head">
          <h2 id={titleId} className="ar-sheet-title ar-sheet-title--sm">{copy.bookingTitle}</h2>
          <p className="ar-sheet-text">{summary}</p>
        </div>
        <div className="ar-booking-month">
          <b>{monthsOf(pageDays)}</b>
          {pages > 1 ? (
            <span className="ar-booking-pager">
              <button type="button" className="ar-icon-btn" aria-label={copy.bookingPrevDays} disabled={page === 0}
                onClick={() => pickDay((page - 1) * DAYS_PER_PAGE)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" className="ar-icon-btn" aria-label={copy.bookingNextDays} disabled={page >= pages - 1}
                onClick={() => pickDay((page + 1) * DAYS_PER_PAGE)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>
        <div className="ar-days" role="radiogroup" aria-label={copy.bookingDays}
          onKeyDown={(event) => moveRadioFocus(event, (el) => pickDay(Number(el.dataset.index)))}>
          {pageDays.map((d, i) => {
            const index = page * DAYS_PER_PAGE + i;
            const checked = index === dayIndex;
            return (
              <button key={d.key} type="button" role="radio" className="ar-day" data-index={index}
                aria-checked={checked} tabIndex={radioTabIndex(checked, i, true)}
                aria-label={d.label} onClick={() => pickDay(index)}>
                <span>{d.short}</span><b>{d.number}</b>
              </button>
            );
          })}
        </div>
        <p className="ar-booking-day">{copy.bookingDayFree(capital(day.label), day.slots.length)}</p>
        <div className="ar-slots" role="radiogroup" aria-label={day.label}
          onKeyDown={(event) => moveRadioFocus(event, (el) => setPicked(day.slots[Number(el.dataset.index)] || null))}>
          {day.slots.map((slot, index) => {
            const checked = picked?.start === slot.start;
            return (
              <button key={slot.start} type="button" role="radio" className="ar-slot" data-index={index}
                aria-checked={checked} tabIndex={radioTabIndex(checked, index, !!picked)}
                onClick={() => setPicked(slot)}>
                {slot.time}
              </button>
            );
          })}
        </div>
        <button type="button" className="ar-btn ar-btn--primary ar-btn--lg" disabled={!picked} onClick={confirm}>
          {picked ? copy.bookingConfirm(shortLabel(day), picked.time) : copy.bookingPickTime}
        </button>
        {visitorZoneDiffers(timeZone) ? <p className="ar-note">{copy.bookingTimezone(timeZoneLabel(String(timeZone)))}</p> : null}
      </ChatSheet>
    </>
  );
}
