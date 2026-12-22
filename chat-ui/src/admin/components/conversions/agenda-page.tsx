/**
 * Richieste > Agenda (mockup agenda B): the appointments, leading with the
 * ones to confirm, then day by day with a "now" line, and a detail panel with
 * the actions that matter: confirm, move, cancel. Google Calendar's
 * connection state sits in the head, with the existing one-click connect.
 */
import { DateField } from "@/admin/components/shared/date-field";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar as CalendarWidget } from "@/components/ui/calendar";
import { labelDayButton, type Labels } from "react-day-picker";
import { it as itLocale } from "react-day-picker/locale/it";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SurfacePortal } from "@/components/ui/surface-portal";
import { useApp } from "@/admin/app-context";
import { assistantName } from "@/admin/components/assistant/shared";
import { named } from "@/admin/lib/i18n";
import { apiFetch } from "@/admin/lib/api";
import { useConversionsData, type AppointmentRecord } from "@/admin/hooks/use-conversions-data";
import { Avatar, IconButton, PageHead, Segmented, Tag, type Tone } from "@/admin/components/shared/kit";
import { Bones } from "@/admin/components/shared/bones";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";
import { NavLink, useNav, useNavBadge, useNavIntent, useView } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { formatDateKey, getTimezone, toZonedDateKey } from "@/admin/lib/datetime";
import { formatNumber } from "@/admin/lib/format";
import { HALF_HOURS, normalizeTime } from "@/admin/lib/week-hours";
import { appointmentLabel, appointmentTone, moveErrorKey, moveWindow, pickerDate, pickerKey, zonedParts } from "./agenda-logic";
import { appointmentEmail, appointmentName, appointmentPhone } from "@/admin/lib/record-fields";
import type { GoogleCalendarConnection } from "@/admin/components/integrations/google-calendar-setup";
import { googleCalendarErrorCopy, useGoogleCalendarReturn } from "@/admin/components/integrations/use-google-calendar-connect";
import { Calendar, CalendarDays, Check, Clock, Download, List, Mail, MoreHorizontal, RefreshCw, Trash2, X } from "@/components/icons";
import { ConfigureResultsTools, ResultsError, ResultsState } from "./results-state";
import { ConfirmDialog, LoadMoreBar, applyStatus, cancelBookingRequest, exportAll, type ConfirmRequest } from "./parts";
import {
  appointmentChatNote,
  appointmentDate,
  appointmentMinutes,
  appointmentService,
  clock,
  dayDiff,
  longWhen,
  receivedLabel,
  shortDay,
} from "./request-model";
import { urlParam, useVisibleCollections } from "./collections";
import { EXPORT_PATHS, exportWriter } from "./exports";

type T = (key: string) => string;
type View = "list" | "calendar";
const VIEW_KEY = "ar-agenda-view";
/** The page reads on by itself up to here; past it "Carica altri" stays. */
const READ_ON_MAX = 2000;
const APPOINTMENT_STATUSES = ["scheduled", "confirmed", "completed", "cancelled"] as const;
/** The lengths "Sposta" accepts, in minutes. */
const MOVE_MINUTES = { min: 5, max: 1440 };

interface Entry {
  a: AppointmentRecord;
  when: Date | null;
  day: string;
  status: string;
}

/** The booking's time is over. */
function isPast(e: Entry, now: number): boolean {
  return !!e.when && e.when.getTime() < now;
}

function entryTone(e: Entry, past: boolean): Tone {
  return appointmentTone(e.status, past);
}

