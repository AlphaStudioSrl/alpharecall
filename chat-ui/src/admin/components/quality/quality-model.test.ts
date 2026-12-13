import { describe, expect, it } from "vitest";
import { createT } from "@/admin/lib/i18n";
import {
  addProblem, alertText, changedText, failureText, orderQuestions, keptQuestion, expectedFromSources, indexHasProblems, monthsSince, originText, pageName,
  qualityAlert, questionKey, roomLeft, shortUrl, staleText, staleUse, summaryLine, lastRunLine, EMPTY_SUMMARY,
  type IndexHealth, type StaleSource, type TestQuestion, type TestSummary,
} from "./quality-model";

const t = createT("it");

const question = (id: number, state: TestQuestion["state"], extra: Partial<TestQuestion> = {}): TestQuestion => ({
  id, question: `Domanda ${id}?`, origin: "manual", expected: { url: "https://sito.it/corsi/", title: "Corsi" }, state,
  reason: null, found: [], last_run_at: null, last_passed_at: null, failed_since: null, trigger: null, ...extra,
});
const summary = (extra: Partial<TestSummary>): TestSummary => ({ ...EMPTY_SUMMARY, ...extra });
const index = (extra: Partial<IndexHealth> = {}): IndexHealth => ({
  indexed: 10, empty: 0, empty_pages: [], failed: 0, failed_pages: [], skipped: 0, page_quota: null, removed: 0,
  last_sync_at: "2026-12-10T08:00:00Z", syncing: false, last_sync_failed: false, never_synced: false, ...extra,
});

describe("pages", () => {
  it("names a page by its title, else by its address", () => {
    expect(pageName({ url: "https://www.sito.it/corsi/", title: " Corsi " })).toBe("Corsi");
    expect(pageName({ url: "https://www.sito.it/corsi/?x=1#a", title: "" })).toBe("sito.it/corsi");
    expect(shortUrl("http://sito.it/")).toBe("sito.it");
  });
});

describe("test questions", () => {
  it("lists what broke first, then what never passed, then the rest, each in its saved order", () => {
    const ordered = orderQuestions([question(1, "pass"), question(2, "regression"), question(3, "never_passed"), question(4, "not_run"), question(5, "regression")]);
    expect(ordered.map((q) => q.id)).toEqual([2, 5, 3, 1, 4]);
  });

  it("knows a question of the chat that is already kept, case and punctuation aside", () => {
    const kept = [question(1, "pass", { question: "Quanto costa la spedizione?" })];
    expect(keptQuestion("quanto costa la spedizione", kept)?.id).toBe(1);
    expect(keptQuestion("Quanto costa il reso?", kept)).toBeUndefined();
    expect(keptQuestion("  ", kept)).toBeUndefined();
  });

  it("expects the page an answer drew on most, never a file or a hand-written text", () => {
    expect(expectedFromSources([
      { url: "https://sito.it/chi-siamo/", title: "Chi siamo", score: 0.41 },
      { url: "upload://listino.pdf", title: "Listino", score: 0.93 },
      { url: "https://sito.it/spedizioni/", title: "Spedizioni", score: 0.82 },
    ])).toEqual({ url: "https://sito.it/spedizioni/", title: "Spedizioni" });
    expect(expectedFromSources([{ url: "https://sito.it/a/", title: null }])).toEqual({ url: "https://sito.it/a/", title: "" });
    expect(expectedFromSources([{ url: "", title: "Testo" }, { url: null }])).toBeNull();
    expect(expectedFromSources([])).toBeNull();
  });

  it("sums up the list in one line", () => {
    expect(summaryLine(t, summary({ total: 0 }))).toBe("");
    expect(summaryLine(t, summary({ total: 1, passing: 1 }))).toBe("La domanda trova la sua pagina");
    expect(summaryLine(t, summary({ total: 14, passing: 14 }))).toBe("Tutte le 14 domande trovano la loro pagina");
    expect(summaryLine(t, summary({ total: 14, passing: 12, failing: 2, regressions: 1, never_passed: 1 }))).toBe("12 domande su 14 trovano la loro pagina");
    expect(lastRunLine(t, summary({}))).toBe("");
    expect(lastRunLine(t, summary({ last_run_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }))).toContain("ultimo controllo");
  });

  it("says why a question fails", () => {
    expect(failureText(t, question(1, "regression", { reason: "page_gone" }))).toBe("La pagina non è più tra quelle lette dall'assistente.");
    expect(failureText(t, question(1, "regression", { reason: "not_found", found: [{ url: "u", title: "A" }] }))).toBe("Al suo posto l'assistente trova:");
    expect(failureText(t, question(1, "never_passed", { reason: "not_found" }))).toBe("L'assistente non trova nessuna pagina per questa domanda.");
  });

  it("says where a question comes from", () => {
    expect(originText(t, { origin: "visitor", asked: 3 })).toBe("Chiesta 3 volte dai visitatori");
    expect(originText(t, { origin: "visitor", asked: 1 })).toBe("Chiesta da un visitatore");
    expect(originText(t, { origin: "site" })).toBe("Dalle tue pagine");
    expect(originText(t, { origin: "manual" })).toBe("Scritta da te");
  });

  it("refuses an empty, pageless, repeated or one-too-many question", () => {
    const tests = { limit: 2, questions: [question(1, "pass", { question: "Quanto costa il corso?" })] };
    const page = { url: "https://sito.it/corsi/", title: "Corsi" };
    expect(addProblem("  ", page, tests)).toBe("quality.add.needQuestion");
    expect(addProblem("Quali sono gli orari?", null, tests)).toBe("quality.add.needPage");
    expect(addProblem("quanto costa  il corso", page, tests)).toBe("quality.add.duplicate");
    expect(addProblem("Quali sono gli orari?", page, tests)).toBeNull();
    expect(addProblem("Quali sono gli orari?", page, { ...tests, limit: 1 })).toBe("quality.add.full");
    expect(roomLeft(tests)).toBe(1);
    expect(roomLeft({ limit: 1, questions: tests.questions })).toBe(0);
    expect(questionKey("Qual è l'orario?")).toBe("qual è l'orario");
  });
});

