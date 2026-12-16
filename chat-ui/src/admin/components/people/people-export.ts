/**
 * Le persone's "Esporta l'elenco in CSV": the people the list shows (its view, search and filters), read page by
 * page, in the file Contatti exported before Le persone (the same columns and strings, ";" for Italian Excel, BOM).
 */
import { apiFetch } from "@/admin/lib/api";
import { readPages } from "@/admin/lib/paging";
import { exportDate, toCsv } from "@/admin/components/conversions/exports";
import { EXPORT_MAX_ROWS } from "@/admin/hooks/use-conversions-data";
import { peopleQuery, type PeopleFilters } from "@/admin/hooks/use-people";
import type { PeopleListResponse, PeopleView, PersonSummary } from "./people-model";

type T = (key: string) => string;

const COLUMNS = ["name", "email", "unverified", "since", "lastSeen", "chats", "consent", "blocked"] as const;

export interface PeopleCsv {
  csv: string;
  count: number;
  /** Stopped at the export cap with more people left. */
  capped: boolean;
  total: number;
}

export async function peopleCsv(
  view: PeopleView, search: string, filters: PeopleFilters, t: T, { pageSize = 200 }: { pageSize?: number } = {},
): Promise<PeopleCsv> {
  const read = await readPages<PersonSummary>(async (offset, limit) => {
    const res = await apiFetch<PeopleListResponse>(peopleQuery(view, search, filters, offset, limit), { cache: "reload" });
    return { items: Array.isArray(res?.items) ? res.items : [], total: Number.isFinite(Number(res?.total)) ? Number(res.total) : null };
  }, { pageSize, maxRows: EXPORT_MAX_ROWS, pauseMs: 100 });
  // Half a file would pass for the whole one.
  if (read.failed) throw new Error(t("inboxPage.contacts.exportFailed"));
  const yes = t("inboxPage.contacts.yes");
  const no = t("inboxPage.contacts.no");
  const rows = read.rows.map((p) => [
    p.name ?? "", p.email ?? "", p.unverified_email ?? "", exportDate(p.first_seen), exportDate(p.last_activity),
    p.thread_count, p.notification_consent ? yes : no, p.banned ? yes : no,
  ]);
  return {
    csv: toCsv(COLUMNS.map((key) => t(`inboxPage.contacts.csv.${key}`)), rows),
    count: rows.length,
    capped: read.capped,
    total: read.total ?? rows.length,
  };
}
