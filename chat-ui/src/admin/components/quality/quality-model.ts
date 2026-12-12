/**
 * Prova > Controlli (the page "Qualità delle risposte" until 0.7.2): the shapes the
 * plugin answers on `/quality*` (class-ar-rest-quality.php, API app/quality_routes.py)
 * and the pure rules the panel, the chat's "Salva come domanda di prova" and the bell
 * draw from. No React here.
 */
import { interpolate, type TFunction } from "@/admin/lib/i18n";
import { formatNumber, formatRelativeTime } from "@/admin/lib/format";

export type TestState = "pass" | "regression" | "never_passed" | "not_run";
export type TestOrigin = "visitor" | "site" | "manual";

export interface PageRef { url: string; title: string }

export interface TestQuestion {
  id: number;
  question: string;
  origin: TestOrigin;
  expected: PageRef;
  state: TestState;
  /** Why it failed: the page did not come back, or it is no longer among the pages read. */
  reason: "not_found" | "page_gone" | null;
  /** The pages that came back instead, best first. */
  found: PageRef[];
  last_run_at: string | null;
  last_passed_at: string | null;
  failed_since: string | null;
  trigger: "sync" | "manual" | "save" | null;
}

export interface TestSummary {
  total: number;
  passing: number;
  regressions: number;
  never_passed: number;
  not_run: number;
  failing: number;
  last_run_at: string | null;
  regressed_at: string | null;
}

export interface TestsBlock {
  /** The plan has test questions (every paid plan). */
  allowed: boolean;
  limit: number;
  summary: TestSummary;
  questions: TestQuestion[];
}

export interface Suggestion {
  question: string;
  origin: TestOrigin;
  /** How many times visitors asked it (0 for a question from the pages). */
  asked: number;
  expected: PageRef;
}

export type FailReason = "unreachable" | "empty" | "unreadable" | "busy" | "not_saved" | "not_removed";

export interface IndexHealth {
  indexed: number;
  empty: number;
  empty_pages: PageRef[];
  failed: number;
  failed_pages: { url: string; reason: FailReason }[];
  /** Pages the plan's limit left out. */
  skipped: number;
  page_quota: number | null;
  removed: number;
  last_sync_at: string | null;
  syncing: boolean;
  last_sync_failed: boolean;
  never_synced: boolean;
  /** Added by the plugin: published pages changed in WordPress since the last sync. */
  changed_since_sync?: number;
  changed_more?: boolean;
  changed_pages?: PageRef[];
  sync_scheduled?: boolean;
}

export interface StaleSource {
  kind: "gone" | "old";
  url: string;
  title: string;
  /** Answers of the last `used_days` days drawn from it. */
  answers: number;
  last_used_at: string | null;
  changed_at: string | null;
}

export interface QualityOverview {
  index: IndexHealth;
  stale: { used_days: number; old_days: number; sources: StaleSource[] };
  tests: TestsBlock;
}

export const EMPTY_SUMMARY: TestSummary = {
  total: 0, passing: 0, regressions: 0, never_passed: 0, not_run: 0, failing: 0, last_run_at: null, regressed_at: null,
};

/** A page's name on screen: its title, else its address without the scheme. */
export function pageName(page: PageRef): string {
  return page.title.trim() || shortUrl(page.url);
}

/** "sito.it/corsi" from "https://www.sito.it/corsi/". */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
}

/** The questions as the panel lists them: what broke first, then what never worked, then the rest, each in its saved order. */
export function orderQuestions(questions: TestQuestion[]): TestQuestion[] {
  const rank = (q: TestQuestion) => (q.state === "regression" ? 0 : q.state === "never_passed" ? 1 : 2);
  return questions.map((q, i) => ({ q, i })).sort((a, b) => rank(a.q) - rank(b.q) || a.i - b.i).map(({ q }) => q);
}

/** "12 su 14 trovano la loro pagina" */
export function summaryLine(t: TFunction, summary: TestSummary): string {
  if (summary.total === 0) return "";
  if (summary.failing === 0 && summary.not_run === 0) {
    return summary.total === 1 ? t("quality.tests.allPassOne") : interpolate(t("quality.tests.allPass"), { n: formatNumber(summary.total) });
  }
  return interpolate(t("quality.tests.somePass"), { n: formatNumber(summary.passing), total: formatNumber(summary.total) });
}

/** "ultimo controllo 2 ore fa" */
export function lastRunLine(t: TFunction, summary: TestSummary): string {
  return summary.last_run_at ? interpolate(t("quality.tests.lastRun"), { when: formatRelativeTime(summary.last_run_at) }) : "";
}

/** Why a question fails, in one sentence. */
export function failureText(t: TFunction, question: TestQuestion): string {
  if (question.reason === "page_gone") return t("quality.tests.reasonGone");
  return question.found.length ? t("quality.tests.reasonOther") : t("quality.tests.reasonNothing");
}

