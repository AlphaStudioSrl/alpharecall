/**
 * The opening-hours editor's model of one day (Assistente > Dati attività).
 *
 * Hours are stored as text per weekday ("9:00-13:00, 15:00-19:00", "" when closed): the widget's "open now"
 * line and the assistant read that text (src/lib/opening-hours.ts). The editor turns it into time slots and
 * back, so what it saves is always text they can read. Text that is not opening hours (typed by hand before
 * this editor, "333333", "su appuntamento") is kept as `note` until the owner replaces it.
 */
import { hhmm, parseHours } from "@/lib/opening-hours";

export type Slot = { from: string; to: string };
export type DayHours = { open: boolean; slots: Slot[]; note: string };

export const DEFAULT_SLOT: Slot = { from: "09:00", to: "18:00" };

/**
 * A time as the owner types it, in minutes: "9", "09", "930", "0930", "9:30", "9.30", "9,30", "9h30", "24" and
 * "24:00" (midnight at the end of the day). NaN for anything else.
 */
export function minutesOf(value: string): number {
  const raw = value.trim().toLowerCase();
  let m = /^(\d{1,2})(?:[:.,h](\d{2}))?$/.exec(raw);
  if (!m) {
    const digits = /^(\d{1,2})(\d{2})$/.exec(raw);
    if (!digits) return NaN;
    m = digits;
  }
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return NaN;
  return h * 60 + min;
}

/** The typed time written out ("930" to "09:30"), or the text as it was when it is not a time. */
export function normalizeTime(value: string): string {
  const minutes = minutesOf(value);
  return Number.isNaN(minutes) ? value : inputTime(minutes);
}

/** Every half hour of the day, for the time fields' suggestions. */
export const HALF_HOURS = Array.from({ length: 48 }, (_, i) => inputTime(i * 30));

/** Minutes as the time fields show them: "09:00"; midnight at the end of a day is "00:00". */
function inputTime(minutes: number): string {
  const m = minutes % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Text that holds time ranges and nothing else (separators, "e", "and" aside). */
function onlyRanges(text: string): boolean {
  const rest = text
    .replace(/(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|–|—|alle|a|to)\s*(\d{1,2})(?:[:.](\d{2}))?/gi, "")
    .replace(/\b(e|and|dalle|from)\b/gi, "")
    .replace(/[\s,;/|]+/g, "");
  return rest === "";
}

export function readDay(text: string | undefined | null): DayHours {
  const value = String(text || "").trim();
  if (!value || /^(chiuso|closed)$/i.test(value)) return { open: false, slots: [], note: "" };
  const ranges = parseHours(value);
  if (ranges.length && onlyRanges(value)) {
    return { open: true, slots: ranges.map(([s, e]) => ({ from: inputTime(s), to: inputTime(e) })), note: "" };
  }
  return { open: true, slots: [], note: value };
}

/** The end of a slot, with "00:00" read as midnight at the end of the day. */
const endMinutes = (value: string) => {
  const m = minutesOf(value);
  return m === 0 ? 24 * 60 : m;
};

export type DayProblem = "time" | "order" | "overlap" | "note" | "empty";

/** Why the day cannot be saved as it is, or null. */
export function dayProblem(day: DayHours): DayProblem | null {
  if (!day.open) return null;
  if (day.note && !day.slots.length) return "note";
  if (!day.slots.length) return "empty";
  const ranges = day.slots.map((slot) => [minutesOf(slot.from), endMinutes(slot.to)] as const);
  if (ranges.some(([s, e]) => Number.isNaN(s) || Number.isNaN(e))) return "time";
  if (ranges.some(([s, e]) => e <= s)) return "order";
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i][0] < sorted[i - 1][1]) return "overlap";
  return null;
}

/** The text to save: "" when closed, the slots in time order ("9:00-13:00, 15:00-19:00"), else the note as it was. */
export function writeDay(day: DayHours): string {
  if (!day.open) return "";
  if (!day.slots.length) return day.note;
  return day.slots
    .map((slot) => [minutesOf(slot.from), endMinutes(slot.to)] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([s, e]) => `${hhmm(s)}-${e === 24 * 60 ? "24:00" : hhmm(e)}`)
    .join(", ");
}

/**
 * A new slot for the day: two hours, an hour after the last closing; with no room left in the evening, the two
 * hours that end an hour before the first opening. Null when neither fits: a slot is never added over another.
 */
export function nextSlot(slots: Slot[]): Slot | null {
  const ends = slots.map((slot) => endMinutes(slot.to)).filter((m) => !Number.isNaN(m));
  if (!ends.length) return { ...DEFAULT_SLOT };
  const after = Math.max(...ends) + 60;
  if (after < 24 * 60) return { from: inputTime(after), to: inputTime(Math.min(after + 120, 24 * 60)) };
  const starts = slots.map((slot) => minutesOf(slot.from)).filter((m) => !Number.isNaN(m));
  const before = Math.min(...starts) - 180;
  return starts.length && before >= 0 ? { from: inputTime(before), to: inputTime(before + 120) } : null;
}
