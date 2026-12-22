/**
 * Le persone (Messaggi): the people list and one person, polled while the tab is shown.
 * Reads only; every action goes through the conversation, case and visitor hooks.
 */
import { ApiRequestError } from "@/admin/lib/rate-limit";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/admin/app-context";
import { apiFetch, errorText } from "@/admin/lib/api";
import { usePoll } from "@/admin/lib/poll";
import { reuseUnchanged, sameData } from "@/admin/lib/stable";
import type { PeopleCounts, PeopleListResponse, PeopleView, PersonDetail, PersonSummary } from "@/admin/components/people/people-model";

export interface PeopleFilters {
  unread?: boolean;
  favorites?: boolean;
  spam?: "spam" | "pitch";
  tagId?: number;
  caseOwner?: "me" | "none";
  operatorId?: number;
  /** Altri filtri > Bloccati. */
  banned?: boolean;
}

export const PEOPLE_PAGE = 50;
const LIST_POLL_MS = 10_000;
// The open chat's transcript has its own poll (use-conversations); the person's head and timeline change slower.
const PERSON_POLL_MS = 10_000;

/** The proxy's query for a view, a search and the filters (class-ar-rest.php list_people). */
export function peopleQuery(view: PeopleView, search: string, filters: PeopleFilters, offset = 0, limit = PEOPLE_PAGE): string {
  const params = new URLSearchParams({ view, limit: String(limit), offset: String(offset) });
  const term = search.trim();
  if (term) params.set("search", term);
  if (filters.unread) params.set("unread_only", "true");
  if (filters.favorites) params.set("favorites_only", "true");
  if (filters.spam) params.set("spam", filters.spam);
  if (filters.tagId) params.set("tag_id", String(filters.tagId));
  if (filters.caseOwner) params.set("case_owner", filters.caseOwner);
  if (filters.operatorId) params.set("operator_id", String(filters.operatorId));
  if (filters.banned) params.set("banned", "true");
  return `/people?${params.toString()}`;
}

export function usePeople({ view, search, filters }: { view: PeopleView; search: string; filters: PeopleFilters }) {
  const { t } = useApp();
  const [items, setItems] = useState<PersonSummary[]>([]);
  const [counts, setCounts] = useState<PeopleCounts | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const key = JSON.stringify([view, search.trim(), filters]);
  const shown = useRef(PEOPLE_PAGE);
  const generation = useRef(0);

  // `fail`: a poll's run rethrows, which is what backs the poller off (lib/poll).
  const load = useCallback(async (wanted: number, reload: boolean, fail = false) => {
    const mine = ++generation.current;
    try {
      // Everything shown, in calls of at most the API's 200, so a poll never drops a person off a long list.
      let res = await apiFetch<PeopleListResponse>(peopleQuery(view, search, filters, 0, Math.min(wanted, 200)), reload ? { cache: "reload" } : {});
      const all = Array.isArray(res?.items) ? [...res.items] : [];
      while (all.length < wanted && all.length < (Number(res?.total) || 0)) {
        res = await apiFetch<PeopleListResponse>(peopleQuery(view, search, filters, all.length, Math.min(wanted - all.length, 200)), { cache: "reload" });
        if (!Array.isArray(res?.items) || !res.items.length) break;
        all.push(...res.items);
      }
      if (mine !== generation.current) return;
      // A poll that brings back the same people keeps the same objects: nothing renders again.
      setItems((prev) => reuseUnchanged(prev, all, (person) => person.person_id));
      const next = res?.counts ?? null;
      setCounts((prev) => (sameData(prev, next) ? prev : next));
      setTotal(Number(res?.total) || 0);
      setError(null);
    } catch (err) {
      if (mine === generation.current) setError(err);
      if (fail) throw err;
    } finally {
      // A poll that overtook "Mostra altre" reads the longer list too: the newest read ends the wait.
      if (mine === generation.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    shown.current = PEOPLE_PAGE;
    // Another view, search or filter: the people (or the error) of the one before must not stand under it.
    setItems([]);
    setError(null);
    setLoading(true);
    setLoadingMore(false);
    void load(PEOPLE_PAGE, false);
  }, [load]);

  usePoll(() => load(shown.current, true, true), { intervalMs: LIST_POLL_MS, immediate: false, path: "/people", resetKey: key });

  const loadMore = useCallback(() => {
    shown.current += PEOPLE_PAGE;
    setLoadingMore(true);
    void load(shown.current, true);
  }, [load]);
  const refresh = useCallback(() => load(shown.current, true), [load]);

  return {
    items, counts, total, loading, loadingMore, error: error ? errorText(error, t("peoplePage.list.loadFailed")) : null, loadMore, refresh, hasMore: items.length < total,
  };
}

export function usePerson(personId: string | null) {
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The API no longer has them (erased, every chat deleted): not an error to retry.
  const [gone, setGone] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async (reload: boolean, fail = false) => {
    if (!personId) return;
    const mine = ++generation.current;
    try {
      const res = await apiFetch<PersonDetail>(`/people/${encodeURIComponent(personId)}`, reload ? { cache: "reload" } : {});
      if (mine !== generation.current) return;
      setDetail((prev) => (sameData(prev, res) ? prev : res));
      setError(null);
      setGone(false);
    } catch (err) {
      if (mine !== generation.current) return;
      if (err instanceof ApiRequestError && err.status === 404) {
        setDetail(null);
        setError(null);
        setGone(true);
      } else {
        // A failed poll keeps what is on screen; the next one, later, tries again.
        setError(err instanceof Error ? err.message : String(err));
        if (fail) throw err;
      }
    } finally {
      if (mine === generation.current) setLoading(false);
    }
  }, [personId]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setGone(false);
    if (!personId) return;
    setLoading(true);
    void load(false);
  }, [personId, load]);

  usePoll(() => load(true, true), { intervalMs: PERSON_POLL_MS, immediate: false, path: "/people", enabled: !!personId && !gone, resetKey: personId });

  return { detail, loading, error, gone, refresh: useCallback(() => load(true), [load]) };
}
