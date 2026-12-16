import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { useLiveParams } from "@/admin/lib/nav-context";
import { Panel } from "@/admin/components/shared/kit";
import { FILTER_STATUSES, SPAM_FILTERS, searchTerm, useConversations, type CaseOwnerFilter, type ChatMessage, type ConversationFilter } from "@/admin/hooks/use-conversations";
import { supportTeamAvailable } from "@/admin/lib/support-team";
import { apiFetch } from "@/admin/lib/api";
import { useBlacklist } from "@/admin/hooks/use-blacklist";
import { useSupportProfiles } from "@/admin/hooks/use-support-profiles";
import { fetchVisitor, type Visitor } from "@/admin/hooks/use-visitors";
import { cn } from "@/admin/lib/utils";
import { ConversationList } from "./conversation-list";
import { ConversationDetail } from "./conversation-detail";
import { VisitorContext } from "./visitor-context";
import { VisitorList } from "./visitor-list";
import { InboxToolsManager } from "./inbox-tools";
import { anonymousVisitorLabel, syncParam, visitorName } from "./inbox-format";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import "./inbox.css";

/**
 * Inbox > Conversazioni (three panes) and Inbox > Contatti (table).
 * @param view set by the router; defaults to the conversations.
 */
export function ConversationsPage({ view }: { view?: "conversations" | "visitors" } = {}) {
  return view === "visitors" ? <VisitorList /> : <InboxPanes />;
}

/**
 * List, conversation and visitor details as three panels on the canvas.
 * Below 1100px the details pane replaces the list on demand; on phones one
 * pane shows at a time (list, then thread, then details).
 */