describe("sources to check", () => {
  const now = Date.parse("2026-12-12T10:00:00Z");
  const source = (extra: Partial<StaleSource>): StaleSource => ({
    kind: "old", url: "https://sito.it/prezzi/", title: "Prezzi", answers: 12, last_used_at: null, changed_at: "2025-08-01T10:00:00Z", ...extra,
  });

  it("counts whole months, at least one", () => {
    expect(monthsSince("2025-08-01T10:00:00Z", now)).toBe(16);
    expect(monthsSince("2026-12-11T10:00:00Z", now)).toBe(1);
    expect(monthsSince(null, now)).toBe(0);
    expect(monthsSince("boh", now)).toBe(0);
  });

  it("says what is wrong with a source and how much it is used", () => {
    expect(staleText(t, source({}), now)).toBe("Non cambia da 16 mesi");
    expect(staleText(t, source({ kind: "gone", changed_at: null }), now)).toBe("Non è più tra le pagine lette");
    expect(staleUse(t, source({}))).toBe("usata in 12 risposte");
    expect(staleUse(t, source({ answers: 1 }))).toBe("usata in 1 risposta");
  });
});

describe("index health", () => {
  it("knows when there is something to look at", () => {
    expect(indexHasProblems(index())).toBe(false);
    expect(indexHasProblems(index({ failed: 1 }))).toBe(true);
    expect(indexHasProblems(index({ empty: 2 }))).toBe(true);
    expect(indexHasProblems(index({ skipped: 3 }))).toBe(true);
    expect(indexHasProblems(index({ last_sync_failed: true }))).toBe(true);
    expect(indexHasProblems(index({ changed_since_sync: 1 }))).toBe(true);
  });

  it("counts the pages changed since the last sync", () => {
    expect(changedText(t, index())).toBe("");
    expect(changedText(t, index({ changed_since_sync: 1 }))).toBe("1 pagina modificata dopo l'ultimo aggiornamento");
    expect(changedText(t, index({ changed_since_sync: 3 }))).toBe("3 pagine modificate dopo l'ultimo aggiornamento");
    expect(changedText(t, index({ changed_since_sync: 50, changed_more: true }))).toBe("50+ pagine modificate dopo l'ultimo aggiornamento");
  });
});

describe("the bell", () => {
  it("has one item for the regressions, none without them or without the plan", () => {
    expect(qualityAlert(null)).toBeNull();
    expect(qualityAlert(summary({ total: 5, passing: 5 }))).toBeNull();
    expect(qualityAlert(summary({ total: 5, never_passed: 2, failing: 2 }))).toBeNull();
    expect(qualityAlert({ ...summary({ regressions: 2, regressed_at: "2026-12-12T08:00:00Z" }), allowed: false })).toBeNull();
    const alert = qualityAlert(summary({ regressions: 3, failing: 3, regressed_at: "2026-12-12T08:00:00Z" }))!;
    expect(alert).toEqual({ id: "quality-2026-12-12T08:00:00Z", count: 3, at: "2026-12-12T08:00:00Z" });
    expect(alertText(t, alert)).toBe("3 domande di prova non trovano più la loro pagina");
    expect(alertText(t, { ...alert, count: 1 })).toBe("1 domanda di prova non trova più la sua pagina");
  });

  it("comes back as unread when a newer sync breaks something", () => {
    const first = qualityAlert(summary({ regressions: 1, regressed_at: "2026-12-12T08:00:00Z" }))!;
    const second = qualityAlert(summary({ regressions: 2, regressed_at: "2026-12-13T09:00:00Z" }))!;
    expect(second.id).not.toBe(first.id);
  });
});
