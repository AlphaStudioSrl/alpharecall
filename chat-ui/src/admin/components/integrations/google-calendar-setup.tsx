import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch, errorText } from "@/admin/lib/api";
import { createT, interpolate, plural, type TFunction } from "@/admin/lib/i18n";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { Toggle } from "@/admin/components/shared/kit";
import { SELECT_CLASS } from "@/admin/components/settings/integration-row-shared";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { HALF_HOURS, minutesOf, normalizeTime } from "@/admin/lib/week-hours";
import { NumberField, clampWhole } from "./number-field";
import { googleCalendarErrorCopy, useGoogleCalendarConnect } from "./use-google-calendar-connect";

export type GoogleCalendarConnection = {
  /** Null while nothing was ever connected (the API then answers status "disconnected"). */
  id: number | null;
  public_id: string | null;
  slug: "google-calendar";
  status: string;
  connected: boolean;
  calendar_id: string | null;
  calendar_name: string | null;
  calendar_timezone: string | null;
  default_duration_minutes: number;
  event_title: string;
  conflict_checks: boolean;
  inbound_enabled: boolean;
  invite_attendee: boolean;
  create_google_meet: boolean;
  send_updates: "all" | "externalOnly" | "none";
  /** Bookable weekdays, 0 = Monday. */
  business_days: number[];
  business_start: string;
  business_end: string;
  min_notice_minutes: number;
  error_code: string | null;
  /** A Google consent window is still open. */
  authorizing: boolean;
  /** How the last consent ended: "connected" or a reason (access_denied, missing_scopes, ...). */
  last_connect_result?: string | null;
  webhook_connected: boolean;
  webhook_expires_at: string | null;
  oauth_ready: boolean;
  last_tested_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
};

type CalendarOption = {
  id: string;
  name: string;
  timezone: string;
  primary: boolean;
  access_role: "writer" | "owner";
};

type Props = {
  locale: "it" | "en";
  connection: GoogleCalendarConnection | null;
  loading: boolean;
  onChange: (connection: GoogleCalendarConnection | null) => void;
};

/** Monday first, as `business_days` counts them; the names are gcalSetup.weekdays. */
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const DURATION = { min: 5, max: 1440 } as const;
const NOTICE_OPTIONS = [0, 30, 60, 120, 240, 1440, 2880];

const draftFrom = (connection: GoogleCalendarConnection | null) => ({
  // A connection in error is still switched on: only the owner's switch says "disabled".
  enabled: connection?.status !== "disabled",
  calendar_id: connection?.calendar_id || "",
  default_duration_minutes: connection?.default_duration_minutes || 30,
  event_title: connection?.event_title || "Appuntamento",
  conflict_checks: connection?.conflict_checks ?? true,
  inbound_enabled: connection?.inbound_enabled ?? true,
  invite_attendee: connection?.invite_attendee ?? false,
  create_google_meet: connection?.create_google_meet ?? false,
  send_updates: connection?.send_updates || "none",
  business_days: connection?.business_days || [0, 1, 2, 3, 4],
  business_start: connection?.business_start || "09:00",
  business_end: connection?.business_end || "18:00",
  min_notice_minutes: connection?.min_notice_minutes ?? 60,
});

function noticeLabel(minutes: number, t: TFunction) {
  if (minutes === 0) return t("gcalSetup.noticeNone");
  if (minutes < 60) return interpolate(t("gcalSetup.noticeMinutes"), { n: minutes });
  if (minutes < 1440) return plural(t, "gcalSetup.noticeHour", "gcalSetup.noticeHours", minutes / 60);
  return plural(t, "gcalSetup.noticeDay", "gcalSetup.noticeDays", minutes / 1440);
}

