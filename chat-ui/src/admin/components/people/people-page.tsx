/**
 * Messaggi: Le persone. The people column (people-list.tsx) and the open
 * person (person-view.tsx) on the inbox's canvas. Every link into Messaggi
 * lands here: `thread=` (a notification, Ctrl K, a request's chat) opens the
 * person of that chat with it open, whatever its view or spam label;
 * `visitor=` and `person=` open the person; `operator`, `owner`, `tag` and
 * `spam` set the filters. The address follows the selection (`person`,
 * `thread`), so a reload or a shared link opens the same place.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "@/admin/app-context";
import { useLiveParams } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { Empty, Panel } from "@/admin/components/shared/kit";
import { OpenSiteButton } from "@/admin/components/shared/open-site";
import { supportTeamAvailable } from "@/admin/lib/support-team";
import { useSupportProfiles } from "@/admin/hooks/use-support-profiles";
import { searchTerm } from "@/admin/hooks/use-conversations";
import { usePoll } from "@/admin/lib/poll";
import { usePeople, type PeopleFilters } from "@/admin/hooks/use-people";
import { InboxToolsManager } from "@/admin/components/conversations/inbox-tools";
import { syncParam, tf, useBotName } from "@/admin/components/conversations/inbox-format";
import { MessageSquare, Users } from "@/components/icons";
import { PeopleList } from "./people-list";
import { PersonView } from "./person-view";
import type { PeopleView, PersonSummary } from "./people-model";
import "@/admin/components/conversations/inbox.css";
import "./people.css";

/** A positive integer id from a URL parameter, else null. */
export function positiveId(value: string | null | undefined): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

/** The person a link names: `person`, else the chat's (`t<thread>`), else the visitor's (`v<visitor>`). */
export function personFromParams(params: Record<string, string>): string | null {
  if (/^[vt][0-9]{1,10}$/.test(params.person || "")) return params.person;
  const thread = positiveId(params.thread);
  if (thread) return `t${thread}`;
  const visitor = positiveId(params.visitor);
  return visitor ? `v${visitor}` : null;
}

function filtersFromParams(params: Record<string, string>, caseOwnership: boolean): PeopleFilters {
  const filters: PeopleFilters = {};
  const operator = positiveId(params.operator);
  if (operator) filters.operatorId = operator;
  const tag = positiveId(params.tag);
  if (tag) filters.tagId = tag;
  if (caseOwnership && (params.owner === "me" || params.owner === "none")) filters.caseOwner = params.owner;
  if (params.spam === "spam" || params.spam === "pitch") filters.spam = params.spam;
  return filters;
}

function syncFilters(filters: PeopleFilters) {
  syncParam("operator", filters.operatorId ?? null);
  syncParam("tag", filters.tagId ?? null);
  syncParam("owner", filters.caseOwner ?? null);
  syncParam("spam", filters.spam ?? null);
}

