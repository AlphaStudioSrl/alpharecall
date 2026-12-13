import { describe, expect, it } from "vitest";
import { FIRST_GROUPS, FIRST_STEP_KEYS, firstGroups, firstRows, firstStepsShown, openGroup, readFirstSteps } from "./first-steps-model";
import { NAV_SECTIONS } from "@/admin/lib/nav";

const none = { done: {}, hidden: false };

describe("readFirstSteps", () => {
  it("keeps known steps with a positive time and drops the rest", () => {
    expect(readFirstSteps({ done: { prova: 10, bogus: 4, site: 0, reply: "7" }, hidden: 1 })).toEqual({
      done: { prova: 10, reply: 7 },
      hidden: true,
    });
  });
  it("reads a missing or broken value as a new site", () => {
    expect(readFirstSteps(undefined)).toEqual(none);
    expect(readFirstSteps("x")).toEqual(none);
    expect(readFirstSteps({ done: [] })).toEqual(none);
  });
});

describe("firstRows", () => {
  it("starts a new site with the two automatic rows done", () => {
    const rows = firstRows({ state: none, siteRead: true, hasSite: true });
    expect(rows.map((r) => r.key)).toEqual([
      "read", "configured", "business", "prova", "widget", "site", "notifications", "reply", "requests", "stats",
    ]);
    expect(rows.filter((r) => r.done).map((r) => r.key)).toEqual(["read", "configured"]);
    expect(rows.find((r) => r.key === "reply")?.waiting).toBe(true);
  });
  it("leaves the site unread when no sync ran", () => {
    expect(firstRows({ state: none, siteRead: false, hasSite: true })[0]).toMatchObject({ key: "read", done: false });
  });
  it("does not call the assistant configured before the site was read", () => {
    // Its name, tone and tools come from the pages: the row waits for the one above it.
    expect(firstRows({ state: none, siteRead: false, hasSite: true })[1]).toMatchObject({ key: "configured", done: false, waiting: true });
    expect(firstRows({ state: none, siteRead: true, hasSite: true })[1]).toMatchObject({ key: "configured", done: true, waiting: false });
  });
  it("has no 'open the site' row without a site address", () => {
    expect(firstRows({ state: none, siteRead: true, hasSite: false }).map((r) => r.key)).not.toContain("site");
  });
  it("ticks what the state says is done, and a done reply no longer waits", () => {
    const rows = firstRows({ state: { done: { prova: 5, reply: 9 }, hidden: false }, siteRead: true, hasSite: true });
    expect(rows.find((r) => r.key === "prova")?.done).toBe(true);
    expect(rows.find((r) => r.key === "reply")).toMatchObject({ done: true, waiting: false });
  });
});

describe("firstStepsShown", () => {
  const base = { isAdmin: true, onboardingCompleted: true, hidden: false };
  const rows = (done: Record<string, number>) => firstRows({ state: { done, hidden: false }, siteRead: true, hasSite: true });
  it("shows while a step the owner can do is open", () => {
    expect(firstStepsShown({ ...base, rows: rows({}) })).toBe(true);
    expect(firstStepsShown({ ...base, rows: rows({ prova: 1, site: 1 }) })).toBe(true);
  });
  it("goes once only the waiting row is left: nothing more to do there", () => {
    expect(firstStepsShown({ ...base, rows: rows({ business: 1, prova: 1, widget: 1, site: 1, notifications: 1, requests: 1, stats: 1 }) })).toBe(false);
    expect(firstStepsShown({ ...base, rows: rows({ business: 1, prova: 1, widget: 1, site: 1, notifications: 1, requests: 1 }) })).toBe(true);
  });
  it("stays away when hidden, before the setup ends, and for staff", () => {
    expect(firstStepsShown({ ...base, hidden: true, rows: rows({}) })).toBe(false);
    expect(firstStepsShown({ ...base, onboardingCompleted: false, rows: rows({}) })).toBe(false);
    expect(firstStepsShown({ ...base, isAdmin: false, rows: rows({}) })).toBe(false);
  });
});

describe("groups", () => {
  const groups = (done: Record<string, number> = {}, siteRead = true, hasSite = true) =>
    firstGroups(firstRows({ state: { done, hidden: false }, siteRead, hasSite }));

  it("puts the rows in three groups, in order", () => {
    expect(groups().map((g) => [g.key, g.rows.map((r) => r.key)])).toEqual([
      ["prepare", ["read", "configured", "business", "prova"]],
      ["publish", ["widget", "site"]],
      ["follow", ["notifications", "reply", "requests", "stats"]],
    ]);
  });
  it("counts each group and says when it is complete", () => {
    const [prepare, publish, follow] = groups({ business: 1, prova: 1, notifications: 1 });
    expect(prepare).toMatchObject({ done: 4, total: 4, complete: true });
    expect(publish).toMatchObject({ done: 0, total: 2, complete: false });
    expect(follow).toMatchObject({ done: 1, total: 4, complete: false });
  });
  it("keeps the second group without a site address", () => {
    expect(groups({}, true, false)[1].rows.map((r) => r.key)).toEqual(["widget"]);
  });
  it("opens the first group with a step the owner can do", () => {
    expect(openGroup(groups())).toBe("prepare");
    expect(openGroup(groups({}, false))).toBe("prepare");
    expect(openGroup(groups({ business: 1, prova: 1 }))).toBe("publish");
    expect(openGroup(groups({ business: 1, prova: 1, widget: 1, site: 1 }))).toBe("follow");
    // A later group done first does not move the open one.
    expect(openGroup(groups({ widget: 1, site: 1 }))).toBe("prepare");
  });
  it("opens nothing when only the waiting row is left", () => {
    expect(openGroup(groups({ business: 1, prova: 1, widget: 1, site: 1, notifications: 1, requests: 1, stats: 1 }))).toBeNull();
  });
  it("every step the owner ticks is in exactly one group", () => {
    const grouped = FIRST_GROUPS.flatMap((g) => g.steps);
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const key of FIRST_STEP_KEYS) expect(grouped).toContain(key);
  });
  it("has at least one step in every section of the dashboard", () => {
    const sections = new Set(groups().flatMap((g) => g.rows.map((r) => r.section)));
    for (const section of NAV_SECTIONS) {
      // Oggi hosts the list itself. Integrazioni e canali is optional and mostly "In arrivo": a step nobody
      // can finish would keep the list open for good.
      if (section.id !== "oggi" && section.id !== "integrazioni") expect(sections).toContain(section.id);
    }
  });
});