function entryLabel(e: Entry, past: boolean, t: T): string {
  return appointmentLabel(e.status, past, t);
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** "Oggi, lunedì 13" / "Domani, martedì 14" / "Giovedì 16" / "Lunedì 3 novembre". */
function dayHeading(key: string, today: string, t: T): string {
  const diff = dayDiff(today, key);
  const sameMonth = key.slice(0, 7) === today.slice(0, 7);
  const label = formatDateKey(key, sameMonth ? { weekday: "long", day: "numeric" } : { weekday: "long", day: "numeric", month: "long" });
  if (diff === 0) return `${t("conversions.agenda.today")}, ${label}`;
  if (diff === 1) return `${t("conversions.agenda.tomorrow")}, ${label}`;
  return capitalize(label);
}

/** The time, once a minute: the "now" line's label. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * The time the agenda is grouped by. It moves only when that changes
 * something: a booking's start passes (to confirm, the now line, past) or the
 * day turns. A blind tick every minute re-rendered every row.
 */
function useAgendaNow(entries: Entry[]): number {
  const [now, setNow] = useState(() => Date.now());
  const latest = useRef({ now, entries });
  latest.current = { now, entries };
  useEffect(() => {
    const id = window.setInterval(() => {
      const { now: prev, entries } = latest.current;
      const next = Date.now();
      const crossed = toZonedDateKey(new Date(prev)) !== toZonedDateKey(new Date(next))
        || entries.some((e) => !!e.when && e.when.getTime() >= prev && e.when.getTime() <= next);
      if (crossed) setNow(next);
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function useWidth(ref: React.RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(1200);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Bookings to confirm shown before "Mostra tutte". */
const TO_CONFIRM_FIRST = 20;

export function AgendaPage() {
  const { t, lang, settings, isAdmin } = useApp();
  const { params } = useView();
  const { clearParams } = useNav();
  const visible = useVisibleCollections();
  // Bookings only: the other collections were four unused requests per visit.
  const data = useConversionsData({ only: ["appointments"] });
  const { appointments, appointmentsTotal, loading, loadingMore, errors, loadMoreErrors, reload, loadMore } = data;
  // The API lists bookings by when they were made, so one made long ago for tomorrow is on a later page: read on
  // until every booking is here. A page that added nothing (the same rows again) ends it, as a failed one does.
  const readFrom = useRef<AppointmentRecord[] | null>(null);
  const moreToRead = !loading && !errors.appointments && !loadMoreErrors.appointments
    && appointments.length < Math.min(appointmentsTotal, READ_ON_MAX) && readFrom.current !== appointments;
  const reading = moreToRead || loadingMore === "appointments";
  useEffect(() => {
    if (!moreToRead || loadingMore) return;
    readFrom.current = appointments;
    void loadMore("appointments");
  }, [moreToRead, loadingMore, appointments, loadMore]);
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useWidth(rootRef);
  const docked = width >= 900;

  const [view, setViewState] = useState<View>(() => {
    try { return localStorage.getItem(VIEW_KEY) === "calendar" ? "calendar" : "list"; } catch { return "list"; }
  });
  const setView = (next: View) => {
    setViewState(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* this visit only */ }
  };
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [showAllToConfirm, setShowAllToConfirm] = useState(false);
  /** The calendar's chosen day, as a tenant day key ("2026-10-16"). */
  const [calendarDay, setCalendarDay] = useState<string | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [moving, setMoving] = useState<AppointmentRecord | null>(null);
  const [overrides, setOverrides] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<Set<number>>(() => new Set());

  /* ----- Google Calendar ----- */
  const [gcal, setGcal] = useState<GoogleCalendarConnection | null | undefined>(undefined);
  useEffect(() => {
    // The calendar's connection is an administrator's (the support role cannot read it).
    if (!isAdmin) return;
    let alive = true;
    apiFetch<GoogleCalendarConnection>("/integrations/google-calendar")
      .then((c) => alive && setGcal(c && typeof c === "object" ? c : null))
      // A failed read says nothing about the connection: no line, never "Collega Google Calendar".
      .catch(() => {});
    return () => { alive = false; };
  }, [isAdmin]);
  // Back from Google in this tab (popup blocked): ?google_calendar=connected|error.
  useGoogleCalendarReturn({ en: lang === "en", onConnected: setGcal });

  /* ----- Entries and groups ----- */
  const baseEntries = useMemo<Entry[]>(() => appointments.map((a) => {
    const when = appointmentDate(a);
    return { a, when, day: when ? toZonedDateKey(when) : "", status: a.status || "scheduled" };
  }), [appointments]);
  // A status in flight makes a new entry for that booking only: the other rows keep theirs (and their memo).
  const entries = useMemo<Entry[]>(() => {
    if (Object.keys(overrides).length === 0) return baseEntries;
    return baseEntries.map((e) => {
      const status = overrides[e.a.id];
      return status && status !== e.status ? { ...e, status } : e;
    });
  }, [baseEntries, overrides]);
  const now = useAgendaNow(entries);
  const today = toZonedDateKey(new Date(now));

  const groups = useMemo(() => {
    const asc = (x: Entry, y: Entry) => (x.when!.getTime() - y.when!.getTime());
    const dated = entries.filter((e) => e.when);
    // A booking asked for in words ("martedì pomeriggio") waits for an answer like the others: after those with a date.
    const toConfirm = [
      ...dated.filter((e) => e.status === "scheduled" && e.when!.getTime() >= now).sort(asc),
      ...entries.filter((e) => e.status === "scheduled" && !e.when),
    ];
    const confirmSet = new Set(toConfirm);
    const upcoming = dated.filter((e) => !confirmSet.has(e) && e.day >= today).sort(asc);
    const byDay = new Map<string, Entry[]>();
    byDay.set(today, []);
    for (const e of upcoming) byDay.set(e.day, [...(byDay.get(e.day) || []), e]);
    const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
    const past = dated.filter((e) => e.day < today && !confirmSet.has(e)).sort((x, y) => -asc(x, y));
    const undated = entries.filter((e) => !e.when && !confirmSet.has(e));
    return { toConfirm, days, past, undated };
  }, [entries, now, today]);

  const weekCount = entries.filter((e) => e.when && e.status !== "cancelled" && dayDiff(today, e.day) >= 0 && dayDiff(today, e.day) < 7).length;
  useNavBadge("richieste/agenda", loading ? null : groups.toConfirm.length || null);

  const itemParam = params.item || urlParam("item");
  const selected = entries.find((e) => e.a.id === selectedId) ?? null;
  // On a wide page the panel always shows something: the first booking to confirm, else the next one. Never while a
  // link is still looking for its booking: another one in the panel would pass for it.
  useEffect(() => {
    if (loading || !docked || selected || itemParam) return;
    const first = groups.toConfirm[0] ?? groups.days.flatMap(([, list]) => list)[0] ?? groups.undated[0] ?? groups.past[0];
    if (first) setSelectedId(first.a.id);
  }, [loading, docked, selected, itemParam, groups]);

  // The calendar's first day (the first booking to confirm, else the next one) is chosen once: confirming that
  // booking takes it out of the group, and the list beside the calendar jumped to another day.
  const calKey = calendarDay ?? (groups.toConfirm[0]?.day || groups.days.find(([, l]) => l.length)?.[1][0]?.day || today);
  useEffect(() => {
    if (view === "calendar" && !loading && !reading && !calendarDay && appointments.length > 0) setCalendarDay(calKey);
  }, [view, loading, reading, calendarDay, appointments.length, calKey]);

  /* ----- Deep link: ?item=<appointment id> ----- */
  // The rows a return to the page starts from may be minutes old, so a booking newer than them (a notification)
  // is looked for in a fresh list once. A page that opened loading has just read it.
  const linkReloaded = useRef(loading);
  useEffect(() => {
    // A list that did not load says nothing about the booking: the link waits for "Riprova".
    if (loading || !itemParam || errors.appointments) return;
    const found = entries.find((e) => e.a.id === Number(itemParam));
    if (!found && reading) return; // it may be on a page still to come
    if (!found && !linkReloaded.current) {
      linkReloaded.current = true;
      void reload();
      return;
    }
    if (found) {
      setSelectedId(found.a.id);
      if (found.day && found.day < today) setShowPast(true);
      setSheetOpen(true);
      // Highlight: bring the row into view once the past group (if needed) has rendered.
      requestAnimationFrame(() => document
        .querySelector(`.a3-agenda-row[data-appointment-id="${found.a.id}"]`)
        ?.scrollIntoView({ block: "center" }));
    } else {
      toast.message(t(appointmentsTotal > appointments.length ? "conversions.agenda.linkNotLoaded" : "conversions.agenda.linkGone"));
    }
    // Out of the router too, or Aggiorna would reopen a sheet the user closed.
    clearParams(["item"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, itemParam, reading, appointments.length]);

  useNavIntent("export", () => isAdmin && void exportAll(EXPORT_PATHS.appointments, t, exportWriter("appointments", "csv", t)));

  const select = useCallback((e: Entry) => {
    setSelectedId(e.a.id);
    if (!docked) setSheetOpen(true);
  }, [docked]);

  // Where focus goes back when the sheet closes. It has no Radix Trigger (a row or a link opens it), so focus fell
  // to <body>: the element focused at open, or the booking's row when that is gone (as request-sheet.tsx).
  const sheetShown = !docked && sheetOpen && !!selected;
  const sheetFrom = useRef<Element | null>(null);
  // A layout effect runs before Radix moves focus into the sheet.
  useLayoutEffect(() => {
    if (sheetShown) sheetFrom.current = document.activeElement;
  }, [sheetShown]);
  const restoreFocus = (event: Event) => {
    const from = sheetFrom.current;
    const target = from instanceof HTMLElement && from.isConnected && from !== document.body
      ? from
      : document.querySelector<HTMLElement>(`.a3-agenda-row[data-appointment-id="${selectedId}"] .a3-agenda-open`);
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: false });
  };

  /* ----- Actions ----- */
  // The data hook hands back a new object each render: read it through a ref
  // so the handlers below keep one identity for the memoised rows.
  const dataRef = useRef(data);
  dataRef.current = data;
  const setStatus = useCallback(async (a: AppointmentRecord, status: string) => {
    const data = dataRef.current;
    setOverrides((prev) => ({ ...prev, [a.id]: status }));
    setBusy((prev) => new Set(prev).add(a.id));
    try {
      await applyStatus(t, () => data.updateAppointmentStatus(a.id, status), status, "appointment");
    } catch {
      // Already explained by a toast; the row goes back.
    } finally {
      setOverrides((prev) => { const next = { ...prev }; delete next[a.id]; return next; });
      setBusy((prev) => { const next = new Set(prev); next.delete(a.id); return next; });
    }
  }, [t]);
  const confirmBooking = useCallback((a: AppointmentRecord) => void setStatus(a, "confirmed"), [setStatus]);

  const askCancel = (a: AppointmentRecord) => setConfirm(
    cancelBookingRequest(appointmentName(a) || appointmentEmail(a) || `#${a.id}`, t, () => setStatus(a, "cancelled")),
  );

  const askDelete = (a: AppointmentRecord) => setConfirm({
    title: t("conversions.agenda.deleteTitle"),
    description: t("conversions.agenda.deleteBody").replace("{name}", appointmentName(a) || appointmentEmail(a) || `#${a.id}`),
    confirmLabel: t("conversions.delete"),
    run: async () => {
      await data.deleteAppointment(a.id);
      if (selectedId === a.id) { setSelectedId(null); setSheetOpen(false); }
    },
  });

  const askDeleteAll = () => setConfirm({
    title: t("conversions.agenda.deleteAllTitle"),
    description: t(appointmentsTotal === 1 ? "conversions.agenda.deleteAllBodyOne" : "conversions.agenda.deleteAllBody").replace("{count}", formatNumber(appointmentsTotal)),
    confirmLabel: t("conversions.deleteAll"),
    run: () => data.deleteAllAppointments(),
  });

  if (!visible.includes("appointments")) {
    return (
      <div className="a3-agenda">
        <PageHead title={t("conversions.agenda.title")} />
        <ResultsState icon={Calendar} title={t("conversions.empty.appointments.title")} description={t("conversions.agenda.toolOff")} action={<ConfigureResultsTools />} />
      </div>
    );
  }

  const subtitle = loading ? t("conversions.agenda.subtitleLoading") : t("conversions.agenda.subtitle")
    .replace("{week}", String(weekCount))
    .replace("{confirm}", String(groups.toConfirm.length));

  const row = (e: Entry, showDay?: boolean) => (
    <AgendaRow
      key={e.a.id}
      entry={e}
      showDay={showDay}
      t={t}
      past={isPast(e, now)}
      busy={busy.has(e.a.id)}
      on={selectedId === e.a.id}
      onSelect={select}
      onConfirm={confirmBooking}
    />
  );

  // Hundreds waiting would push the days out of reach; the open one always has its row.
  const toConfirmShown = showAllToConfirm || groups.toConfirm.findIndex((e) => e.a.id === selectedId) >= TO_CONFIRM_FIRST
    ? groups.toConfirm : groups.toConfirm.slice(0, TO_CONFIRM_FIRST);
  const listView = (
    <div className="a3-agenda-groups">
      {groups.toConfirm.length > 0 && (
        <AgendaGroup label={t("conversions.agenda.toConfirmGroup")}>
          {toConfirmShown.map((e) => row(e, true))}
          {toConfirmShown.length < groups.toConfirm.length && (
            <button type="button" className="a3-agenda-past" onClick={() => setShowAllToConfirm(true)}>
              {t("conversions.agenda.showAllToConfirm").replace("{count}", String(groups.toConfirm.length))}
            </button>
          )}
        </AgendaGroup>
      )}
      {groups.days.map(([day, list]) => (
        <AgendaGroup key={day} label={dayHeading(day, today, t)}>
          {day === today ? <TodayRows list={list} now={now} t={t} row={row} /> : list.map((e) => row(e))}
        </AgendaGroup>
      ))}
      {groups.undated.length > 0 && (
        <AgendaGroup label={t("conversions.agenda.undated")}>
          {groups.undated.map((e) => row(e))}
        </AgendaGroup>
      )}
      {groups.past.length > 0 && (
        showPast ? (
          <AgendaGroup label={t("conversions.agenda.past")}>
            {groups.past.map((e) => row(e, true))}
          </AgendaGroup>
        ) : (
          <button type="button" className="a3-agenda-past" onClick={() => setShowPast(true)}>
            {t("conversions.agenda.showPast").replace("{count}", String(groups.past.length))}
          </button>
        )
      )}
    </div>
  );

  // The picker speaks browser-local dates: hand it the tenant's days by their parts.
  const dates = [...new Set(entries.filter((e) => e.day).map((e) => e.day))].map(pickerDate);
  const calDay = pickerDate(calKey);
  // Month and weekday names in the dashboard's language, not the browser's (it showed "December", "Su Mo").
  const calLocale = String(lang).startsWith("en") ? undefined : itLocale;
  // The dot under a booked day is only drawn: its name says it too, after the picker's own words.
  const dayLabel: Labels["labelDayButton"] = (date, modifiers, options, dateLib) => {
    const own = calLocale?.labels?.labelDayButton;
    const label = (typeof own === "function" ? own : labelDayButton)(date, modifiers, options, dateLib);
    return modifiers.hasAppointment ? `${label}, ${t("conversions.agenda.dayBooked")}` : label;
  };
  const calendarView = (
    <div className="a3-agenda-cal">
      <div className="a3-agenda-calbox">
        <CalendarWidget
          mode="single"
          selected={calDay}
          onSelect={(d) => d && setCalendarDay(pickerKey(d))}
          defaultMonth={calDay}
          today={pickerDate(today)}
          modifiers={{ hasAppointment: dates }}
          modifiersClassNames={{ hasAppointment: "ar-cal-has-appointment" }}
          labels={{ labelDayButton: dayLabel }}
          locale={calLocale}
        />
      </div>
      <AgendaGroup label={dayHeading(calKey, today, t)}>
        {entries.filter((e) => e.day === calKey).sort((x, y) => x.when!.getTime() - y.when!.getTime()).map((e) => row(e))}
        {!entries.some((e) => e.day === calKey) && <p className="a3-agenda-none">{t("conversions.noAppointmentsOnDate")}</p>}
      </AgendaGroup>
    </div>
  );

  const detail = selected && (
    <AgendaDetail
      entry={selected}
      now={now}
      t={t}
      busy={busy.has(selected.a.id)}
      onStatus={setStatus}
      onCancel={askCancel}
      // The support role changes the status only (status_only_for_support); moving and deleting are an admin's.
      onMove={isAdmin ? setMoving : undefined}
      onDelete={isAdmin ? askDelete : undefined}
      onClose={docked ? undefined : () => setSheetOpen(false)}
    />
  );

  let body: ReactNode;
  if (errors.appointments) {
    body = <ResultsError title={t("conversions.errors.appointments")} description={t("conversions.errors.description")} retryLabel={t("conversions.errors.retry")} onRetry={() => void reload()} />;
  } else if (!appointments.length) {
    body = appointmentsTotal === 0
      ? <ResultsState icon={Calendar} title={t("conversions.empty.appointments.title")} description={named(t, "conversions.empty.appointments.description", assistantName(settings, ""))} action={<ConfigureResultsTools />} />
      : <ResultsState icon={RefreshCw} title={t("conversions.empty.unloadedTitle")} description={t("conversions.empty.unloadedDescription")}
          action={<Button variant="secondary" disabled={!!loadingMore} onClick={() => void loadMore("appointments")}>{t("conversions.loadMore")}</Button>} />;
  } else {
    body = (
      <div className="a3-agenda-list">
        {view === "list" ? listView : calendarView}
        {loadMoreErrors.appointments ? (
          <ResultsError title={t("conversions.errors.moreTitle")} description={t("conversions.errors.moreDescription")} retryLabel={t("conversions.errors.retry")} onRetry={() => void loadMore("appointments")} loading={loadingMore === "appointments"} />
        ) : (
          <LoadMoreBar shown={appointments.length} total={appointmentsTotal} loading={loadingMore === "appointments"} onLoadMore={() => void loadMore("appointments")} t={t} />
        )}
      </div>
    );
  }

  return (
    <div className="a3-agenda" ref={rootRef}>
      <div className="a3-agenda-split">
      <div className="a3-agenda-main">
      <PageHead
        title={t("conversions.agenda.title")}
        subtitle={subtitle}
        actions={
          <>
            {isAdmin && <CalendarState connection={gcal} t={t} lang={lang} />}
            <IconButton icon={RefreshCw} label={t("common.refresh")} onClick={() => void reload()} disabled={loading} className={loading ? "a3-spin" : undefined} />
            {isAdmin && !loading && appointmentsTotal > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton icon={MoreHorizontal} label={t("conversions.board.moreActions")} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="a3-menu">
                  {(["csv", "json"] as const).map((format) => (
                    <DropdownMenuItem key={format} onSelect={() => void exportAll(EXPORT_PATHS.appointments, t, exportWriter("appointments", format, t))}>
                      <Download aria-hidden="true" />
                      {`${t("conversions.agenda.export")} · ${format.toUpperCase()}`}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="a3-danger" onSelect={askDeleteAll}>
                    <Trash2 aria-hidden="true" />
                    {t("conversions.board.deleteAll.appointments")}
                    <span className="a3-menu-count">{formatNumber(appointmentsTotal)}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Segmented<View>
              size="sm"
              aria-label={t("conversions.board.viewLabel")}
              value={view}
              onValueChange={setView}
              options={[
                { value: "list", icon: List, label: t("conversions.agenda.listView") },
                { value: "calendar", icon: CalendarDays, label: t("conversions.calendarView") },
              ]}
            />
          </>
        }
      />

      <div className="a3-content" aria-busy={loading}>
        {loading && <span role="status" className="sr-only">{t("conversions.loading")}</span>}
        <Bones name="conversions-agenda" loading={loading} className="a3-bones">
          <>{body}</>
        </Bones>
      </div>
      </div>
      {docked && !loading && detail && <aside className="a3-agenda-detail ark-on-fill" aria-label={t("conversions.agenda.detail")}>{detail}</aside>}
      {/* Loading holds the detail's place, so the list's skeleton has the list's width. */}
      {docked && loading && <div className="a3-agenda-detail a3-agenda-detail-wait" aria-hidden="true" />}
      </div>

      {!docked && (
        <DialogPrimitive.Root open={sheetShown} onOpenChange={setSheetOpen}>
          <SurfacePortal portal={DialogPrimitive.Portal}>
            <DialogPrimitive.Overlay className="a3-scrim" />
            <DialogPrimitive.Content className="a3-sheet a3-sheet-agenda ark-on-fill" aria-describedby={undefined} onCloseAutoFocus={restoreFocus}>
              {detail}
            </DialogPrimitive.Content>
          </SurfacePortal>
        </DialogPrimitive.Root>
      )}
      <RescheduleDialog appointment={moving} onClose={() => setMoving(null)} t={t} onSave={data.rescheduleAppointment} />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}

/* ---------- Pieces ---------- */

function AgendaGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="a3-agenda-group" aria-label={label}>
      <h2 className="a3-lbl">{label}</h2>
      <div className="a3-agenda-rows">{children}</div>
    </section>
  );
}

/** Today's rows with the "now" line between what is over and what is next. */
function TodayRows({ list, now, t, row }: { list: Entry[]; now: number; t: T; row: (e: Entry) => ReactNode }) {
  const split = list.findIndex((e) => e.when!.getTime() > now);
  const at = split === -1 ? list.length : split;
  return (
    <>
      {list.slice(0, at).map((e) => row(e))}
      <NowLine key="now" t={t} />
      {list.slice(at).map((e) => row(e))}
      {list.length === 0 && <p className="a3-agenda-none">{t("conversions.agenda.nothingToday")}</p>}
    </>
  );
}

/** The "now" line: its own minute clock, so only the label renders each minute. */
function NowLine({ t }: { t: T }) {
  const label = t("conversions.agenda.now").replace("{time}", clock(new Date(useNow())));
  return (
    <div className="a3-now" role="note" aria-label={label}>
      <span>{label}</span>
    </div>
  );
}

/** One booking. Memoised: a status change or the agenda's clock renders only the rows they change. */
const AgendaRow = memo(function AgendaRow({ entry, showDay, t, past, busy, on, onSelect, onConfirm }: {
  entry: Entry;
  showDay?: boolean;
  t: T;
  /** The booking's time is over. */
  past: boolean;
  busy: boolean;
  /** The booking shown in the detail panel. */
  on: boolean;
  onSelect: (e: Entry) => void;
  onConfirm: (a: AppointmentRecord) => void;
}) {
  const { a, when } = entry;
  const name = appointmentName(a) || appointmentEmail(a) || t("conversions.board.visitor");
  const service = appointmentService(a);
  const tone = entryTone(entry, past);
  const waiting = entry.status === "scheduled" && !past;
  // The day comes first where no heading says it: on a phone the line's end is cut beside "Conferma".
  const second = (showDay
    ? [when ? shortDay(when) : a.timeslot, service]
    : [service, waiting ? "" : entryLabel(entry, past, t)]
  ).filter(Boolean).join(" · ") || (when ? "" : a.timeslot);
  return (
    <div className={cn("a3-agenda-row", on && "a3-on ark-on-fill", entry.status === "cancelled" && "a3-cancelled", busy && "a3-row-busy")} data-appointment-id={a.id}>
      <button type="button" className="a3-agenda-open" aria-current={on || undefined} onClick={() => onSelect(entry)}>
        <span className="a3-agenda-time">{when ? clock(when) : "–"}</span>
        <span className={cn("a3-dot", `ark-c-${tone}`)} aria-hidden="true" />
        <span className="a3-agenda-text">
          <b>{name}</b>
          {second && <small>{second}</small>}
        </span>
        <span className="sr-only">{entryLabel(entry, past, t)}</span>
      </button>
      {waiting && when && (
        <Button size="sm" variant="secondary" className="a3-agenda-confirm" disabled={busy} onClick={() => onConfirm(a)}
          aria-label={`${t("conversions.agenda.confirm")}: ${name}`}>
          {t("conversions.agenda.confirm")}
        </Button>
      )}
    </div>
  );
});

function AgendaDetail({ entry, now, t, busy, onStatus, onCancel, onMove, onDelete, onClose }: {
  entry: Entry;
  now: number;
  t: T;
  busy: boolean;
  onStatus: (a: AppointmentRecord, status: string) => void;
  onCancel: (a: AppointmentRecord) => void;
  /** Admins only, as onDelete. */
  onMove?: (a: AppointmentRecord) => void;
  onDelete?: (a: AppointmentRecord) => void;
  onClose?: () => void;
}) {
  const { a, when } = entry;
  const name = appointmentName(a) || appointmentEmail(a) || t("conversions.board.visitor");
  const phone = appointmentPhone(a);
  const email = appointmentEmail(a);
  const minutes = appointmentMinutes(a);
  const service = appointmentService(a);
  const chat = appointmentChatNote(a);
  const Title = onClose ? DialogPrimitive.Title : "h2";
  const sub = [service, minutes ? t("conversions.agenda.minutes").replace("{n}", String(minutes)) : ""].filter(Boolean).join(" · ");
  return (
    <div className="a3-detail">
      <div className="a3-detail-top">
        <Tag tone={entryTone(entry, isPast(entry, now))}>{entryLabel(entry, isPast(entry, now), t)}</Tag>
        <span className="a3-sp" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton icon={MoreHorizontal} label={t("common.actions")} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="a3-menu min-w-[210px]">
            <DropdownMenuLabel className="a3-menu-label">{t("labels.status")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={entry.status} onValueChange={(s) => {
              if (s === entry.status) return;
              // Asked first, as the "Annulla" button below.
              if (s === "cancelled") onCancel(a);
              else onStatus(a, s);
            }}>
              {APPOINTMENT_STATUSES.map((s) => (
                <DropdownMenuRadioItem key={s} value={s} disabled={busy}>{appointmentLabel(s, isPast(entry, now), t)}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {(email || onDelete) && <DropdownMenuSeparator />}
            {email && (
              <DropdownMenuItem asChild>
                <a href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Re: ${t("conversions.appointment")}`)}`}>
                  <Mail aria-hidden="true" />
                  {t("conversions.board.replyEmail")}
                </a>
              </DropdownMenuItem>
            )}
            {onDelete && (
              <DropdownMenuItem className="a3-danger" onSelect={() => onDelete(a)}>
                <Trash2 aria-hidden="true" />
                {t("conversions.delete")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {onClose && <IconButton icon={X} label={t("common.close")} onClick={onClose} />}
      </div>

      <div className="a3-detail-title">
        <Title>{when ? longWhen(when) : a.timeslot || t("conversions.agenda.undated")}</Title>
        {sub && <p>{sub}</p>}
      </div>

      <div className="a3-detail-who">
        <Avatar name={name} size="m" />
        <div>
          <b>{name}</b>
          {phone && <a href={`tel:${phone}`}>{phone}</a>}
          {email && <a href={`mailto:${email}`}>{email}</a>}
        </div>
      </div>

      {chat && (
        <div className="a3-note a3-note-panel">
          <span>{t("conversions.agenda.chatNote")}</span>
          <p>{chat}</p>
        </div>
      )}
      {a.notes && (
        <div className="a3-note a3-note-panel">
          <span>{t("conversions.notes")}</span>
          <p>{a.notes}</p>
        </div>
      )}
      {a.tags && a.tags.length > 0 && <p className="a3-faint">{t("conversions.tags")}: {a.tags.join(", ")}</p>}
      <div className="a3-detail-meta">
        <Clock aria-hidden="true" />
        {t("conversions.agenda.received").replace("{when}", receivedLabel(a.created_at, t))}
      </div>

      <span className="a3-sp" />
      <div className="a3-detail-actions">
        {entry.status === "scheduled" ? (
          <Button className="a3-detail-primary" disabled={busy} onClick={() => onStatus(a, "confirmed")}>
            <Check aria-hidden="true" />
            {t("conversions.agenda.confirmAppointment")}
          </Button>
        ) : entry.status === "confirmed" ? (
          <Button className="a3-detail-primary" disabled={busy} onClick={() => onStatus(a, "completed")}>
            <Check aria-hidden="true" />
            {t("conversions.agenda.markCompleted")}
          </Button>
        ) : (
          <Button variant="secondary" className="a3-detail-primary" disabled={busy} onClick={() => onStatus(a, "scheduled")}>
            {t("conversions.board.reopen")}
          </Button>
        )}
        <div className="a3-detail-pair">
          {onMove && <Button variant="secondary" onClick={() => onMove(a)}>{t("conversions.agenda.move")}</Button>}
          {entry.status !== "cancelled" && (
            <Button variant="secondary" className="a3-red" disabled={busy} onClick={() => onCancel(a)}>{t("conversions.agenda.cancel")}</Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The Google Calendar line in the head: connected, needs attention, or not connected. It only says
 * the state: the calendar is connected and managed in Integrazioni e canali, where each form opens.
 */
function CalendarState({ connection, t, lang }: {
  connection: GoogleCalendarConnection | null | undefined;
  t: T;
  lang: string;
}) {
  if (connection === undefined) return null;
  // Nothing to offer where AlphaRecall has no Google OAuth client yet.
  if (connection && !connection.connected && connection.oauth_ready === false) return null;
  const open = { to: "integrazioni/integrazioni", intent: "google-calendar" } as const;
  const live = connection?.connected && connection.status === "enabled" && !connection.error_code;
  if (live) {
    return (
      <NavLink {...open} className="a3-gcal a3-gcal-on" title={connection!.calendar_name || undefined}>
        <Check aria-hidden="true" />
        {t("conversions.agenda.gcalConnected")}
      </NavLink>
    );
  }
  const problem = connection?.connected && connection.error_code ? googleCalendarErrorCopy(connection.error_code, lang === "en") : null;
  if (connection?.connected) {
    return (
      <NavLink {...open} className="a3-gcal a3-gcal-warn" title={problem?.text}>
        {problem?.reconnect ? t("conversions.agenda.gcalReconnect") : problem ? t("conversions.agenda.gcalProblem") : t("conversions.agenda.gcalPaused")}
      </NavLink>
    );
  }
  return (
    <NavLink {...open} className="a3-gcal a3-gcal-connect">
      <Calendar aria-hidden="true" />
      {t("conversions.agenda.gcalConnect")}
    </NavLink>
  );
}

/** "Sposta": a new day and time in the business's zone; a connected calendar checks for clashes. */
function RescheduleDialog({ appointment, onClose, onSave, t }: {
  appointment: AppointmentRecord | null;
  onClose: () => void;
  onSave: (id: number, window: { starts_at: string; ends_at: string; timezone?: string | null }) => Promise<void>;
  t: T;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  // As typed: a number would turn an emptied field into 30 at once, and "45" into 3045.
  const [minutes, setMinutes] = useState("30");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!appointment) return;
    // A booking with no exact date starts empty: filled with this minute, one click on "Sposta" booked it for now.
    const when = appointmentDate(appointment);
    const parts = when ? zonedParts(when, getTimezone()) : { date: "", time: "" };
    setDate(parts.date);
    setTime(parts.time);
    setMinutes(String(appointmentMinutes(appointment) ?? 30));
  }, [appointment]);
  /** What the visitor asked for in words ("martedì pomeriggio"), when the booking has no exact date. */
  const asked = appointment && !appointmentDate(appointment) ? appointment.timeslot : "";
  const length = Number(minutes);
  // A booking longer than a day (made elsewhere) can still be moved with the length it has.
  const lengthOk = Number.isInteger(length)
    && ((length >= MOVE_MINUTES.min && length <= MOVE_MINUTES.max) || (!!appointment && length === appointmentMinutes(appointment)));
  const lengthWrong = !!appointment && minutes !== "" && !lengthOk;

  const save = async () => {
    if (!appointment || !lengthOk) return;
    // The fields were filled in the tenant zone (zonedParts), so they are read back in it.
    const window = moveWindow(date, normalizeTime(time), length, getTimezone());
    if (!window) {
      // An incomplete field or a time the clock change skips.
      toast.error(t("conversions.agenda.moveErrors.invalid"));
      return;
    }
    if (Date.parse(window.starts_at) < Date.now()) {
      // The server refuses it with a detail the proxy turns into a generic failure.
      toast.error(t("conversions.agenda.moveErrors.past"));
      return;
    }
    setSaving(true);
    try {
      await onSave(appointment.id, window);
      toast.success(t("conversions.agenda.moved").replace("{when}", longWhen(new Date(window.starts_at))));
      onClose();
    } catch (cause) {
      toast.error(t(moveErrorKey(cause)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!appointment} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="a3-confirm max-w-sm">
        <DialogHeadingWithHelp title={t("conversions.agenda.moveTitle")} help={t("conversions.agenda.moveBody")} />
        {asked && <p className="text-sm text-muted-foreground">{t("conversions.agenda.moveAsked").replace("{when}", () => asked)}</p>}
        <div className="a3-move-fields">
          <div>
            <Label htmlFor="a3-move-date">{t("conversions.agenda.moveDate")}</Label>
            <DateField id="a3-move-date" value={date} onChange={setDate} ariaLabel={t("conversions.agenda.moveDate")} placeholder={t("conversions.agenda.moveDatePick")}
              min={toZonedDateKey(new Date())} className="w-full" />
          </div>
          <div>
            <Label htmlFor="a3-move-time">{t("conversions.agenda.moveTime")}</Label>
            {/* Typed in 24 hours, as in Dati attività: the browser's time input shows AM/PM on an English browser. */}
            <Input id="a3-move-time" type="text" inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={5} list="a3-move-times" placeholder="09:00"
              value={time} onChange={(e) => setTime(e.target.value)} onBlur={(e) => setTime(normalizeTime(e.target.value))} />
            <datalist id="a3-move-times">{HALF_HOURS.map((slot) => <option key={slot} value={slot} />)}</datalist>
          </div>
          <div>
            <Label htmlFor="a3-move-minutes">{t("conversions.agenda.duration")}</Label>
            <Input id="a3-move-minutes" type="number" min={MOVE_MINUTES.min} max={MOVE_MINUTES.max} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)}
              aria-invalid={lengthWrong || undefined} aria-describedby={lengthWrong ? "a3-move-minutes-range" : undefined} />
            {lengthWrong && (
              <p id="a3-move-minutes-range" className="a3-faint">
                {t("conversions.agenda.durationRange").replace("{min}", String(MOVE_MINUTES.min)).replace("{max}", String(MOVE_MINUTES.max))}
              </p>
            )}
          </div>
        </div>
        <div className="a3-confirm-actions">
          <Button variant="secondary" onClick={onClose} disabled={saving}>{t("common.cancel")}</Button>
          <Button onClick={() => void save()} disabled={saving || !date || !time || !lengthOk}>
            {saving && <RefreshCw className="animate-spin" aria-hidden="true" />}
            {t("conversions.agenda.moveSave")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
