import { describe, expect, it } from "vitest";
import { statusLabel } from "./record-fields";
import strings from "@/admin/i18n/it.json";

const t = (key: string) => key.split(".").reduce<any>((o, k) => o?.[k], strings) ?? key;

describe("statusLabel", () => {
  it("names a handoff someone took over", () => {
    // request-model stores in_progress for it; the table printed the raw word.
    expect(statusLabel(t, "in_progress")).toBe("In carico");
  });
});
