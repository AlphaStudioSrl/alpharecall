/**
 * Opening hours as the business types them (Assistente > Dati attività):
 * a free-text string per weekday ("9:00-13:00, 15:00-19:00", "chiuso", "").
 * Shared by the admin's week view and the widget header's "open now" line.
 */
export type Range = [number, number];

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const DAY = 24 * 60;

/**
 * Minutes-from-midnight ranges in an hours string; [] when it is not a time range.
 * With `overnight`, a range that ends before its start ("22:00-02:00") runs
 * past midnight and ends after 24:00 ([1320, 1560]); without it, it is dropped.
 */
export function parseHours(text: string, overnight = false): Range[] {
  const ranges: Range[] = [];
  const re = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|–|—|alle|a|to)\s*(\d{1,2})(?:[:.](\d{2}))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const start = Number(m[1]) * 60 + Number(m[2] || 0);
    let end = Number(m[3]) * 60 + Number(m[4] || 0);
    if (end === 0) end = DAY;
    if (start >= DAY || end > DAY) continue;
    if (overnight && end < start) end += DAY;
    if (end > start) ranges.push([start, end]);
  }
  return ranges;
}

export const hhmm = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/** Day key and minutes of `date` in the business timezone; null for an unknown zone. */
export function nowIn(timezone: string, date: Date = new Date()): { day: Weekday; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || undefined,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    const day = get("weekday").slice(0, 3).toLowerCase() as Weekday;
    if (!WEEKDAYS.includes(day)) return null;
    return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
  } catch {
    return null;
  }
}

export type OpeningStatus =
  | { open: true; closesAt: string | null }
  | { open: false; opensAt: string; when: "today" | "tomorrow" | Weekday }
  | { open: false; opensAt: null; when: null };

/**
 * Whether the business is open at `date` and when that changes. Null when the
 * hours can't be trusted for it: none entered, or a day that has text but no
 * readable time range ("su appuntamento"), so the widget never guesses.
 * A day left empty or written as "chiuso" counts as closed.
 * closesAt is null while no closing falls within a day (open around the clock).
 */
export function openingStatus(
  hours: Record<string, unknown> | null | undefined,
  timezone: string,
  date: Date = new Date(),
): OpeningStatus | null {
  if (!hours || typeof hours !== "object") return null;
  const text = (d: Weekday) => (typeof hours[d] === "string" ? (hours[d] as string).trim() : "");
  const ranges: Record<Weekday, Range[]> = {} as Record<Weekday, Range[]>;
  let any = false;
  for (const d of WEEKDAYS) {
    const t = text(d);
    const r = parseHours(t, true);
    if (t && !r.length && !/^(chius[oa]|closed)\b/i.test(t)) return null;
    ranges[d] = r.sort((a, b) => a[0] - b[0]);
    if (r.length) any = true;
  }
  if (!any) return null;
  const now = nowIn(timezone, date);
  if (!now) return null;
  const today = ranges[now.day];
  const i = WEEKDAYS.indexOf(now.day);
  // Yesterday's range that ran past midnight is still open this morning.
  const spill = ranges[WEEKDAYS[(i + 6) % 7]]
    .filter(([, e]) => e > DAY)
    .map(([, e]): Range => [0, e - DAY]);
  const current = [...spill, ...today].find(([s, e]) => now.minutes >= s && now.minutes < e);
  if (current) {
    // Minutes from today's midnight. Midnight is not a closing when a range goes on from there
    // ("18:00-24:00", then "0:00-2:00"): follow the ranges that touch, day after day.
    let end = current[1];
    for (let step = 0; step <= 7 && end >= step * DAY; step++) {
      for (const [s, e] of ranges[WEEKDAYS[(i + step) % 7]]) {
        if (step * DAY + s <= end) end = Math.max(end, step * DAY + e);
      }
    }
    if (end - now.minutes > DAY) return { open: true, closesAt: null };
    return { open: true, closesAt: hhmm(end % DAY || DAY) };
  }
  const later = today.find(([s]) => s > now.minutes);
  if (later) return { open: false, opensAt: hhmm(later[0]), when: "today" };
  for (let step = 1; step <= 7; step++) {
    const d = WEEKDAYS[(i + step) % 7];
    if (ranges[d].length) return { open: false, opensAt: hhmm(ranges[d][0][0]), when: step === 1 ? "tomorrow" : d };
  }
  return { open: false, opensAt: null, when: null };
}