/** "Chiesta 3 volte dai visitatori" / "Dalle tue pagine" */
export function originText(t: TFunction, item: { origin: TestOrigin; asked?: number }): string {
  if (item.origin === "visitor") {
    const asked = item.asked ?? 0;
    if (asked > 1) return interpolate(t("quality.tests.originVisitorMany"), { n: formatNumber(asked) });
    return t("quality.tests.originVisitor");
  }
  return t(item.origin === "site" ? "quality.tests.originSite" : "quality.tests.originManual");
}

/** Whole months between a date and now, at least 1: "ferma da 16 mesi". */
export function monthsSince(iso: string | null, now = Date.now()): number {
  const then = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(then)) return 0;
  return Math.max(1, Math.floor((now - then) / (30.44 * 24 * 3600 * 1000)));
}

/** "Non è più tra le pagine lette" / "Non cambia da 16 mesi" */
export function staleText(t: TFunction, source: StaleSource, now = Date.now()): string {
  if (source.kind === "gone") return t("quality.stale.gone");
  return interpolate(t("quality.stale.old"), { n: formatNumber(monthsSince(source.changed_at, now)) });
}

/** "usata in 12 risposte" */
export function staleUse(t: TFunction, source: StaleSource): string {
  return source.answers === 1 ? t("quality.stale.usedOnce") : interpolate(t("quality.stale.used"), { n: formatNumber(source.answers) });
}

/** The index has something the owner should look at. */
export function indexHasProblems(index: IndexHealth): boolean {
  return index.failed > 0 || index.empty > 0 || index.skipped > 0 || index.last_sync_failed || (index.changed_since_sync ?? 0) > 0;
}

/** "3 pagine modificate" (with "+" when the count stopped at the scan limit). */
export function changedText(t: TFunction, index: IndexHealth): string {
  const n = index.changed_since_sync ?? 0;
  if (n <= 0) return "";
  if (n === 1 && !index.changed_more) return t("quality.index.changedOne");
  return interpolate(t("quality.index.changed"), { n: `${formatNumber(n)}${index.changed_more ? "+" : ""}` });
}

/* ------------------------------------------------------------------ */
/*  The bell                                                           */
/* ------------------------------------------------------------------ */

export interface QualityAlert {
  /** Changes when a newer sync breaks something: a read alert comes back then. */
  id: string;
  count: number;
  at: string;
}

/** The bell's item: questions that passed before and fail now. None on a plan without them. */
export function qualityAlert(summary: (TestSummary & { allowed?: boolean }) | null | undefined): QualityAlert | null {
  if (!summary || summary.allowed === false || !(summary.regressions > 0) || !summary.regressed_at) return null;
  return { id: `quality-${summary.regressed_at}`, count: summary.regressions, at: summary.regressed_at };
}

/** "3 domande di prova non trovano più la loro pagina" */
export function alertText(t: TFunction, alert: QualityAlert): string {
  return alert.count === 1 ? t("quality.bell.one") : interpolate(t("quality.bell.many"), { n: formatNumber(alert.count) });
}

/* ------------------------------------------------------------------ */
/*  Adding a question                                                  */
/* ------------------------------------------------------------------ */

export const MAX_QUESTION_CHARS = 300;

/** Why the add form cannot be sent, as an i18n key, or null when it can. */
export function addProblem(question: string, page: PageRef | null, tests: Pick<TestsBlock, "limit" | "questions">): string | null {
  const text = question.trim().replace(/\s+/g, " ");
  if (text.length < 3) return "quality.add.needQuestion";
  if (!page) return "quality.add.needPage";
  if (tests.questions.length >= tests.limit) return "quality.add.full";
  const key = questionKey(text);
  if (tests.questions.some((q) => questionKey(q.question) === key)) return "quality.add.duplicate";
  return null;
}

/** Case, punctuation and spacing aside (as the API's normalized question, closely enough for a hint). */
export function questionKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim();
}

/** The kept question with these words, if there is one (the chat marks an answer whose question is kept). */
export function keptQuestion(text: string, questions: TestQuestion[]): TestQuestion | undefined {
  const key = questionKey(text);
  return key ? questions.find((q) => questionKey(q.question) === key) : undefined;
}

/**
 * The page a question saved from an answer should expect: the source the answer drew on
 * most that is a page of the site (a file or a hand-written text has no address to expect).
 */
export function expectedFromSources(sources: { url?: string | null; title?: string | null; score?: number | null }[]): PageRef | null {
  const pages = sources.filter((s) => /^https?:\/\//i.test(String(s.url || "")));
  if (!pages.length) return null;
  const top = pages.reduce((best, s) => (Number(s.score ?? 0) > Number(best.score ?? 0) ? s : best));
  return { url: String(top.url), title: String(top.title || "") };
}

/** How many more questions the list takes. */
export function roomLeft(tests: Pick<TestsBlock, "limit" | "questions">): number {
  return Math.max(0, tests.limit - tests.questions.length);
}
