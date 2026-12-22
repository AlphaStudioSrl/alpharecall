import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Plus, X } from "@/components/icons";
import { Toggle } from "@/admin/components/shared/kit";
import { interpolate } from "@/admin/lib/i18n";
import { DEFAULT_SLOT, HALF_HOURS, dayProblem, nextSlot, normalizeTime, type DayHours, type DayProblem } from "@/admin/lib/week-hours";

/** At most this many slots a day: morning, afternoon, evening. */
const MAX_SLOTS = 3;

const PROBLEM_KEYS: Record<DayProblem, string> = {
  time: "assistant.dati.hoursTime",
  order: "assistant.dati.hoursOrder",
  overlap: "assistant.dati.hoursOverlap",
  note: "assistant.dati.hoursNote",
  empty: "assistant.dati.hoursEmpty",
};

export function hoursProblemKey(problem: DayProblem): string {
  return PROBLEM_KEYS[problem];
}

/**
 * A 24-hour time typed freely ("9", "930", "18.30") and written out ("09:30") when the field is left, with the
 * half hours suggested. Not <input type="time">: that one follows the browser's locale (AM/PM, which the
 * layout cannot fit, and a clock button in every field).
 */
function TimeField({ value, label, invalid, errorId, onChange }: {
  value: string;
  label: string;
  invalid: boolean;
  /** The day's error line, read out with the field it is about. */
  errorId: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      maxLength={5}
      list="as-hours-times"
      className="as-time"
      value={value}
      placeholder="09:00"
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => {
        const tidy = normalizeTime(e.target.value);
        if (tidy !== e.target.value) onChange(tidy);
      }}
    />
  );
}

/**
 * The week, one row a day: open or closed, then its time slots. A day typed by hand before this editor that
 * is not opening hours shows its text with the two ways out (set hours, closed).
 */
export function HoursEditor({ days, value, onChange, t }: {
  days: { key: string; label: string }[];
  value: Record<string, DayHours>;
  onChange: (key: string, day: DayHours) => void;
  t: (key: string) => string;
}) {
  // A day switched on takes the slots of the nearest open day before it, so a week is set in a few clicks.
  const slotsBefore = (index: number) => {
    for (let i = index - 1; i >= 0; i -= 1) {
      const day = value[days[i].key];
      if (day.open && day.slots.length && !dayProblem(day)) return day.slots.map((slot) => ({ ...slot }));
    }
    return [{ ...DEFAULT_SLOT }];
  };
  // The day being typed in: a half-typed time ("1" on the way to "18") is not a time, closes before it opens or
  // overlaps, so nothing about its times is flagged until the day is left.
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <div className="as-week" role="group" aria-labelledby="as-hours-title">
      <datalist id="as-hours-times">{HALF_HOURS.map((time) => <option key={time} value={time} />)}</datalist>
      {days.map(({ key, label }, index) => {
        const day = value[key];
        const found = dayProblem(day);
        const aboutTimes = found === "time" || found === "order" || found === "overlap";
        const problem = aboutTimes && typing === key ? null : found;
        const invalid = aboutTimes && !!problem;
        const extra = day.open && day.slots.length > 0 && day.slots.length < MAX_SLOTS ? nextSlot(day.slots) : null;
        const errorId = `business-hours-${key}-error`;
        const set = (next: Partial<DayHours>) => onChange(key, { ...day, ...next });
        const setSlot = (i: number, field: "from" | "to", value: string) =>
          set({ slots: day.slots.map((slot, j) => (j === i ? { ...slot, [field]: value } : slot)) });
        return (
          <div key={key} className="as-day" data-open={day.open || undefined}>
            <span className="as-day-name" id={`business-hours-${key}-name`}>{label}</span>
            <span className="as-day-switch">
              <Toggle
                id={`business-hours-${key}`}
                checked={day.open}
                aria-labelledby={`business-hours-${key}-name business-hours-${key}-state`}
                // Closed, the day keeps its hours or text in the draft (writeDay saves it as ""): a switch touched
                // by mistake gives them back.
                onCheckedChange={(open) => set(open && !day.slots.length && !day.note ? { open, slots: slotsBefore(index) } : { open })}
              />
              <span id={`business-hours-${key}-state`} className="as-day-state">
                {t(day.open ? "assistant.dati.hoursOpen" : "assistant.dati.hoursClosed")}
              </span>
            </span>
            <div className="as-day-slots"
              onFocus={() => setTyping(key)} onBlur={() => setTyping((now) => (now === key ? null : now))}>
              {day.open && day.note && !day.slots.length ? (
                <span className="as-day-note">
                  <q>{day.note}</q>
                  <Button type="button" variant="ghost" size="sm" aria-describedby={problem ? errorId : undefined}
                    onClick={() => set({ slots: slotsBefore(index), note: "" })}>
                    {t("assistant.dati.hoursSet")}
                  </Button>
                </span>
              ) : null}
              {day.open ? day.slots.map((slot, i) => (
                <span key={i} className="as-slot">
                  <TimeField value={slot.from} label={interpolate(t("assistant.dati.hoursFrom"), { day: label })}
                    invalid={invalid} errorId={errorId} onChange={(value) => setSlot(i, "from", value)} />
                  <span aria-hidden="true" className="as-slot-dash">–</span>
                  <TimeField value={slot.to} label={interpolate(t("assistant.dati.hoursTo"), { day: label })}
                    invalid={invalid} errorId={errorId} onChange={(value) => setSlot(i, "to", value)} />
                  {day.slots.length > 1 ? (
                    <button type="button" className="as-slot-remove" aria-label={interpolate(t("assistant.dati.hoursRemove"), { day: label })}
                      onClick={() => set({ slots: day.slots.filter((_, j) => j !== i) })}>
                      <X aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              )) : null}
              {extra ? (
                <button type="button" className="as-slot-add" onClick={() => set({ slots: [...day.slots, extra] })}
                  aria-label={interpolate(t("assistant.dati.hoursAddFor"), { day: label })}>
                  <Plus aria-hidden="true" />{t("assistant.dati.hoursAdd")}
                </button>
              ) : null}
            </div>
            {problem ? <small id={errorId} className="ar-field-error as-day-error">{t(hoursProblemKey(problem))}</small> : null}
          </div>
        );
      })}
    </div>
  );
}
