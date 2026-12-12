import { describe, expect, it } from "vitest";
import { awaitingTranslation, mergeTranslations, replyIsTranslated, shownMessage, type CopilotState } from "./copilot-model";

const state = (extra: Partial<CopilotState> = {}): CopilotState => ({
  available: true, staff_language: "it", translate: true, visitor_language: "en",
  translations: { "10": "Buongiorno, la colazione è inclusa?" }, originals: { "12": "Sì, è inclusa." }, pending: [11],
  cap: { used: 1, limit: 100, reached: false }, ...extra,
});
const none = new Set<number>();

describe("shownMessage", () => {
  it("shows a visitor's message translated, the original one tap away", () => {
    const message = { id: 10, role: "user", content: "Good morning, is breakfast included?" };
    expect(shownMessage(message, state(), none)).toEqual({ text: "Buongiorno, la colazione è inclusa?", kind: "translated" });
    expect(shownMessage(message, state(), new Set([10]))).toEqual({ text: "Good morning, is breakfast included?", kind: "original" });
  });

  it("shows the staff's own wording of a reply sent translated, the sent text one tap away", () => {
    const message = { id: 12, role: "admin", content: "Yes, it is included." };
    expect(shownMessage(message, state(), none)).toEqual({ text: "Sì, è inclusa.", kind: "yours" });
    expect(shownMessage(message, state(), new Set([12]))).toEqual({ text: "Yes, it is included.", kind: "sent" });
  });

  it("leaves a message alone when there is nothing else to show", () => {
    expect(shownMessage({ id: 11, role: "user", content: "Thanks" }, state(), none).kind).toBe("plain");
    expect(shownMessage({ id: 10, role: "user", content: "Buongiorno, la colazione è inclusa?" }, state(), none).kind).toBe("plain");
    expect(shownMessage({ id: 12, role: "admin", content: "Sì, è inclusa." }, state(), none).kind).toBe("plain");
    expect(shownMessage({ id: 10, role: "system", content: "x" }, state(), none).kind).toBe("plain");
  });

  it("never translates without the copilot, for a pending reply, or once the thread is in the staff's language", () => {
    const message = { id: 10, role: "user", content: "Good morning" };
    expect(shownMessage(message, null, none).kind).toBe("plain");
    expect(shownMessage(message, state({ available: false }), none).kind).toBe("plain");
    expect(shownMessage(message, state({ translate: false }), none).kind).toBe("plain");
    expect(shownMessage({ id: -1, role: "admin", content: "Yes" }, state({ originals: { "-1": "Sì" } }), none).kind).toBe("plain");
  });

  it("reads a content that is not text as empty", () => {
    expect(shownMessage({ id: 3, role: "user", content: { a: 1 } }, state(), none)).toEqual({ text: "", kind: "plain" });
  });
});

describe("translation state", () => {
  it("asks again only while messages are waiting and the allowance lasts", () => {
    expect(awaitingTranslation(state())).toBe(true);
    expect(awaitingTranslation(state({ pending: [] }))).toBe(false);
    expect(awaitingTranslation(state({ translate: false }))).toBe(false);
    expect(awaitingTranslation(state({ cap: { used: 100, limit: 100, reached: true } }))).toBe(false);
    expect(awaitingTranslation(null)).toBe(false);
  });

  it("sends a reply translated only for a foreign thread on a plan with the copilot", () => {
    expect(replyIsTranslated(state())).toBe(true);
    expect(replyIsTranslated(state({ translate: false }))).toBe(false);
    expect(replyIsTranslated(state({ available: false }))).toBe(false);
    expect(replyIsTranslated(state({ cap: { used: 5, limit: 5, reached: true } }))).toBe(false);
  });

  it("adds new translations and takes them off the waiting list", () => {
    const next = mergeTranslations(state(), { "11": "Grazie" });
    expect(next.translations).toEqual({ "10": "Buongiorno, la colazione è inclusa?", "11": "Grazie" });
    expect(next.pending).toEqual([]);
  });
});
