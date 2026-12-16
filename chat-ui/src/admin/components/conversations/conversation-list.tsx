import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/admin/app-context";
import { NavLink } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { Avatar, Empty, IconButton, ListItem, SearchField, Segmented, Status, Tag } from "@/admin/components/shared/kit";
import { isClosed, needsPerson, searchTerm, type BulkThreadAction, type CaseOwnerFilter, type ChatThread, type ConversationFilter, type SearchStatus } from "@/admin/hooks/use-conversations";
import { CaseOwnershipUpsell } from "./case-panel";
import { openInboxToolsManager, useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { MatchSnippet, RowTags } from "./inbox-tools";
import { RowTarget } from "@/admin/components/team/case-targets";
import { useTeamTargetsPoll } from "@/admin/hooks/use-team";
import { Check, CheckCheck, MessageSquare, RotateCcw, Search, Star, Trash2, Users, X, Loader2 } from "@/components/icons";
import {
  BulkBar,
  BulkButton,
  HeaderCheck,
  RowCheck,
  SelectAllBanner,
  bulkError,
  bulkToast,
  failedKeys,
  selectedText,
  useBulkSelection,
  useLongPress,
  type BulkResult,
  bulkProgressText,
} from "@/admin/components/shared/bulk-select";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { previewText, previewTitle, smartTime, tf, threadStatus, useBotName, visitorEmail, visitorName } from "./inbox-format";
import { personName } from "@/admin/lib/record-fields";

interface ConversationListProps {
  threads: ChatThread[];
  selectedThreadId: number | null;
  filter: ConversationFilter;
  search: string;
  loading: boolean;
  onSelectThread: (id: number) => void;
  /** The pointer rests on a row (or it has focus): its transcript can be read ahead. Keep it stable. */
  onPrefetchThread?: (id: number) => void;
  onFilterChange: (f: ConversationFilter) => void;
  onSearchChange: (q: string) => void;
  /** Tab counts; null while the API filters the list (favorites, unread). */
  counts?: { attention: number; ai: number; all: number } | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** "Solo Giulia": the list is narrowed to one visitor (from Contatti). */
  visitorFilter?: { name: string; onClear: () => void } | null;
  /** The list could not be loaded: shown here, since phones hide the thread pane. */
  error?: string | null;
  onRetry?: () => void;
  /** The server search behind the box (useConversations searchStatus / searchTotal / searchError). */
  searchState?: { status: SearchStatus; total: number | null; error: string | null };
  /** The team members to filter by ("Altri filtri" > Operatore): the support profiles. */
  operators?: { id: number; name: string }[];
  /** The chosen team member, or null for every chat. */
  operatorId?: number | null;
  onOperatorChange?: (id: number | null) => void;
  /** "Altri filtri" > Casi: the chats whose open case is mine ("me") or nobody's ("none"). */
  caseOwner?: CaseOwnerFilter | null;
  onCaseOwnerChange?: (owner: CaseOwnerFilter | null) => void;
  /** The site's plan gives cases an owner (Business); otherwise the entry shows the plan note. */
  caseOwnership?: boolean;
  /** "Altri filtri" > Etichetta: only the chats that carry this tag (inbox tools, every paid plan). */
  tagId?: number | null;
  onTagChange?: (id: number | null) => void;
  /**
   * Bulk actions (feat-029): resolve, reopen, read or delete the chats picked
   * in the list, or every chat `bulkScope.filter` matches ("Seleziona tutte
   * le N"). Without it the list has no checkboxes.
   */
  onBulk?: (action: BulkThreadAction, ids: number[], filter?: Record<string, unknown>) => Promise<BulkResult>;
  /** What "all N" means here: how many chats match the tab and search, and the filter that names them (null: only the loaded ones). */
  bulkScope?: { total: number; filter: Record<string, unknown> | null };
}

const TABS: ConversationFilter[] = ["attention", "ai", "all"];
const MORE: ConversationFilter[] = ["unread", "favorites", "resolved", "spam", "pitch"];

/** The left pane of the inbox (x-p, 310px): title, tabs, search and the threads. */
export function ConversationList({
  threads,
  selectedThreadId,
  filter,
  search,
  loading,
  onSelectThread,
  onPrefetchThread,
  onFilterChange,
  onSearchChange,
  counts,
  hasMore,
  loadingMore,
  onLoadMore,
  visitorFilter,
  error,
  onRetry,
  searchState,
  operators = [],
  operatorId = null,
  onOperatorChange,
  caseOwner = null,
  onCaseOwnerChange,
  caseOwnership = false,
  tagId = null,
  onTagChange,
  onBulk,
  bulkScope,
}: ConversationListProps) {
  const { t, isAdmin } = useApp();
  // Business: the targets of the open cases, for the rows' chips (nothing is asked on another plan).
  useTeamTargetsPoll();
  const [ownerUpsell, setOwnerUpsell] = useState(false);
  const bot = useBotName();
  const [searchDraft, setSearchDraft] = useSearchDraft(search, onSearchChange);

  /* ----- Bulk actions (shared/bulk-select.tsx, style c: the box over the avatar) ----- */
  const threadKeys = useMemo(() => threads.map((th) => String(th.id)), [threads]);
  const canSelectAll = !!bulkScope?.filter;
  const selection = useBulkSelection(
    threadKeys,
    canSelectAll ? Math.max(bulkScope!.total, threads.length) : threads.length,
    `${filter}|${searchTerm(search)}|${operatorId}|${tagId}|${visitorFilter?.name ?? ""}`,
    "c",
  );
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selCount = selection.count;
  const selText = selectedText(t, "bulk.conversations", selCount);
  const picked = useMemo(() => {
    const keys = new Set(selection.selectedKeys);
    return threads.filter((th) => keys.has(String(th.id)));
  }, [threads, selection.selectedKeys]);
  // Risolvi while anything picked is open, Riapri once every one is closed.
  const allClosed = !selection.allMatching && picked.length > 0 && picked.every(isClosed);
  const anyUnread = selection.allMatching || picked.some((th) => (th.unread_count ?? 0) > 0);

  const runBulk = async (action: BulkThreadAction, doneKey: string) => {
    if (!onBulk || bulkBusy) return;
    const all = selection.allMatching && canSelectAll;
    const ids = picked.map((th) => th.id);
    setBulkBusy(true);
    try {
      const result = await onBulk(action, ids, all ? bulkScope!.filter! : undefined);
      bulkToast(t, result, (n) => interpolate(t(`${doneKey}${result.done === 1 ? "One" : ""}`), { n }));
      const failed = failedKeys(result, (f) => String(f.id));
      if (failed.size) selection.selectOnly(failed);
      else selection.clear();
    } catch (error) {
      bulkError(t, error);
      throw error;
    } finally {
      setBulkBusy(false);
    }
  };
  const askBulkDelete = () => {
    const n = selCount;
    setConfirm({
      title: n === 1 ? t("bulk.conversations.deleteTitleOne") : interpolate(t("bulk.conversations.deleteTitle"), { n: formatNumber(n) }),
      description: t("bulk.cannotUndo"),
      confirmLabel: t("bulk.delete"),
      failed: t("bulk.failed"),
      // runBulk has told the user already; the dialog only closes.
      run: () => runBulk("delete", "bulk.conversations.deleted").catch(() => {}),
    });
  };
  const label = (f: ConversationFilter) => tf(t, `inboxPage.filters.${f}`, { bot });
  const tabValue = TABS.includes(filter) ? filter : ("" as ConversationFilter);
  const extra = MORE.includes(filter) ? filter : null;
  const term = searchTerm(search);
  const operatorName = operatorId !== null
    ? operators.find((o) => o.id === operatorId)?.name || `#${operatorId}`
    : null;
  // "Altri filtri" > Etichetta: the site's tags (a tag deleted since still shows as the filter it is).
  const { state: inboxTools } = useInboxTools();
  const siteTags = inboxTools?.available ? inboxTools.tags : [];
  const tagName = tagId !== null ? siteTags.find((tag) => tag.id === tagId)?.name || `#${tagId}` : null;
  const ownerChip = caseOwner ? t(caseOwner === "me" ? "inboxPage.case.filters.chipMe" : "inboxPage.case.filters.chipNone") : null;
  // The operator and case-owner filters are answered by the API, like the search box.
  const searchStatus = term || operatorName || caseOwner || tagName ? searchState?.status ?? "idle" : "idle";
  // Nothing to show yet but the search is on its way: the skeleton, not "no results".
  const waitingForSearch = searchStatus === "pending" && threads.length === 0;
  // Matches in the other tabs, when this one has none (counts are the search's).
  const elsewhere = searchStatus === "done" && threads.length === 0 && filter !== "all" && counts ? counts.all : 0;

  return (
    <div className="ar-inbox-list-body">
      {/* The sub nav is hidden in the three-pane layout: the switch to Contatti lives here. */}
      <div className="ar-inbox-list-head">
        {/* The page title: the three panes have no frame head (lib/nav.ts `panels`). */}
        <h1>{t("inboxPage.list.title")}</h1>
        <NavLink to="inbox/contatti" className="ar-inbox-head-link ark-focus" title={t("inboxPage.list.contacts")}>
          <Users aria-hidden="true" />
          <span>{t("inboxPage.list.contacts")}</span>
        </NavLink>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              icon={ListFilter}
              label={t("inboxPage.list.moreFilters")}
              className={cn((extra || operatorName || caseOwner || tagName) && "ar-inbox-filter-on")}
              aria-pressed={extra || operatorName || caseOwner || tagName ? true : undefined}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{t("inboxPage.filters.label")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={filter} onValueChange={(v) => onFilterChange(v as ConversationFilter)}>
              {[...TABS, ...MORE].map((f) => (
                <DropdownMenuRadioItem key={f} value={f}>
                  {label(f)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {onOperatorChange && (operators.length > 0 || operatorId !== null) && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("inboxPage.filters.operator")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={operatorId === null ? "" : String(operatorId)}
                  onValueChange={(v) => onOperatorChange(v ? Number(v) : null)}
                >
                  <DropdownMenuRadioItem value="">{t("inboxPage.filters.operatorAll")}</DropdownMenuRadioItem>
                  {operators.map((o) => (
                    <DropdownMenuRadioItem key={o.id} value={String(o.id)}>
                      {o.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
            {onCaseOwnerChange && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("inboxPage.case.filters.label")}</DropdownMenuLabel>
                {caseOwnership ? (
                  <DropdownMenuRadioGroup
                    value={caseOwner ?? ""}
                    onValueChange={(v) => onCaseOwnerChange(v === "me" || v === "none" ? v : null)}
                  >
                    <DropdownMenuRadioItem value="">{t("inboxPage.case.filters.all")}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="me">{t("inboxPage.case.filters.me")}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="none">{t("inboxPage.case.filters.none")}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                ) : (
                  <DropdownMenuItem onClick={() => setOwnerUpsell(true)}>{t("inboxPage.case.filters.plan")}</DropdownMenuItem>
                )}
              </>
            )}
            {onTagChange && (siteTags.length > 0 || tagId !== null) && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("inboxPage.tags.filter")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  className="ar-filter-tags"
                  value={tagId === null ? "" : String(tagId)}
                  onValueChange={(v) => onTagChange(v ? Number(v) : null)}
                >
                  <DropdownMenuRadioItem value="">{t("inboxPage.tags.filterAll")}</DropdownMenuRadioItem>
                  {siteTags.map((tag) => (
                    <DropdownMenuRadioItem key={tag.id} value={String(tag.id)}>
                      {tag.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                {inboxTools?.can_manage && (
                  <DropdownMenuItem onClick={() => openInboxToolsManager("tags")}>{t("inboxPage.tags.manage")}</DropdownMenuItem>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="ar-inbox-list-tools">
        <Segmented
          size="sm"
          className="ar-inbox-tabs"
          aria-label={t("inboxPage.filters.label")}
          value={tabValue}
          onValueChange={onFilterChange}
          options={TABS.map((f) => ({
            value: f,
            label: label(f),
            count: counts && f !== "all" ? counts[f] : undefined,
          }))}
        />
        <SearchField
          value={searchDraft}
          onChange={setSearchDraft}
          placeholder={t("inboxPage.list.search")}
          className="ar-inbox-search"
        />
        {(term || operatorName || caseOwner || tagName) && searchStatus !== "idle" && (searchStatus !== "done" || term) && (
          <p className={cn("ar-inbox-search-status", searchStatus === "error" && "ark-c-warn")} role="status" aria-live="polite">
            {searchStatus === "pending" && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {searchStatus === "pending"
              ? t("inboxPage.list.searching")
              : searchStatus === "error"
                ? searchState?.error || t("inboxPage.errors.search")
                : tf(t, searchState?.total === 1 ? "inboxPage.list.searchFoundOne" : "inboxPage.list.searchFound", { n: searchState?.total ?? threads.length })}
          </p>
        )}
        {(extra || visitorFilter || operatorName || ownerChip || tagName) && (
          <div className="ar-inbox-active-filters">
            {tagName && onTagChange && (
              <button type="button" className="ar-inbox-chip ark-focus" data-testid="tag-filter-chip" onClick={() => onTagChange(null)} aria-label={`${tf(t, "inboxPage.tags.filterChip", { name: tagName })}: ${t("inboxPage.filters.clear")}`}>
                {tf(t, "inboxPage.tags.filterChip", { name: tagName })}
                <X aria-hidden="true" />
              </button>
            )}
            {ownerChip && onCaseOwnerChange && (
              <button type="button" className="ar-inbox-chip ark-focus" onClick={() => onCaseOwnerChange(null)} aria-label={`${ownerChip}: ${t("inboxPage.filters.clear")}`}>
                {ownerChip}
                <X aria-hidden="true" />
              </button>
            )}
            {extra && (
              <button type="button" className="ar-inbox-chip ark-focus" onClick={() => onFilterChange("all")} aria-label={`${label(extra)}: ${t("inboxPage.filters.clear")}`}>
                {label(extra)}
                <X aria-hidden="true" />
              </button>
            )}
            {visitorFilter && (
              <button type="button" className="ar-inbox-chip ark-focus" onClick={visitorFilter.onClear} aria-label={`${tf(t, "inboxPage.filters.visitor", { name: visitorFilter.name })}: ${t("inboxPage.filters.clear")}`}>
                {tf(t, "inboxPage.filters.visitor", { name: visitorFilter.name })}
                <X aria-hidden="true" />
              </button>
            )}
            {operatorName && onOperatorChange && (
              <button type="button" className="ar-inbox-chip ark-focus" onClick={() => onOperatorChange(null)} aria-label={`${tf(t, "inboxPage.filters.operatorChip", { name: operatorName })}: ${t("inboxPage.filters.clear")}`}>
                {tf(t, "inboxPage.filters.operatorChip", { name: operatorName })}
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="ar-inbox-scroll" aria-busy={loading || undefined}>
        {ownerUpsell && !caseOwnership && <CaseOwnershipUpsell testId="case-filter-plan-note" />}
        {error && (
          <div role="alert" className="ar-inbox-alert ar-inbox-list-alert">
            <span>{error}</span>
            {onRetry && (
              <Button variant="secondary" size="sm" onClick={onRetry} disabled={loading}>
                {t("inboxPage.list.retry")}
              </Button>
            )}
          </div>
        )}
        {(loading || waitingForSearch) && threads.length === 0 ? (
          <div className="ar-inbox-skeleton" role="status" aria-label={t("inboxPage.list.loading")}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="ar-inbox-skel-row">
                <span className="ar-skel ar-skel-av" />
                <span className="ar-skel-lines">
                  <span className="ar-skel" style={{ width: `${55 + ((i * 13) % 30)}%` }} />
                  <span className="ar-skel" style={{ width: `${70 + ((i * 7) % 25)}%` }} />
                  <span className="ar-skel" style={{ width: "40%" }} />
                </span>
              </div>
            ))}
          </div>
        ) : threads.length === 0 ? (
          error ? null : <EmptyList filter={filter} search={term} operator={operatorName} caseOwner={caseOwner} tag={tagName} bot={bot} elsewhere={elsewhere} onShowAll={() => onFilterChange("all")} />
        ) : (
          <>
            {onBulk && selection.showAll && (
              <div className="ar-bulk-listhead">
                <HeaderCheck selection={selection} label={t("bulk.conversations.selectAllLoaded")} />
                <span>{selText}</span>
              </div>
            )}
            {onBulk && canSelectAll && (
              <SelectAllBanner
                selection={selection}
                className="mx-1.5"
                loadedText={interpolate(t("bulk.conversations.loaded"), { n: formatNumber(selection.loadedCount) })}
                allText={interpolate(t("bulk.conversations.all"), { n: formatNumber(selection.total) })}
                selectAllLabel={interpolate(t("bulk.conversations.selectAllN"), { n: formatNumber(selection.total) })}
                clearLabel={t("bulk.clear")}
              />
            )}
            <ul
              className="ar-inbox-items"
              data-bulk-selecting={onBulk && selection.showAll ? "" : undefined}
            >
              {threads.map((thread) => (
                <ThreadRow
                  key={thread.id}
                  thread={thread}
                  active={selectedThreadId === thread.id}
                  onSelect={onSelectThread}
                  onPrefetch={onPrefetchThread}
                  bot={bot}
                  selected={selection.isSelected(String(thread.id))}
                  clickToggles={selection.clickToggles}
                  onToggle={onBulk ? selection.toggle : undefined}
                />
              ))}
            </ul>
          </>
        )}
        {/* Also under an empty list: tabs, search and the visitor filter only
            see the loaded pages, so older matches may be one click away. */}
        {hasMore && onLoadMore && !((loading || waitingForSearch) && threads.length === 0) && (
          <div className="ar-inbox-more">
            <Button variant="ghost" size="sm" onClick={onLoadMore} disabled={loadingMore}>
              {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t("inboxPage.list.loadMore")}
            </Button>
          </div>
        )}
        <BulkBar
          className="ar-bulk-compact"
          visible={!!onBulk && selCount > 0}
          busy={bulkBusy}
          countText={selText}
          progress={bulkProgressText(t, selCount)}
          onClear={selection.clear}
          clearLabel={t("bulk.clear")}
          actions={
            <>
              {allClosed ? (
                <BulkButton
                  disabled={bulkBusy}
                  onClick={() => void runBulk("reopen", "bulk.conversations.reopened").catch(() => {})}
                  icon={<RotateCcw aria-hidden="true" />}
                  label={t("bulk.conversations.reopen")}
                />
              ) : (
                <BulkButton
                  disabled={bulkBusy}
                  onClick={() => void runBulk("close", "bulk.conversations.resolved").catch(() => {})}
                  icon={<Check aria-hidden="true" />}
                  label={t("bulk.conversations.resolve")}
                />
              )}
              {anyUnread && (
                <BulkButton
                  disabled={bulkBusy}
                  onClick={() => void runBulk("read", "bulk.conversations.read").catch(() => {})}
                  icon={<CheckCheck aria-hidden="true" />}
                  label={t("bulk.conversations.markRead")}
                />
              )}
              {/* Deleting is the administrators', one conversation or many. */}
              {isAdmin && <BulkButton danger disabled={bulkBusy} onClick={askBulkDelete} icon={<Trash2 aria-hidden="true" />} label={t("bulk.delete")} />}
            </>
          }
        />
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}

/** How long the pointer (or focus) rests on a row before its transcript is read ahead. */
export const ROW_PREFETCH_DELAY_MS = 120;

/**
 * One thread in the list. Memoised: useConversations keeps a thread's object
 * across polls while it is unchanged, so typing in the search box, opening
 * another chat or a quiet poll renders only the rows that changed. The time
 * on each row is refreshed by `minute`, which ticks once a minute.
 */
const ThreadRow = memo(function ThreadRow({ thread, active, onSelect, onPrefetch, bot, selected = false, clickToggles = false, onToggle }: {
  thread: ChatThread;
  active: boolean;
  onSelect: (id: number) => void;
  onPrefetch?: (id: number) => void;
  bot: string;
  /** Bulk selection (style c): the box over the avatar, and whether this row is ticked. */
  selected?: boolean;
  clickToggles?: boolean;
  onToggle?: (key: string) => void;
}) {
  const key = String(thread.id);
  const toggle = () => onToggle?.(key);
  const longPress = useLongPress(toggle);
  const { t } = useApp();
  // Read ahead only when the pointer stays: sweeping across the list sends nothing.
  const prefetchTimer = useRef<number | null>(null);
  const cancelPrefetch = () => {
    if (prefetchTimer.current !== null) window.clearTimeout(prefetchTimer.current);
    prefetchTimer.current = null;
  };
  const schedulePrefetch = () => {
    if (!onPrefetch || active) return;
    cancelPrefetch();
    prefetchTimer.current = window.setTimeout(() => {
      prefetchTimer.current = null;
      onPrefetch(thread.id);
    }, ROW_PREFETCH_DELAY_MS);
  };
  useEffect(() => cancelPrefetch, []);
  // Relative times ("ieri", "lun") move on without a new thread object.
  useMinuteTick();
  const name = visitorName(thread, t);
  const status = threadStatus(thread, t, bot);
  const unread = thread.unread_count ?? 0;
  const preview = previewText(thread);
  const left = needsPerson(thread) ? thread.visitor_left : null;
  const checkLabel = interpolate(t("bulk.selectRow"), { name });
  return (
    <li className={cn(onToggle && "ar-bulk-li", selected && "ar-bulk-on")}>
      {onToggle && <RowCheck checked={selected} onToggle={toggle} label={checkLabel} />}
      <ListItem
        active={active && !selected}
        onClick={() => {
          if (longPress.consumeClick()) return;
          if (clickToggles && onToggle) { toggle(); return; }
          cancelPrefetch();
          onSelect(thread.id);
        }}
        rootProps={{
          onPointerEnter: schedulePrefetch,
          onPointerLeave: () => { cancelPrefetch(); longPress.onPointerLeave(); },
          onFocus: schedulePrefetch,
          onBlur: cancelPrefetch,
          ...(onToggle ? {
            onPointerDown: longPress.onPointerDown,
            onPointerUp: longPress.onPointerUp,
            onPointerMove: longPress.onPointerMove,
            onPointerCancel: longPress.onPointerCancel,
            onContextMenu: longPress.onContextMenu,
          } : {}),
        }}
        className={cn("ar-inbox-item", unread > 0 && "ar-inbox-item-unread")}
        leading={<Avatar name={avatarName(thread, t("common.visitor"))} src={thread.visitor?.avatar_url} />}
        title={
          <>
            {name}
            {thread.is_favorite && <Star className="ar-inbox-star" aria-label={t("filters.favorites")} />}
          </>
        }
        meta={smartTime(thread.last_message_at || thread.created_at, t)}
        preview={thread.match ? <MatchSnippet match={thread.match} /> : (
          <>
            {previewTitle(thread.title, name, preview) && <span className="ar-inbox-item-title">{thread.title}: </span>}
            {preview || t("conversations.noMessagesYet")}
          </>
        )}
        status={
          <span className="ar-inbox-item-foot">
            {left
              ? <Tag tone="mute" className="ar-inbox-left">{t(`inboxPage.visitorLeft.${left.reason}`)}</Tag>
              : <Status tone={status.tone}>{status.label}</Status>}
            <RowTarget threadId={thread.id} />
            <RowTags threadId={thread.id} tags={thread.tags} />
            {unread > 0 && (
              <span className="ar-inbox-unread" aria-label={`${t("conversations.unreadMessages")}: ${unread}`}>
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </span>
        }
      />
    </li>
  );
});

/**
 * Re-render once a minute, on the minute, so the rows' relative times
 * ("14:02", "ieri") follow the clock now that a quiet poll keeps their thread
 * objects. One timer for every row: they all subscribe to it.
 */
const minuteListeners = new Set<() => void>();
let minuteTimer: number | null = null;
function scheduleMinute() {
  minuteTimer = window.setTimeout(() => {
    minuteTimer = null;
    for (const listener of [...minuteListeners]) listener();
    if (minuteListeners.size) scheduleMinute();
  }, 60_000 - (Date.now() % 60_000) + 50);
}
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    minuteListeners.add(listener);
    if (minuteTimer === null) scheduleMinute();
    return () => {
      minuteListeners.delete(listener);
      if (!minuteListeners.size && minuteTimer !== null) {
        window.clearTimeout(minuteTimer);
        minuteTimer = null;
      }
    };
  }, []);
}

/** The pause in typing before the box's text reaches the inbox (and filters the list). */
export const SEARCH_INPUT_DELAY_MS = 150;

/**
 * The search box's text, kept here so a keystroke renders only the box: the
 * inbox hears of it after a short pause, and at once when the box is emptied.
 * A value set from outside (`value` changing to something this box did not
 * send) replaces the text.
 */
function useSearchDraft(value: string, onChange: (q: string) => void, delay = SEARCH_INPUT_DELAY_MS) {
  const [draft, setDraft] = useState(value);
  const sent = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (draft === sent.current) return;
    const send = () => {
      sent.current = draft;
      onChangeRef.current(draft);
    };
    if (!searchTerm(draft)) {
      send();
      return;
    }
    const timer = window.setTimeout(send, delay);
    return () => window.clearTimeout(timer);
  }, [draft, delay]);

  return [draft, setDraft] as const;
}

/** Initials from the name or the address; a lone "V" for anonymous visitors. */
export function avatarName(thread: ChatThread, visitorWord: string): string {
  return personName(thread.visitor?.display_name) || personName(thread.visitor_name) || visitorEmail(thread) || visitorWord.charAt(0);
}

function EmptyList({ filter, search, operator = null, caseOwner = null, tag = null, bot, elsewhere = 0, onShowAll }: {
  filter: ConversationFilter;
  search: string;
  /** The case-owner filter the list is narrowed to. */
  caseOwner?: CaseOwnerFilter | null;
  /** The team member the list is narrowed to. */
  operator?: string | null;
  /** The tag the list is narrowed to. */
  tag?: string | null;
  bot: string;
  /** Search matches in the other tabs. */
  elsewhere?: number;
  onShowAll?: () => void;
}) {
  const { t } = useApp();
  const showAll = elsewhere > 0 && onShowAll ? (
    <Button variant="secondary" size="sm" onClick={onShowAll}>
      {tf(t, elsewhere === 1 ? "inboxPage.empty.searchElsewhereOne" : "inboxPage.empty.searchElsewhere", { n: elsewhere })}
    </Button>
  ) : undefined;
  if (caseOwner && !search && !operator) {
    return (
      <Empty
        icon={MessageSquare}
        title={t(caseOwner === "me" ? "inboxPage.case.empty.meTitle" : "inboxPage.case.empty.noneTitle")}
        description={t("inboxPage.case.empty.body")}
        action={showAll}
      />
    );
  }
  if (tag && !search && !operator) {
    return (
      <Empty
        icon={MessageSquare}
        title={tf(t, "inboxPage.tags.emptyTitle", { name: tag })}
        description={t("inboxPage.tags.emptyBody")}
        action={showAll}
      />
    );
  }
  if (operator && !search) {
    return (
      <Empty
        icon={MessageSquare}
        title={tf(t, "inboxPage.empty.operatorTitle", { name: operator })}
        description={tf(t, "inboxPage.empty.operatorBody", { name: operator })}
        action={showAll}
      />
    );
  }
  if (search) {
    return (
      <Empty
        icon={Search}
        title={tf(t, "inboxPage.empty.searchTitle", { q: search })}
        description={t("inboxPage.empty.searchBody")}
        action={showAll}
      />
    );
  }
  if (filter === "attention") {
    return <Empty icon={MessageSquare} title={t("inboxPage.empty.attentionTitle")} description={tf(t, "inboxPage.empty.attentionBody", { bot })} />;
  }
  if (filter === "ai") {
    return <Empty icon={MessageSquare} title={t("inboxPage.empty.handledTitle")} description={tf(t, "inboxPage.empty.handledBody", { bot })} />;
  }
  if (filter === "spam" || filter === "pitch") {
    return <Empty icon={MessageSquare} title={t(`inboxPage.empty.${filter}Title`)} description={t(`inboxPage.empty.${filter}Body`)} action={showAll} />;
  }
  if (filter !== "all") {
    return <Empty icon={MessageSquare} title={t("inboxPage.empty.filteredTitle")} description={t("inboxPage.empty.filteredBody")} />;
  }
  return <Empty icon={MessageSquare} title={t("inboxPage.empty.noneTitle")} description={t("inboxPage.empty.noneBody")} />;
}