function InboxPanes() {
  const { t, licenseTier, isAdmin } = useApp();
  // A notification or a link clicked while the inbox is open selects the
  // thread in place: remounting would refetch the list and everything around it.
  const { params, visit } = useLiveParams();
  const deepThread = Number(params.thread) || null;
  // `spam=spam|pitch`: open on the spam shield's filter (Statistiche's "Vedi lo spam").
  const spamFilter = params.spam === "spam" || params.spam === "pitch" ? params.spam : null;
  const [visitorFilter, setVisitorFilter] = useState<number | null>(Number(params.visitor) || null);
  // "Altri filtri" > Operatore (card gbztrbczsxzr): a support profile id, kept in the URL as `operator`.
  const [operatorFilter, setOperatorFilterState] = useState<number | null>(positiveId(params.operator));
  const setOperatorFilter = useCallback((id: number | null) => {
    setOperatorFilterState(id);
    syncParam("operator", id);
  }, []);
  // "Altri filtri" > Casi: whose open case (Business), kept in the URL as `owner`.
  const caseOwnership = supportTeamAvailable(licenseTier);
  const [caseOwnerState, setCaseOwnerState] = useState<CaseOwnerFilter | null>(caseOwnerParam(params.owner));
  const caseOwner = caseOwnership ? caseOwnerState : null;
  const setCaseOwner = useCallback((owner: CaseOwnerFilter | null) => {
    setCaseOwnerState(owner);
    syncParam("owner", owner);
  }, []);
  // "Altri filtri" > Etichetta (inbox tools, every paid plan), kept in the URL as `tag`.
  const [tagFilter, setTagFilterState] = useState<number | null>(positiveId(params.tag));
  const setTagFilter = useCallback((id: number | null) => {
    setTagFilterState(id);
    syncParam("tag", id);
  }, []);
  const { profiles: operators } = useSupportProfiles();
  const [detailsOpen, setDetailsOpen] = useState(false);
  // The details pane's slot for what the open thread knows (tags, summary, satisfaction): see ConversationDetail.detailsSlot.
  const [detailsSlot, setDetailsSlot] = useState<HTMLElement | null>(null);
  const {
    threads,
    allThreads,
    messages,
    messagesThreadId,
    selectedThreadId,
    selectedThread,
    filter,
    setFilter,
    search,
    setSearch,
    loading,
    loadingMessages,
    sending,
    error,
    listError,
    refresh,
    counts,
    hasMore,
    loadMore,
    listHasMore,
    loadMoreList,
    loadingMore,
    searchStatus,
    searchTotal,
    searchError,
    selectThread,
    sendReply,
    updateThread,
    deleteThread,
    generateTitle,
    toggleFavorite,
    labelSpam,
    prefetchThread,
    updating,
    bulkThreads,
    total,
  } = useConversations(true, {
    // A deep link or a visitor filter must show its thread whatever its status.
    initialFilter: spamFilter ?? (deepThread || visitorFilter || operatorFilter || caseOwner || tagFilter ? "all" : "attention"),
    visitorId: visitorFilter,
    operatorId: operatorFilter,
    caseOwner,
    tagId: tagFilter,
  });

  const { blacklist } = useBlacklist();

  // "Aperte" is the landing tab only while something is waiting: an empty
  // tab on arrival reads as an empty inbox. Applied before paint.
  const landed = useRef(false);
  useLayoutEffect(() => {
    if (landed.current || loading || !counts) return;
    if (allThreads.length === 0 && !counts.all) return;
    landed.current = true;
    if (filter === "attention" && counts.attention === 0) setFilter("all");
  }, [loading, counts, allThreads.length, filter, setFilter]);

  // "Vedi le conversazioni": the API has no visitor filter, so page through
  // the inbox until this person's chats are all loaded. How many there are
  // comes from the contact: nothing pages before it is known, or without it.
  const [filterContact, setFilterContact] = useState<Visitor | null>(null);
  const [contactPending, setContactPending] = useState(false);
  useEffect(() => {
    setFilterContact(null);
    setContactPending(visitorFilter !== null);
    if (visitorFilter === null) return;
    let alive = true;
    fetchVisitor(visitorFilter)
      .then((v) => { if (alive) setFilterContact(v); })
      .catch(() => {})
      .finally(() => { if (alive) setContactPending(false); });
    return () => { alive = false; };
  }, [visitorFilter]);
  const visitorLoaded = visitorFilter === null ? 0 : allThreads.filter((th) => th.visitor?.id === visitorFilter).length;
  const wanted = filterContact?.thread_count ?? null;
  const visitorComplete = visitorFilter !== null && wanted !== null && visitorLoaded >= wanted;
  // The inbox's own pages: a search in the box does not stop this person's chats loading.
  const { autoPaging } = useVisitorAutoPaging({
    active: visitorFilter !== null && wanted !== null && !visitorComplete && listHasMore && !loading && !listError,
    resetKey: visitorFilter,
    loadMore: loadMoreList,
  });
  const searching = searchStatus !== "idle";

  /*
   * "Seleziona tutte le N" (bulk actions): how many chats the tab, the search
   * and the filters match on the server, and the filter that names them, as
   * the list asks for them (useConversations searchQuery / serverQuery). The
   * Da gestire / Gestite / Chiuse tabs without a search filter the loaded
   * pages: their size over every chat comes from /chat-threads/counts, read
   * only when more chats exist than are loaded.
   */
  const term = searchTerm(search);
  const serverSearch = !!term || operatorFilter !== null || caseOwner !== null || tagFilter !== null;
  const statuses = FILTER_STATUSES[filter];
  const needStatusCounts = !serverSearch && visitorFilter === null && !!statuses && listHasMore;
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!needStatusCounts) return;
    let alive = true;
    apiFetch<{ by_status?: Record<string, number> }>("/chat-threads/counts")
      .then((res) => { if (alive && res?.by_status) setStatusCounts(res.by_status); })
      .catch(() => {});
    return () => { alive = false; };
  }, [needStatusCounts, filter, total]);
  let bulkScope: { total: number; filter: Record<string, unknown> | null } = { total: threads.length, filter: null };
  const flags = bulkFlags(filter);
  if (serverSearch) {
    // "Seleziona tutte le N" has no case-owner filter on the server: with it, only the loaded chats.
    if (searchStatus === "done" && searchTotal !== null && caseOwner === null) {
      bulkScope = {
        total: searchTotal,
        filter: { ...flags, search: term || undefined, visitor_id: visitorFilter ?? undefined, operator_id: operatorFilter ?? undefined, tag_id: tagFilter ?? undefined },
      };
    }
  } else if (visitorFilter === null) {
    if (!statuses && total !== null) bulkScope = { total, filter: flags };
    else if (statuses && !listHasMore) bulkScope = { total: threads.length, filter: flags };
    else if (statuses && statusCounts) {
      bulkScope = { total: statuses.split(",").reduce((n, st) => n + (Number(statusCounts[st]) || 0), 0), filter: flags };
    }
  }

  const hadSelection = useRef(false);
  useEffect(() => {
    if (selectedThreadId === null && !hadSelection.current) return;
    hadSelection.current = true;
    syncParam("thread", selectedThreadId);
  }, [selectedThreadId]);

  const open = useCallback((id: number | null) => {
    setDetailsOpen(false);
    selectThread(id);
  }, [selectThread]);

  // Deep link from notifications, the dashboard and Ctrl K (`thread=`), on
  // arrival and on every later visit to the open inbox (the same link twice
  // included). A visit carries the person filter it asks for, or none.
  const handledVisit = useRef<number | null>(null);
  useEffect(() => {
    if (handledVisit.current === visit) return;
    const first = handledVisit.current === null;
    handledVisit.current = visit;
    if (!first) {
      const visitor = Number(params.visitor) || null;
      setVisitorFilter(visitor);
      const operator = positiveId(params.operator);
      setOperatorFilterState(operator);
      const owner = caseOwnerParam(params.owner);
      setCaseOwnerState(owner);
      const tag = positiveId(params.tag);
      setTagFilterState(tag);
      // The tab the inbox opens on for a deep link (see initialFilter).
      if ((deepThread || visitor || operator || owner || tag) && filter !== "all") setFilter("all");
    }
    // selectThread loads messages by ID even if not in the current filter.
    if (deepThread && (first || deepThread !== selectedThreadId)) open(deepThread);
    // Only a new visit is handled here; the selection then belongs to the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const handleBlacklistVisitor = useCallback(
    (threadId: number, visitorId: string) => {
      setConfirm({
        title: t("conversations.blockTitle"),
        description: t("conversations.confirmBlacklist"),
        confirmLabel: t("conversations.blockConfirm"),
        // A failure is reported by the hook: the dialog only closes.
        run: () => blacklist({ visitor_id: visitorId, thread_id: threadId, reason: t("common.blockedFromAdmin") }).then(() => {
          toast.warning(t("toast.visitorBlocked"));
        }).catch(() => undefined),
      });
    },
    [blacklist, t]
  );

  // Stable handlers: the thread and details panes are memoised, so a change
  // in the list (a keystroke, a page of threads) leaves them alone.
  const closeThread = useCallback(() => open(null), [open]);
  const toggleDetails = useCallback(() => setDetailsOpen((v) => !v), []);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);

  const filterVisitor = visitorFilter !== null
    ? allThreads.find((th) => th.visitor?.id === visitorFilter)
    : undefined;
  const pane = selectedThread ? (detailsOpen ? "details" : "thread") : "list";
  // While the chosen chat loads, the one open before stays on screen, dimmed.
  const previousThread = loadingMessages && messagesThreadId !== null && messagesThreadId !== selectedThreadId
    ? allThreads.find((th) => th.id === messagesThreadId) ?? null
    : null;

  return (
    <div className="ar-inbox" data-pane={pane} data-details={detailsOpen ? "open" : undefined}>
      <Panel
        as="section"
        width={310}
        className="ar-inbox-list"
        aria-label={t("inboxPage.list.title")}
        // Anchors appear once the list is loaded: the tour manager waits
        // for them, so the highlight is measured on the final layout.
      >
        <ConversationList
          threads={threads}
          selectedThreadId={selectedThreadId}
          filter={filter}
          search={search}
          // While the visitor's chats are being paged in, "nothing here" would be premature.
          loading={searching ? false : loading || ((contactPending || autoPaging) && threads.length === 0)}
          searchState={{ status: searchStatus, total: searchTotal, error: searchError }}
          onSelectThread={open}
          onPrefetchThread={prefetchThread}
          onFilterChange={setFilter}
          onSearchChange={setSearch}
          counts={counts}
          // Once all of this person's chats are here, older pages hold none of theirs
          // (a search pages its own results, already narrowed to the person).
          hasMore={hasMore && (searching || !visitorComplete)}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          error={listError}
          onRetry={() => void refresh()}
          visitorFilter={visitorFilter !== null ? {
            name: filterVisitor ? visitorName(filterVisitor, t)
              : filterContact?.display_name || filterContact?.email || anonymousVisitorLabel(visitorFilter, t),
            onClear: () => { setVisitorFilter(null); syncParam("visitor", null); },
          } : null}
          operators={operators}
          operatorId={operatorFilter}
          onOperatorChange={setOperatorFilter}
          caseOwner={caseOwner}
          onCaseOwnerChange={setCaseOwner}
          caseOwnership={caseOwnership}
          tagId={tagFilter}
          onTagChange={setTagFilter}
          onBulk={bulkThreads}
          bulkScope={bulkScope}
        />
      </Panel>
      <Panel
        as="section"
        grow
        className={cn("ar-inbox-thread", !selectedThread && "ar-inbox-thread-idle")}
        aria-label={selectedThread ? visitorName(selectedThread, t) : t("inboxPage.thread.selectTitle")}
      >
        <ConversationDetail
          key={selectedThreadId}
          thread={selectedThread}
          // Nothing ever arrived (no filter or search narrowing the list): the pane teaches instead of "Scegli una conversazione".
          firstVisit={!loading && !error && !!counts && !counts.all && allThreads.length === 0 && !term
            && !visitorFilter && !operatorFilter && !caseOwner && !tagFilter}
          messages={messages}
          loading={loadingMessages}
          previousThread={previousThread}
          sending={sending}
          error={error}
          onSendReply={sendReply}
          onUpdateThread={updateThread}
          updating={selectedThreadId === null ? null : updating[selectedThreadId] ?? null}
          // Owner 2026-12-13: only administrators delete a conversation (the route refuses the support role).
          onDeleteThread={isAdmin ? deleteThread : undefined}
          onGenerateTitle={generateTitle}
          onToggleFavorite={toggleFavorite}
          onLabelSpam={labelSpam}
          onBlacklistVisitor={handleBlacklistVisitor}
          onBack={closeThread}
          onShowDetails={toggleDetails}
          detailsSlot={detailsSlot}
        />
      </Panel>
      <InboxToolsManager />
      {selectedThread && (
        <Panel as="aside" width={262} className="ar-inbox-context" aria-label={t("inboxPage.context.label")}>
          <VisitorContext
            thread={selectedThread}
            messages={loadingMessages ? NO_MESSAGES : messages}
            onBlacklistVisitor={handleBlacklistVisitor}
            onClose={closeDetails}
            slotRef={setDetailsSlot}
          />
        </Panel>
      )}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}

