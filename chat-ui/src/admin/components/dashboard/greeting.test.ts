import { describe, expect, it } from "vitest";
import { greetingKey, siteHour } from "./greeting";

describe("greetingKey", () => {
  it("says good morning from 5:00 to 12:59", () => {
    expect(greetingKey(5)).toBe("today.morning");
    expect(greetingKey(12)).toBe("today.morning");
  });
  it("says good afternoon from 13:00 to 17:59", () => {
    expect(greetingKey(13)).toBe("today.afternoon");
    expect(greetingKey(17)).toBe("today.afternoon");
  });
  it("says good evening from 18:00 to 23:59", () => {
    expect(greetingKey(18)).toBe("today.evening");
    expect(greetingKey(23)).toBe("today.evening");
  });
  it("never says good evening in the small hours", () => {
    for (const hour of [0, 1, 2, 3, 4]) expect(greetingKey(hour)).toBe("today.night");
  });
});

describe("siteHour", () => {
  it("reads the hour on the site's clock, not the browser's", () => {
    const at = new Date("2026-12-17T03:44:00Z");
    expect(siteHour(at, "Europe/Rome")).toBe(4);
    expect(siteHour(at, "UTC")).toBe(3);
    expect(greetingKey(siteHour(at, "Europe/Rome"))).not.toBe("today.evening");
  });
});
