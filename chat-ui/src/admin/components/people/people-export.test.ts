/**
 * Le persone's "Esporta l'elenco in CSV": the people the list shows (view, search, filters), every page of them,
 * in the file Contatti exported before (same columns, ";" for Italian Excel, BOM).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/admin/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/admin/lib/api")>()),
  apiFetch: vi.fn(),
}));

import { apiFetch } from "@/admin/lib/api";
import { createT } from "@/admin/lib/i18n";
import { peopleCsv } from "./people-export";
import type { PersonSummary } from "./people-model";

const t = createT("it");
const person = (over: Partial<PersonSummary>): PersonSummary => ({
  person_id: "v1", visitor_ids: [1], name: null, email: null, unverified_email: null, group: "anonymous",
  waiting: false, waiting_since: null, unread: 0, open_thread_id: 10, thread_ids: [10],
  last_activity: "2026-12-16T09:05:00Z", thread_count: 1, first_seen: "2026-12-01T10:00:00Z", tags: [], spam_label: null,
  banned: false, notification_consent: false, match: null, ...over,
} as PersonSummary);

afterEach(() => vi.clearAllMocks());

describe("peopleCsv", () => {
  it("reads every page of the people shown and writes the Contatti columns", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ total: 3, counts: { attention: 0, ai: 3, all: 3 }, items: [
        person({ person_id: "v1", name: "Chiara Galli", email: "chiara@example.com", thread_count: 2, notification_consent: true }),
        person({ person_id: "v2", unverified_email: "bot@example.com", banned: true }),
      ] } as never)
      .mockResolvedValueOnce({ total: 3, counts: { attention: 0, ai: 3, all: 3 }, items: [person({ person_id: "v3" })] } as never);
    const out = await peopleCsv("all", "galli", { banned: true }, t, { pageSize: 2 });
    expect(out.count).toBe(3);
    expect(out.capped).toBe(false);
    const asked = vi.mocked(apiFetch).mock.calls.map(([path]) => String(path));
    expect(asked[0]).toBe("/people?view=all&limit=2&offset=0&search=galli&banned=true");
    expect(asked[1]).toBe("/people?view=all&limit=2&offset=2&search=galli&banned=true");
    const lines = out.csv.replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe("Nome;Email;Email non verificata;Primo contatto;Ultima visita;Chat;Avvisi email;Bloccato");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toMatch(/^Chiara Galli;chiara@example\.com;;.+;.+;2;Sì;No$/);
    expect(lines[2]).toMatch(/^;;bot@example\.com;.+;.+;1;No;Sì$/);
  });

  it("refuses to hand over half a file when a page fails", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ total: 3, counts: { attention: 0, ai: 3, all: 3 }, items: [person({}), person({ person_id: "v2" })] } as never)
      .mockRejectedValueOnce(new Error("offline"));
    await expect(peopleCsv("all", "", {}, t, { pageSize: 2 })).rejects.toThrow();
  });
});
