import { beforeEach, describe, expect, it } from "vitest";
import { nextHint, readSeenHints, rememberHint } from "./prova-hints";

describe("nextHint", () => {
  const all = { fix: true, save: true };
  it("goes sources, fix, save, one at a time, then nothing", () => {
    expect(nextHint([], all)).toBe("sources");
    expect(nextHint(["sources"], all)).toBe("fix");
    expect(nextHint(["sources", "fix"], all)).toBe("save");
    expect(nextHint(["sources", "fix", "save"], all)).toBeNull();
  });
  it("skips what this plan or answer cannot do, without marking it seen", () => {
    expect(nextHint(["sources"], { fix: false, save: true })).toBe("save");
    expect(nextHint(["sources"], { fix: false, save: false })).toBeNull();
    expect(nextHint(["sources"], { fix: true, save: false })).toBe("fix");
  });
});

describe("seen hints", () => {
  beforeEach(() => localStorage.clear());
  it("are remembered in this browser, once each", () => {
    expect(readSeenHints()).toEqual([]);
    expect(rememberHint("sources")).toEqual(["sources"]);
    expect(rememberHint("sources")).toEqual(["sources"]);
    expect(rememberHint("save")).toEqual(["sources", "save"]);
    expect(readSeenHints()).toEqual(["sources", "save"]);
  });
  it("read junk as nothing seen", () => {
    localStorage.setItem("ar-prova-hints:::", "{nope");
    expect(readSeenHints()).toEqual([]);
  });
});
