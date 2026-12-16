import { describe, expect, it } from "vitest";
import { createT } from "@/admin/lib/i18n";
import { formatShortDate } from "@/admin/lib/datetime";
import { groupPeople, personFacts, personStateLine, timeline, type PersonDetail, type PersonSummary } from "./people-model";

const t = createT("it");
// 16:00 in Rome, the fixtures' and the tests' zone.
const NOW = new Date("2026-12-16T15:00:00Z");

const person = (over: Partial<PersonSummary> = {}): PersonSummary => ({
  person_id: "v1", visitor_ids: [1], name: null, email: null, unverified_email: null, group: "anonymous",
  waiting: false, waiting_since: null, unread: 0, open_thread_id: 10, thread_ids: [10],
  last_activity: "2026-12-16T09:05:00Z", thread_count: 1, first_seen: "2026-11-02T09:00:00Z",
  tags: [], spam_label: null, banned: false, match: null, ...over,
});

describe("groupPeople", () => {
  it("keeps the server's order inside each group and drops empty groups", () => {
    const a = person({ person_id: "v1", group: "waiting" });
    const b = person({ person_id: "v2", group: "anonymous" });
    const c = person({ person_id: "v3", group: "waiting" });
    expect(groupPeople([a, b, c]).map((g) => [g.key, g.items.map((p) => p.person_id)])).toEqual([
      ["waiting", ["v1", "v3"]], ["anonymous", ["v2"]],
    ]);
    expect(groupPeople([])).toEqual([]);
  });
});

describe("personStateLine", () => {
  it("says how long a person has been waiting", () => {
    expect(personStateLine(person({ waiting: true, waiting_since: "2026-12-16T14:48:00Z" }), NOW, t)).toBe("Aspetta da 12 min");
    expect(personStateLine(person({ waiting: true, waiting_since: "2026-12-16T12:00:00Z" }), NOW, t)).toBe("Aspetta da 3 h");
  });

  it("says the team has the chat once a person of the team answered (no wait left)", () => {
    expect(personStateLine(person({ waiting: true, waiting_since: null }), NOW, t)).toBe("In carico al team");
  });

  it("says when the last chat was", () => {
    expect(personStateLine(person(), NOW, t)).toBe("Ultima chat oggi alle 10:05");
    expect(personStateLine(person({ last_activity: "2026-12-15T17:30:00Z" }), NOW, t)).toBe("Ultima chat ieri alle 18:30");
    expect(personStateLine(person({ last_activity: "2026-11-02T09:00:00Z" }), NOW, t))
      .toBe(`Ultima chat il ${formatShortDate(new Date("2026-11-02T09:00:00Z"))}`);
    expect(personStateLine(person({ last_activity: null }), NOW, t)).toBe("");
  });
});

const detail = (over: Partial<PersonDetail> = {}): PersonDetail => ({
  person: person({ thread_count: 3 }), phone: null, notification_consent: true, wp_user_id: 9,
  threads: [], timeline: [], ...over,
});

describe("personFacts", () => {
  it("tells how often and since when they wrote, the last message, the alerts and the account", () => {
    expect(personFacts(detail(), NOW, t)).toBe(
      `Ha scritto 3 volte, dal ${formatShortDate(new Date("2026-11-02T09:00:00Z"))}. Ultimo messaggio oggi alle 10:05. `
      + "Avvisi e-mail accettati. Ha un account sul sito.");
  });

  it("says one time, refused alerts, and leaves out what is unknown", () => {
    const one = detail({ person: person({ thread_count: 1 }), notification_consent: false, wp_user_id: null });
    expect(personFacts(one, NOW, t)).toBe(
      `Ha scritto una volta, il ${formatShortDate(new Date("2026-11-02T09:00:00Z"))}. Ultimo messaggio oggi alle 10:05. `
      + "Avvisi e-mail non accettati.");
    const unknown = detail({ person: person({ thread_count: 1, first_seen: null }), notification_consent: null, wp_user_id: null });
    expect(personFacts(unknown, NOW, t)).toBe("Ha scritto una volta. Ultimo messaggio oggi alle 10:05.");
  });
});

describe("timeline", () => {
  it("puts conversations and the other entries in one line, newest first", () => {
    const thread = (id: number, at: string) => ({ id, status: "closed", last_message_at: at, created_at: at } as PersonDetail["threads"][number]);
    const entries = timeline(detail({
      threads: [thread(2, "2026-12-16T10:00:00Z"), thread(1, "2026-12-01T10:00:00Z")],
      timeline: [
        { kind: "order", at: "2026-12-10T10:00:00Z", thread_id: 1, data: {} },
        { kind: "csat", at: "2026-12-16T11:00:00Z", thread_id: 2, data: {} },
      ],
    }));
    expect(entries.map((e) => e.kind === "thread" ? `thread:${e.thread.id}` : e.kind)).toEqual(["csat", "thread:2", "order", "thread:1"]);
  });
});