/** The details pane's transcript while one loads: one array, so its memo holds. */
const NO_MESSAGES: ChatMessage[] = [];

/** "me" / "none" from the `owner` URL parameter, else null. */
export function caseOwnerParam(value: string | null | undefined): CaseOwnerFilter | null {
  return value === "me" || value === "none" ? value : null;
}

/** A positive integer id from a URL parameter, else null. */
/**
 * The list's own filter as the bulk route's filter (app/bulk_actions.ChatThreadFilter). "Spam" and
 * "Proposte" must travel with it: without them the API reads the inbox, and "Elimina tutte le N" in
 * the Spam view would reach real conversations.
 */
export function bulkFlags(filter: ConversationFilter): Record<string, unknown> {
  return {
    favorites_only: filter === "favorites" || undefined,
    unread_only: filter === "unread" || undefined,
    status: FILTER_STATUSES[filter],
    spam: SPAM_FILTERS.has(filter) ? filter : undefined,
  };
}

export function positiveId(value: string | null | undefined): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

/** Pages fetched on their own for one person's chats; past this the list offers "Carica altre". */
export const AUTO_PAGE_LIMIT = 10;
/** A breath between those pages, so a person with many chats is not a burst against the rate limit. */
const AUTO_PAGE_PAUSE_MS = 150;