export function GoogleCalendarSetup({ locale, connection, loading, onChange }: Props) {
  const en = locale === "en";
  const t = useMemo(() => createT(locale), [locale]);
  const [busy, setBusy] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<CalendarOption[]>([]);
  const [metadataError, setMetadataError] = useState(false);
  const [draft, setDraft] = useState(() => draftFrom(connection));
  /** A half-typed time ("1" on the way to "18") is not flagged until the hours are left. */
  const [typingHours, setTypingHours] = useState(false);

  const loadCalendars = () =>
    apiFetch<{ calendars: CalendarOption[] }>("/integrations/google-calendar/metadata")
      .then((result) => {
        setCalendars(result.calendars);
        setMetadataError(false);
      })
      .catch(() => setMetadataError(true));

  const { connect, connecting } = useGoogleCalendarConnect({
    en,
    onConnected: (next) => {
      onChange(next);
      // The same connection reconnected: the effect below does not run again.
      if (metadataError && next.connected) void loadCalendars();
    },
  });

  // The draft follows the saved settings, not each read of the connection: a test reads it again
  // (new times, maybe an error) and must not undo what the owner has not saved yet.
  const saved = JSON.stringify(draftFrom(connection));
  useEffect(() => {
    setDraft(draftFrom(connection));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  useEffect(() => {
    if (!connection?.connected) return;
    setMetadataError(false);
    void loadCalendars();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.connected, connection?.public_id]);

  // The calendar in use stays listed even when the list cannot be read.
  const options = useMemo(() => {
    const id = connection?.calendar_id;
    if (!id || calendars.some((calendar) => calendar.id === id)) return calendars;
    const inUse: CalendarOption = {
      id, name: connection?.calendar_name || id, timezone: connection?.calendar_timezone || "", primary: false, access_role: "writer",
    };
    return [inUse, ...calendars];
  }, [calendars, connection?.calendar_id, connection?.calendar_name, connection?.calendar_timezone]);
  const selected = options.find((calendar) => calendar.id === draft.calendar_id);

  const save = async () => {
    setBusy("save");
    try {
      const updated = await apiFetch<GoogleCalendarConnection>("/integrations/google-calendar", {
        method: "PUT",
        body: JSON.stringify({
          ...draft,
          default_duration_minutes: clampWhole(draft.default_duration_minutes, DURATION.min, DURATION.max, 30),
          business_start: normalizeTime(draft.business_start),
          business_end: normalizeTime(draft.business_end),
        }),
      });
      onChange(updated);
      toast.success(t("gcalSetup.saved"));
    } catch (cause) {
      toast.error(errorText(cause, t("gcalSetup.saveFailed")));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      await apiFetch("/integrations/google-calendar/test", { method: "POST" });
      onChange(await apiFetch<GoogleCalendarConnection>("/integrations/google-calendar"));
      toast.success(t("gcalSetup.testOk"));
    } catch {
      const current = await apiFetch<GoogleCalendarConnection>("/integrations/google-calendar", { cache: "reload" }).catch(() => null);
      if (current) onChange(current);
      toast.error(googleCalendarErrorCopy(current?.error_code, en).text);
    } finally {
      setBusy(null);
    }
  };

  const retryCalendars = async () => {
    setBusy("calendars");
    await loadCalendars();
    setBusy(null);
  };

  const sync = async () => {
    setBusy("sync");
    try {
      await apiFetch("/integrations/google-calendar/sync", { method: "POST" });
      toast.success(t("gcalSetup.syncStarted"));
    } catch (cause) {
      toast.error(errorText(cause, t("gcalSetup.syncFailed")));
    } finally {
      setBusy(null);
    }
  };

  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const askDisconnect = () => setConfirm({
    title: t("gcalSetup.disconnectTitle"),
    description: t("gcalSetup.disconnectBody"),
    confirmLabel: t("gcalSetup.disconnect"),
    run: disconnect,
  });

  const disconnect = async () => {
    setBusy("disconnect");
    try {
      await apiFetch("/integrations/google-calendar", { method: "DELETE" });
      onChange(null);
      setCalendars([]);
      toast.success(t("gcalSetup.disconnected"));
    } catch (cause) {
      toast.error(errorText(cause, t("gcalSetup.disconnectFailed")));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <p className="text-sm text-muted-foreground" role="status">{t("gcalSetup.loading")}</p>;

  if (!connection?.connected) {
    return (
      <section className="space-y-4 rounded-xl border p-4" aria-labelledby="google-calendar-connect-title">
        <div>
          <h4 id="google-calendar-connect-title" className="text-sm font-semibold">{t("gcalSetup.connectTitle")}</h4>
          <p className="text-xs text-muted-foreground">{t("gcalSetup.connectBody")}</p>
        </div>
        <p className="text-xs text-muted-foreground">{t("gcalSetup.connectAfter")}</p>
        <Button className="min-h-11 w-full sm:w-auto" onClick={connect} disabled={busy !== null || connecting}>
          {connecting ? t("gcalRow.waiting") : t("gcalRow.connectButton")}
        </Button>
      </section>
    );
  }

  const problem = connection.error_code ? googleCalendarErrorCopy(connection.error_code, en) : null;
  const toggleDay = (day: number) =>
    setDraft((current) => ({
      ...current,
      business_days: current.business_days.includes(day)
        ? current.business_days.filter((item) => item !== day)
        : [...current.business_days, day].sort((a, b) => a - b),
    }));
  // Read as they are saved: "24" becomes "00:00", which the API does not take as an end.
  const opens = minutesOf(normalizeTime(draft.business_start));
  const closes = minutesOf(normalizeTime(draft.business_end));
  const timesInvalid = !(closes > opens);
  const hoursInvalid = draft.business_days.length === 0 || timesInvalid;
  const showHoursInvalid = hoursInvalid && !typingHours;
  const timeField = (key: "business_start" | "business_end", id: string) => (
    // Typed in 24 hours, as in Dati attività: the browser's time input shows AM/PM on an English browser.
    <Input
      id={id} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={5} list="google-calendar-times" placeholder="09:00"
      value={draft[key]}
      aria-invalid={(timesInvalid && !typingHours) || undefined}
      aria-describedby={showHoursInvalid ? "google-calendar-hours-error" : undefined}
      onFocus={() => setTypingHours(true)}
      onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      onBlur={(event) => {
        const tidy = normalizeTime(event.target.value);
        setTypingHours(false);
        setDraft((current) => ({ ...current, [key]: tidy }));
      }}
    />
  );

  return (
    <div className="space-y-4">
      {problem ? (
        <div className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4" role="alert">
          <p className="text-sm">{problem.text}</p>
          {problem.reconnect ? (
            <Button className="min-h-11" onClick={connect} disabled={connecting}>
              {connecting ? t("gcalRow.waiting") : t("gcalSetup.reconnect")}
            </Button>
          ) : null}
        </div>
      ) : connection.status === "enabled" ? (
        <p className="text-sm text-muted-foreground" role="status">
          {interpolate(t("gcalSetup.connectedTo"), { name: String(connection.calendar_name), timezone: String(connection.calendar_timezone) })}
        </p>
      ) : null}

      <section className="space-y-3 rounded-xl border p-4" aria-labelledby="google-calendar-calendar-title">
        <LabelWithHelp help={t("gcalSetup.defaultsHelp")} label={t("gcalSetup.defaults")}>
          <h4 id="google-calendar-calendar-title" className="text-sm font-semibold">{t("gcalSetup.defaults")}</h4>
        </LabelWithHelp>
        {metadataError ? (
          <div className="space-y-2">
            <p className="text-xs text-destructive" role="alert">{t("gcalSetup.calendarsFailed")}</p>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" variant="outline" onClick={() => void retryCalendars()} disabled={busy !== null || connecting}>{t("common.retry")}</Button>
              {/* The problem above already has the button when Google asks for a reconnect. */}
              {problem?.reconnect ? null : (
                <Button className="min-h-11" variant="outline" onClick={connect} disabled={busy !== null || connecting}>
                  {connecting ? t("gcalRow.waiting") : t("gcalSetup.reconnect")}
                </Button>
              )}
            </div>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="google-calendar-id">{t("gcalSetup.calendar")}</Label>
            <select id="google-calendar-id" className={SELECT_CLASS} value={draft.calendar_id} onChange={(event) => setDraft({ ...draft, calendar_id: event.target.value })}>
              <option value="">{t("gcalSetup.selectCalendar")}</option>
              {options.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}{calendar.primary ? t("gcalSetup.primary") : ""}</option>)}
            </select>
            {selected?.timezone ? <p className="text-xs text-muted-foreground">{selected.timezone}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="google-calendar-duration">{t("gcalSetup.duration")}</Label>
            <NumberField id="google-calendar-duration" {...DURATION} step={5} value={draft.default_duration_minutes} onChange={(value) => setDraft((current) => ({ ...current, default_duration_minutes: value }))} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="google-calendar-title">{t("gcalSetup.eventTitle")}</Label>
          <Input id="google-calendar-title" maxLength={255} aria-describedby="google-calendar-title-hint" value={draft.event_title} onChange={(event) => setDraft({ ...draft, event_title: event.target.value })} />
          <p id="google-calendar-title-hint" className="text-xs text-muted-foreground">
            {interpolate(t("gcalSetup.eventTitleHint"), { title: draft.event_title.trim() || "Appuntamento" })}
          </p>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border p-4" aria-labelledby="google-calendar-hours-title">
        <LabelWithHelp help={t("gcalSetup.hoursHelp")} label={t("gcalSetup.hours")}>
          <h4 id="google-calendar-hours-title" className="text-sm font-semibold">{t("gcalSetup.hours")}</h4>
        </LabelWithHelp>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t("gcalSetup.days")}</legend>
          {DAYS.map((name, day) => (
            <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm has-[:checked]:bg-primary/5">
              <input type="checkbox" className="size-4 accent-current" checked={draft.business_days.includes(day)} onChange={() => toggleDay(day)} />
              {t(`gcalSetup.weekdays.${name}`)}
            </label>
          ))}
        </fieldset>
        <datalist id="google-calendar-times">{HALF_HOURS.map((time) => <option key={time} value={time} />)}</datalist>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="google-calendar-start">{t("gcalSetup.from")}</Label>
            {timeField("business_start", "google-calendar-start")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="google-calendar-end">{t("gcalSetup.to")}</Label>
            {timeField("business_end", "google-calendar-end")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="google-calendar-notice">{t("gcalSetup.notice")}</Label>
            <select id="google-calendar-notice" className={SELECT_CLASS} value={draft.min_notice_minutes} onChange={(event) => setDraft({ ...draft, min_notice_minutes: Number(event.target.value) })}>
              {NOTICE_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {noticeLabel(minutes, t)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {showHoursInvalid ? <p id="google-calendar-hours-error" className="text-xs text-destructive">{t("gcalSetup.hoursInvalid")}</p> : null}
      </section>

      <section className="space-y-2 rounded-xl border p-4" aria-labelledby="google-calendar-sync-title">
        <LabelWithHelp help={t("gcalSetup.syncHelp")} label={t("gcalSetup.sync")}>
          <h4 id="google-calendar-sync-title" className="text-sm font-semibold">{t("gcalSetup.sync")}</h4>
        </LabelWithHelp>
        {([
          ["conflict_checks", t("gcalSetup.conflictChecks")],
          ["inbound_enabled", t("gcalSetup.inbound")],
          ["invite_attendee", t("gcalSetup.invite")],
          ["create_google_meet", t("gcalSetup.meet")],
          ["enabled", t("gcalSetup.enabled")],
        ] as const).map(([key, label]) => (
          <div key={key} className="flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <Label htmlFor={`google-calendar-${key}`}>{label}</Label>
            <Toggle id={`google-calendar-${key}`} checked={draft[key]} onCheckedChange={(checked) => setDraft({ ...draft, [key]: checked })} />
          </div>
        ))}
        <div className="space-y-1.5 pt-1">
          <Label htmlFor="google-calendar-updates">{t("gcalSetup.updates")}</Label>
          <select id="google-calendar-updates" className={SELECT_CLASS} value={draft.send_updates} onChange={(event) => setDraft({ ...draft, send_updates: event.target.value as GoogleCalendarConnection["send_updates"] })}>
            <option value="none">{t("gcalSetup.updatesNone")}</option>
            <option value="externalOnly">{t("gcalSetup.updatesExternal")}</option>
            <option value="all">{t("gcalSetup.updatesAll")}</option>
          </select>
        </div>
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button className="min-h-11" onClick={save} disabled={busy !== null || !draft.calendar_id || !draft.event_title.trim() || hoursInvalid}>{busy === "save" ? t("common.saving") : t("gcalSetup.save")}</Button>
        <Button className="min-h-11" variant="outline" onClick={test} disabled={busy !== null || connection.status !== "enabled"}>{busy === "test" ? t("gcalSetup.testing") : t("gcalSetup.test")}</Button>
        <Button className="min-h-11" variant="outline" onClick={sync} disabled={busy !== null || connection.status !== "enabled"}>{busy === "sync" ? t("gcalSetup.queuing") : t("gcalSetup.syncNow")}</Button>
        <Button className="min-h-11" variant="destructive" onClick={askDisconnect} disabled={busy !== null}>{busy === "disconnect" ? t("gcalSetup.disconnecting") : t("gcalSetup.disconnect")}</Button>
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}
