import { describe, expect, it } from "vitest";
import { createT } from "@/admin/lib/i18n";
import { formatShortDate } from "@/admin/lib/datetime";
import { chatsOf, groupPeople, personFacts, personStateLine, type PersonDetail, type PersonSummary } from "./people-model";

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
  threads: [], ...over,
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

describe("Italian dates after an article", () => {
  const lastOn = (day: string) => personStateLine(person({ last_activity: `2026-11-${day}T09:00:00Z` }), NOW, t);
  const first = (day: string, count: number) =>
    personFacts(detail({ person: person({ thread_count: count, first_seen: `2026-11-${day}T09:00:00Z` }) }), NOW, t).split(".")[0];

  it("elides the article before the 8th and the 11th and writes the 1st as an ordinal", () => {
    expect(lastOn("08")).toBe("Ultima chat l'8 nov");
    expect(lastOn("11")).toBe("Ultima chat l'11 nov");
    expect(lastOn("01")).toBe("Ultima chat il 1º nov");
    expect(first("11", 1)).toBe("Ha scritto una volta, l'11 nov");
    expect(first("08", 3)).toBe("Ha scritto 3 volte, dall'8 nov");
    expect(first("01", 3)).toBe("Ha scritto 3 volte, dal 1º nov");
  });

  it("leaves every other day alone", () => {
    expect(lastOn("10")).toBe("Ultima chat il 10 nov");
    expect(lastOn("18")).toBe("Ultima chat il 18 nov");
    expect(first("28", 3)).toBe("Ha scritto 3 volte, dal 28 nov");
  });
});

describe("chatsOf", () => {
  it("lists the person's chats newest first, nothing else", () => {
    const thread = (id: number, at: string) => ({ id, status: "closed", last_message_at: at, created_at: at } as PersonDetail["threads"][number]);
    const chats = chatsOf(detail({
      threads: [thread(1, "2026-12-01T10:00:00Z"), thread(2, "2026-12-16T10:00:00Z")],
    }));
    expect(chats.map((c) => c.id)).toEqual([2, 1]);
  });
});