/**
 * Load one more page while `active`, one at a time, up to AUTO_PAGE_LIMIT
 * pages per `resetKey`. A page that fails (or comes back empty) ends it: the
 * request layer has already retried what it could, and the list keeps its
 * "Carica altre" button. Each finished page schedules the next check itself,
 * so a page that lands without changing the counts cannot stall the loop.
 */
export function useVisitorAutoPaging({ active, resetKey, loadMore }: {
  active: boolean;
  resetKey: unknown;
  loadMore: () => Promise<boolean>;
}): { autoPaging: boolean; pages: number } {
  const run = useRef({ key: resetKey, pages: 0, busy: false, stopped: false });
  if (run.current.key !== resetKey) run.current = { key: resetKey, pages: 0, busy: false, stopped: false };
  const [tick, setTick] = useState(0);
  const state = run.current;
  const going = active && !state.stopped && state.pages < AUTO_PAGE_LIMIT;

  useEffect(() => {
    if (!going || state.busy) return;
    state.busy = true;
    state.pages += 1;
    let timer = 0;
    void loadMore()
      .catch(() => false)
      .then((ok) => {
        state.busy = false;
        if (!ok) state.stopped = true;
        timer = window.setTimeout(() => setTick((n) => n + 1), ok ? AUTO_PAGE_PAUSE_MS : 0);
      });
    return () => window.clearTimeout(timer);
    // `tick` re-checks after every page; `state` is the run for this key.
  }, [going, tick, state, loadMore]);

  return { autoPaging: going || state.busy, pages: state.pages };
}
