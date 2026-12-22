/**
 * Team scale (0.7.0, Business): what the dashboard reads from /team/* (app/team_service.py)
 * and the pure helpers around it: how a target reads on a case, how a duration is written,
 * what the settings form sends, which bell alerts are unread.
 */
import { interpolate, type TFunction } from "@/admin/lib/i18n";
import type { Tone } from "@/admin/components/shared/kit";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type HoursMode = "always" | "business" | "custom";
export type TargetName = "first_reply" | "resolution";
export type TargetState = "running" | "paused" | "overdue" | "met" | "missed";
export type RoutingReason = "match" | "language" | "round_robin" | "nobody_online" | "outside_hours" | "manual";

export interface TeamTopic { id?: string; name: string; keywords: string[] }
export interface TopicTargets { first_reply_minutes: number | null; resolution_minutes: number | null }
export interface TeamSettings {
  routing_enabled: boolean;
  topics: TeamTopic[];
  hours: { mode: HoursMode; week: Record<Weekday, string>; holidays: string[] };
  targets: TopicTargets & { warning_percent: number; advanced: boolean; by_topic: Record<string, TopicTargets> };
}
export interface TeamMember {
  wp_user_id: number;
  name: string | null;
  is_admin: boolean;
  languages: string[];
  topics: string[];
  auto_assign: boolean;
  online: boolean;
  open_cases: number;
}
/** A person of the team as WordPress knows them (the plugin adds them to the state). */
export interface TeamPerson { id: number; name: string; is_admin: boolean; is_self?: boolean }
export interface TeamState {
  available: boolean;
  settings?: TeamSettings;
  members?: TeamMember[];
  people?: TeamPerson[];
  me?: number | null;
  timezone?: string;
  site_language?: string;
  business_hours_set?: boolean;
  open_now?: boolean;
  next_opening?: string | null;
  heartbeat_seconds?: number;
}

export interface CaseTarget {
  target_seconds: number;
  elapsed_seconds: number;
  remaining_seconds: number;
  due_at: string | null;
  done_at: string | null;
  state: TargetState;
  warning: boolean;
}
export interface CaseTargets { first_reply: CaseTarget | null; resolution: CaseTarget | null }
/** `team` on a case (GET /cases/by-conversation/{id}), Business only. */
export interface CaseTeam {
  topic: string | null;
  topic_name: string | null;
  routing: RoutingReason | null;
  targets: CaseTargets | null;
  topics?: { id: string; name: string }[];
}
export interface TeamAlert {
  key: string;
  case_id: number;
  conversation_id: number;
  reference: string;
  target: TargetName;
  stage: "warning" | "missed";
  unassigned: boolean;
  due_at: string | null;
  remaining_seconds: number;
}

export interface ReportNumbers {
  opened: number;
  first_reply: { median_seconds: number | null; count: number; of: number };
  resolution: { median_seconds: number | null; count: number };
  reopened: { count: number; of: number };
  unclaimed: { count: number; of: number };
  targets: Record<TargetName, { met: number; missed: number; pending: number; of: number }>;
}
export interface TeamReport {
  available: boolean;
  from: string;
  to: string;
  cases: number;
  truncated: boolean;
  hours_mode: HoursMode;
  targets_set: boolean;
  total: ReportNumbers;
  members: (ReportNumbers & { wp_user_id: number; name: string })[];
  unassigned: ReportNumbers | null;
}

export const EMPTY_SETTINGS: TeamSettings = {
  routing_enabled: false,
  topics: [],
  hours: { mode: "always", week: { mon: "", tue: "", wed: "", thu: "", fri: "", sat: "", sun: "" }, holidays: [] },
  targets: { first_reply_minutes: null, resolution_minutes: null, warning_percent: 80, advanced: false, by_topic: {} },
};

/** Languages a member can tick, the site's first. Names come from the browser (Intl.DisplayNames). */
export const LANGUAGE_CODES = ["it", "en", "de", "fr", "es", "pt", "nl", "pl", "ro", "ru", "uk", "ar", "zh"] as const;

export function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(code);
    if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    // An engine without Intl.DisplayNames: the code is still readable.
  }
  return code.toUpperCase();
}

export function languageOptions(siteLanguage: string | undefined, ticked: string[] = []): string[] {
  const first = siteLanguage && /^[a-z]{2,3}$/.test(siteLanguage) ? [siteLanguage] : [];
  return [...new Set([...first, ...LANGUAGE_CODES, ...ticked])];
}

/**
 * A stretch of working time: "meno di 1 min", "25 min", "1 h 05 min", "12 h". Never days:
 * a day of the team's hours is not 24 hours, and the reader would have to guess which was meant.
 */
