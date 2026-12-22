import { describe, expect, it } from "vitest";
import {
  cleanHolidays, formatSpan, joinMinutes, languageOptions, reportIsEmpty, rowUrgency, settingsProblem, share, spanUnreadable,
  splitKeywords, splitMinutes, targetChip, teamRows, unreadAlerts, EMPTY_SETTINGS, type CaseTarget, type TeamAlert,
} from "./team-model";

const WORDS: Record<string, string> = {
  "teamScale.time.lessMinute": "meno di 1 min",
  "teamScale.time.minutes": "{n} min",
  "teamScale.time.hours": "{n} h",
  "teamScale.time.hoursMinutes": "{h} h {m} min",
  "teamScale.target.first_reply": "Prima risposta",
  "teamScale.target.first_replyShort": "Risposta",
  "teamScale.target.resolution": "Risoluzione",
  "teamScale.target.resolutionShort": "Risoluzione",
  "teamScale.target.state.running": "restano {time}",
  "teamScale.target.state.warning": "restano solo {time}",
  "teamScale.target.state.overdue": "in ritardo di {time}",
  "teamScale.target.state.paused": "in pausa",
  "teamScale.target.state.met": "arrivata dopo {time}",
  "teamScale.target.state.missed": "arrivata dopo {time}, oltre l'obiettivo",
};
const t = (key: string) => WORDS[key] ?? key;
const target = (extra: Partial<CaseTarget> = {}): CaseTarget => ({
  target_seconds: 3600, elapsed_seconds: 600, remaining_seconds: 3000, due_at: "2026-12-14T10:00:00Z", done_at: null,
  state: "running", warning: false, ...extra,
});

describe("formatSpan", () => {
  it("writes working time in minutes and hours, never days", () => {
    expect(formatSpan(20, t)).toBe("meno di 1 min");
    expect(formatSpan(25 * 60, t)).toBe("25 min");
    expect(formatSpan(65 * 60, t)).toBe("1 h 05 min");
    expect(formatSpan(2 * 3600, t)).toBe("2 h");
    expect(formatSpan(52 * 3600 + 40 * 60, t)).toBe("53 h");
    expect(formatSpan(-10 * 60, t)).toBe("10 min");
  });
});

describe("targetChip", () => {
  it("says the time left, then warns, then the delay", () => {
    expect(targetChip("first_reply", target(), t)).toMatchObject({ tone: "mute", text: "Prima risposta: restano 50 min", short: "Risposta: restano 50 min" });
    expect(targetChip("first_reply", target({ warning: true, remaining_seconds: 480 }), t)).toMatchObject({ tone: "warn", text: "Prima risposta: restano solo 8 min" });
    expect(targetChip("resolution", target({ state: "overdue", remaining_seconds: -4500, warning: true }), t)).toMatchObject({ tone: "red", text: "Risoluzione: in ritardo di 1 h 15 min" });
  });

  it("says a pause, and how a finished target ended", () => {
    expect(targetChip("resolution", target({ state: "paused" }), t)).toMatchObject({ tone: "mute", text: "Risoluzione: in pausa" });
    expect(targetChip("first_reply", target({ state: "met", elapsed_seconds: 720, done_at: "x" }), t)).toMatchObject({ tone: "accent", text: "Prima risposta: arrivata dopo 12 min" });
    expect(targetChip("first_reply", target({ state: "missed", elapsed_seconds: 2 * 3600, done_at: "x" }), t)).toMatchObject({ tone: "red", text: "Prima risposta: arrivata dopo 2 h, oltre l'obiettivo" });
    expect(targetChip("first_reply", null, t)).toBeNull();
  });
});

describe("rowUrgency", () => {
  it("flags the late target, else the one close to its time, and nothing with time to spare", () => {
    const late = target({ state: "overdue", remaining_seconds: -60, warning: true });
    expect(rowUrgency({ first_reply: target(), resolution: late })).toMatchObject({ name: "resolution", late: true });
    expect(rowUrgency({ first_reply: target({ warning: true, remaining_seconds: 300 }), resolution: target({ remaining_seconds: 100 }) })).toMatchObject({ name: "first_reply", late: false });
    expect(rowUrgency({ first_reply: target(), resolution: target() })).toBeNull();
    expect(rowUrgency({ first_reply: target({ state: "met", done_at: "x" }), resolution: target({ state: "paused", warning: true }) })).toBeNull();
    expect(rowUrgency({ first_reply: target({ state: "missed", done_at: "x", warning: false }), resolution: null })).toBeNull();
    expect(rowUrgency(null)).toBeNull();
  });
});

