/**
 * The .ics file behind "Aggiungi al calendario" on the booking confirmation
 * card: one VEVENT (RFC 5545), built in the browser, nothing asked of the server.
 * Times go out in UTC ("20261215T143000Z"), so every calendar places the
 * appointment at the business's time whatever zone the visitor is in.
 */

/** Length of an appointment whose end the server did not send. */
export const DEFAULT_APPOINTMENT_MINUTES = 30;

export interface IcsEvent {
  /** ISO instant of the start. */
  start: string;
  /** ISO instant of the end; missing or not after the start: start + 30 min. */
  end?: string | null;
  summary: string;
  location?: string | null;
  /** Fixed "now" for tests; the DTSTAMP. */
  now?: Date;
}

/** TEXT value escaping (RFC 5545 3.3.11): backslash, semicolon, comma, newline. */
export function icsEscape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** "2026-12-15T14:30:00Z" -> "20261215T143000Z". */
export function icsUtc(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");
}

/** Content lines longer than 75 octets fold onto continuation lines starting with a space (RFC 5545 3.1). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    // The first line holds 75 octets; a continuation holds 74 after its leading space.
    if (size + bytes > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** A stable id for the same appointment, so a second download updates the entry instead of adding one. */
function uid(start: string, summary: string): string {
  let hash = 5381;
  for (const char of summary) hash = ((hash * 33) ^ char.codePointAt(0)!) >>> 0;
  return `${start}-${hash.toString(36)}@alpharecall`;
}

/** The window of the event: the end when it is after the start, otherwise the default length. */
export function eventWindow(start: string, end?: string | null): { start: Date; end: Date } | null {
  const begin = new Date(start);
  if (Number.isNaN(begin.getTime())) return null;
  const finish = end ? new Date(end) : null;
  const valid = finish && !Number.isNaN(finish.getTime()) && finish.getTime() > begin.getTime();
  return { start: begin, end: valid ? finish! : new Date(begin.getTime() + DEFAULT_APPOINTMENT_MINUTES * 60_000) };
}

/** The whole calendar file (CRLF line ends), or null when the start is not a date. */
export function buildIcs(event: IcsEvent): string | null {
  const span = eventWindow(event.start, event.end);
  if (!span) return null;
  const start = icsUtc(span.start);
  const summary = event.summary.trim();
  const location = String(event.location || "").trim();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AlphaRecall//Appuntamento//IT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid(start, summary)}`,
    `DTSTAMP:${icsUtc(event.now || new Date())}`,
    `DTSTART:${start}`,
    `DTEND:${icsUtc(span.end)}`,
    `SUMMARY:${icsEscape(summary)}`,
    ...(location ? [`LOCATION:${icsEscape(location)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Hands the file to the browser as a download (on phones, the calendar app's import sheet). */
export function downloadIcs(text: string, filename = "appuntamento.ics"): void {
  const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers start the download after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