export function PeoplePage() {
  const { t, licenseTier } = useApp();
  const bot = useBotName();
  const { params, visit } = useLiveParams();
  const caseOwnership = supportTeamAvailable(licenseTier);
  const { profiles } = useSupportProfiles();
  const operators = profiles.map((p) => ({ id: Number(p.id), name: p.name }));

  const [filters, setFiltersState] = useState<PeopleFilters>(() => filtersFromParams(params, caseOwnership));
  // A link to someone (or a filter) shows them whatever their view: Tutte. Otherwise the inbox lands on Da gestire.
  const [view, setView] = useState<PeopleView>(() => (personFromParams(params) || Object.keys(filters).length ? "all" : "attention"));
  const [search, setSearch] = useState("");
  // `opened` is the id the person view asked for; `selected` the person's own id once the API named them.
  const [opened, setOpened] = useState<string | null>(() => personFromParams(params));
  const [selected, setSelected] = useState<string | null>(opened);
  const [expand, setExpand] = useState<number | null>(() => positiveId(params.thread));
  // A link's person may sit under the spam shield: once they arrive, the list follows them there.
  const followLink = useRef(!!opened);
  const people = usePeople({ view, search, filters });
  // The open chat is memoised on this: a new function each render would draw the transcript again.
  const refreshPeople = people.refresh;
  const refreshList = useCallback(() => void refreshPeople(), [refreshPeople]);
  // A poll that changes nothing renders nothing: the minute moves "Aspetta da 12 min" and the days on.
  const [, setMinute] = useState(0);
  usePoll(() => setMinute((n) => n + 1), { intervalMs: 60_000, immediate: false });

  const setFilters = useCallback((next: PeopleFilters) => {
    setFiltersState(next);
    syncFilters(next);
  }, []);

  // Da gestire is the landing view only while someone is waiting: an empty view on arrival reads as an empty inbox.
  const landed = useRef(false);
  useLayoutEffect(() => {
    if (landed.current || people.loading || !people.counts) return;
    landed.current = true;
    if (view === "attention" && people.counts.attention === 0 && people.counts.all > 0) setView("all");
  }, [people.loading, people.counts, view]);

  // The row names its chat: it is asked for at once, not after the person's own request answers. Under a search or a
  // filter it is the one that matched (the list's open_thread_id is among the matching chats), not the person's newest.
  const rows = people.items;
  const select = useCallback((personId: string | null) => {
    followLink.current = false;
    setOpened(personId);
    setSelected(personId);
    setExpand(rows.find((p) => p.person_id === personId)?.open_thread_id ?? null);
    syncParam("person", personId);
    syncParam("thread", null);
    syncParam("visitor", null);
  }, [rows]);

  const onResolved = useCallback((person: PersonSummary) => {
    setSelected(person.person_id);
    syncParam("person", person.person_id);
    syncParam("visitor", null);
    if (!followLink.current) return;
    followLink.current = false;
    if (person.spam_label && filters.spam !== person.spam_label) setFilters({ ...filters, spam: person.spam_label });
  }, [filters, setFilters]);

  const onThreadChange = useCallback((threadId: number) => syncParam("thread", threadId), []);

  // A notification or a link clicked while Messaggi is open opens its person in place.
  const handledVisit = useRef(visit);
  useEffect(() => {
    if (handledVisit.current === visit) return;
    handledVisit.current = visit;
    const next = filtersFromParams(params, caseOwnership);
    setFiltersState(next);
    const person = personFromParams(params);
    if (person) {
      followLink.current = true;
      setOpened(person);
      setSelected(person);
      setExpand(positiveId(params.thread));
      setView("all");
    } else if (Object.keys(next).length) {
      setView("all");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  const gone = useCallback(() => {
    // Opened by a link's chat (or an older visitor id) that is gone: the person may still be there under their own id.
    if (selected && opened !== selected) {
      setOpened(selected);
      setExpand(null);
    } else {
      select(null);
    }
    void people.refresh();
  }, [opened, selected, select, people.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nobody ever wrote (no search or filter narrowing the list): the pane teaches instead of "Scegli una persona".
  const firstVisit = !people.loading && !people.error && !!people.counts && people.counts.all === 0
    && !searchTerm(search) && !Object.keys(filters).length;

  return (
    <div className="ar-inbox ar-people-page" data-pane={opened ? "thread" : "list"}>
      <Panel as="section" width={310} className="ar-inbox-list" aria-label={t("peoplePage.list.title")}>
        <PeopleList
          items={people.items}
          counts={people.counts}
          total={people.total}
          loading={people.loading}
          view={view}
          onViewChange={setView}
          search={search}
          onSearchChange={setSearch}
          filters={filters}
          onFiltersChange={setFilters}
          selected={selected}
          onSelect={select}
          onBulkDone={refreshList}
          operators={operators}
          caseOwnership={caseOwnership}
          hasMore={people.hasMore}
          loadingMore={people.loadingMore}
          onLoadMore={people.loadMore}
          error={people.error}
          onRetry={refreshList}
        />
      </Panel>
      <Panel
        as="section"
        grow
        className={cn("ar-inbox-thread", !opened && "ar-inbox-thread-idle")}
        aria-label={t("peoplePage.page.personPane")}
      >
        {opened ? (
          <PersonView
            personId={opened}
            expandThreadId={expand}
            onThreadChange={onThreadChange}
            onResolved={onResolved}
            onBack={() => select(null)}
            onGone={gone}
            onChanged={refreshList}
          />
        ) : (
          <div className="ar-thread-empty">
            {firstVisit ? (
              <Empty icon={MessageSquare} title={t("inboxPage.thread.firstTitle")} description={tf(t, "inboxPage.thread.firstBody", { bot })} action={<OpenSiteButton />} />
            ) : (
              <Empty icon={Users} title={t("peoplePage.page.selectTitle")} />
            )}
          </div>
        )}
      </Panel>
      <InboxToolsManager />
    </div>
  );
}