describe("the settings form", () => {
  it("turns a target into a number and a unit and back", () => {
    expect(splitMinutes(120)).toEqual({ value: "2", unit: "hours" });
    expect(splitMinutes(90)).toEqual({ value: "90", unit: "minutes" });
    expect(splitMinutes(null)).toEqual({ value: "", unit: "hours" });
    expect(joinMinutes("2", "hours")).toBe(120);
    expect(joinMinutes("1,5", "hours")).toBe(90);
    expect(joinMinutes("45", "minutes")).toBe(45);
    expect(joinMinutes("", "hours")).toBeNull();
    expect(joinMinutes("-3", "minutes")).toBeNull();
    expect(joinMinutes("abc", "minutes")).toBeNull();
  });

  it("tells an emptied target from text that is no number", () => {
    for (const text of ["", " ", "2", "1,5", "0.5"]) expect(spanUnreadable(text)).toBe(false);
    for (const text of ["1h", "30 mi", "abc", "-3", "0"]) expect(spanUnreadable(text)).toBe(true);
  });

  it("splits keywords and cleans holidays", () => {
    expect(splitKeywords("reso,  Pacco ; reso\nspedizione ,")).toEqual(["reso", "Pacco", "spedizione"]);
    expect(cleanHolidays(["2026-12-25", "25/12/2026", "2026-12-25", "2026-01-01", "2026-13-45"])).toEqual(["2026-01-01", "2026-12-25"]);
  });

  it("refuses a topic with no name or the same name twice", () => {
    expect(settingsProblem(EMPTY_SETTINGS)).toBeNull();
    expect(settingsProblem({ ...EMPTY_SETTINGS, topics: [{ name: " ", keywords: [] }] })).toBe("teamScale.errors.topicName");
    expect(settingsProblem({ ...EMPTY_SETTINGS, topics: [{ name: "Ordini", keywords: [] }, { name: "ordini ", keywords: [] }] })).toBe("teamScale.errors.topicTwice");
  });

  it("offers the site's language first and keeps one a member already ticked", () => {
    expect(languageOptions("de").slice(0, 3)).toEqual(["de", "it", "en"]);
    expect(languageOptions("it", ["sq"]).pop()).toBe("sq");
    expect(languageOptions(undefined)[0]).toBe("it");
  });
});

describe("teamRows", () => {
  it("lists the people WordPress knows, with defaults for who ticked nothing yet", () => {
    const rows = teamRows({
      available: true,
      people: [{ id: 3, name: "Anna Verdi", is_admin: true }, { id: 7, name: "Laura B.", is_admin: false }],
      members: [{ wp_user_id: 7, name: "laura", is_admin: false, languages: ["it"], topics: [], auto_assign: true, online: true, open_cases: 2 },
        { wp_user_id: 99, name: "Gone", is_admin: false, languages: [], topics: [], auto_assign: true, online: false, open_cases: 0 }],
    });
    expect(rows.map((row) => [row.wp_user_id, row.name, row.known, row.auto_assign, row.online])).toEqual([
      [3, "Anna Verdi", false, false, false], [7, "Laura B.", true, true, true],
    ]);
    expect(teamRows(null)).toEqual([]);
  });
});

describe("bell and report", () => {
  it("counts the alerts this browser has not read", () => {
    const alert = (key: string): TeamAlert => ({ key, case_id: 1, conversation_id: 2, reference: "K7M-2QX9", target: "first_reply", stage: "missed", unassigned: false, due_at: null, remaining_seconds: -60 });
    expect(unreadAlerts([alert("a"), alert("b")], new Set(["a"])).map((item) => item.key)).toEqual(["b"]);
  });

  it("gives a share only when there is something to divide by", () => {
    expect(share(3, 41)).toBeCloseTo(0.073, 3);
    expect(share(0, 0)).toBeNull();
    expect(reportIsEmpty(null)).toBe(true);
  });
});