export function formatSpan(seconds: number, t: TFunction): string {
  const minutes = Math.floor(Math.abs(seconds) / 60);
  if (minutes < 1) return t("teamScale.time.lessMinute");
  if (minutes < 60) return interpolate(t("teamScale.time.minutes"), { n: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 10 || rest === 0) return interpolate(t("teamScale.time.hours"), { n: rest >= 30 && hours >= 10 ? hours + 1 : hours });
  return interpolate(t("teamScale.time.hoursMinutes"), { h: hours, m: String(rest).padStart(2, "0") });
}

export interface TargetChip { tone: Tone; text: string; short: string; state: TargetState; warning: boolean }

/** How one target reads on a case: its name, then the time left, the delay, or how it ended. */
export function targetChip(name: TargetName, target: CaseTarget | null | undefined, t: TFunction): TargetChip | null {
  if (!target) return null;
  const label = t(`teamScale.target.${name}`);
  const short = t(`teamScale.target.${name}Short`);
  const span = formatSpan(target.state === "met" || target.state === "missed" ? target.elapsed_seconds : target.remaining_seconds, t);
  const key = target.state === "running" && target.warning ? "warning" : target.state;
  const phrase = interpolate(t(`teamScale.target.state.${key}`), { time: span });
  const tone: Tone = target.state === "overdue" || target.state === "missed" ? "red"
    : target.state === "met" ? "accent" : target.state === "running" && target.warning ? "warn" : "mute";
  return { tone, text: `${label}: ${phrase}`, short: `${short}: ${phrase}`, state: target.state, warning: target.warning };
}

/** What an inbox row flags: the open target that is past its time, else the one close to it; null when neither. */
export function rowUrgency(targets: CaseTargets | null | undefined): { name: TargetName; target: CaseTarget; late: boolean } | null {
  if (!targets) return null;
  const open = (["first_reply", "resolution"] as const)
    .map((name) => ({ name, target: targets[name] }))
    .filter((item): item is { name: TargetName; target: CaseTarget } =>
      !!item.target && item.target.done_at === null && (item.target.state === "overdue" || (item.target.state === "running" && item.target.warning)));
  if (!open.length) return null;
  open.sort((a, b) => a.target.remaining_seconds - b.target.remaining_seconds);
  return { ...open[0], late: open[0].target.state === "overdue" };
}

/** A target as the form shows it: a number and its unit. 90 is "90 minuti", 120 is "2 ore". */
export type SpanUnit = "minutes" | "hours";
export function splitMinutes(minutes: number | null | undefined): { value: string; unit: SpanUnit } {
  if (!minutes || minutes <= 0) return { value: "", unit: "hours" };
  return minutes % 60 === 0 ? { value: String(minutes / 60), unit: "hours" } : { value: String(minutes), unit: "minutes" };
}
export function joinMinutes(value: string, unit: SpanUnit): number | null {
  const n = Number(String(value).replace(",", ".").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1, Math.round(unit === "hours" ? n * 60 : n));
}

/** Text joinMinutes cannot read ("1h", "30 min", "0"): refused, or it would pass for an emptied target. */
export function spanUnreadable(value: string): boolean {
  return value.trim() !== "" && joinMinutes(value, "minutes") === null;
}

export function splitKeywords(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n]/)) {
    const word = raw.trim().replace(/\s+/g, " ");
    if (word && !seen.has(word.toLowerCase())) {
      seen.add(word.toLowerCase());
      out.push(word);
    }
  }
  return out.slice(0, 20);
}

/** ISO days ("2026-12-25"), each once, in order; anything else is dropped. */
export function cleanHolidays(days: string[]): string[] {
  return [...new Set(days.filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day))))].sort();
}

/** Why the settings cannot be saved as they are (an i18n key), or null. */
export function settingsProblem(settings: TeamSettings): string | null {
  const names = settings.topics.map((topic) => topic.name.trim().toLowerCase());
  if (names.some((name) => !name)) return "teamScale.errors.topicName";
  if (new Set(names).size !== names.length) return "teamScale.errors.topicTwice";
  return null;
}

/** People of the team with what each told the routing; someone who ticked nothing yet has defaults. */
export function teamRows(state: TeamState | null): (TeamMember & { known: boolean })[] {
  const members = new Map((state?.members ?? []).map((member) => [member.wp_user_id, member]));
  const people = state?.people ?? [];
  if (!people.length) return [...members.values()].map((member) => ({ ...member, known: true }));
  return people.map((person) => {
    const member = members.get(person.id);
    return member
      ? { ...member, name: person.name || member.name, is_admin: person.is_admin, known: true }
      : { wp_user_id: person.id, name: person.name, is_admin: person.is_admin, languages: [], topics: [],
          auto_assign: !person.is_admin, online: false, open_cases: 0, known: false };
  });
}

/** Unread bell alerts: those whose key this browser has not marked. */
export function unreadAlerts(alerts: TeamAlert[], read: ReadonlySet<string>): TeamAlert[] {
  return alerts.filter((alert) => !read.has(alert.key));
}

/** "3 di 41" as a share, for a bar; null when there is nothing to divide by. */
export function share(count: number, of: number): number | null {
  return of > 0 ? Math.min(1, Math.max(0, count / of)) : null;
}

export function reportIsEmpty(report: TeamReport | null): boolean {
  return !report || (report.total.opened === 0 && report.total.resolution.count === 0);
}
