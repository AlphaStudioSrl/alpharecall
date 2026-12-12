import { describe, expect, it } from "vitest";
import { firstRows, firstStepsShown, readFirstSteps } from "./first-steps-model";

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
    expect(rows.map((r) => r.key)).toEqual(["read", "configured", "prova", "site", "notifications", "reply"]);
    expect(rows.filter((r) => r.done).map((r) => r.key)).toEqual(["read", "configured"]);
    expect(rows.find((r) => r.key === "reply")?.waiting).toBe(true);
  });
  it("leaves the site unread when no sync ran", () => {
    expect(firstRows({ state: none, siteRead: false, hasSite: true })[0]).toMatchObject({ key: "read", done: false });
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
    expect(firstStepsShown({ ...base, rows: rows({ prova: 1, site: 1, notifications: 1 }) })).toBe(false);
  });
  it("stays away when hidden, before the setup ends, and for staff", () => {
    expect(firstStepsShown({ ...base, hidden: true, rows: rows({}) })).toBe(false);
    expect(firstStepsShown({ ...base, onboardingCompleted: false, rows: rows({}) })).toBe(false);
    expect(firstStepsShown({ ...base, isAdmin: false, rows: rows({}) })).toBe(false);
  });
});
