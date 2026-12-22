/**
 * Le persone, the left column of Messaggi: the people who wrote, grouped by
 * what they need (waiting for someone, known customers, unnamed visitors),
 * with the three views, the search, Altri filtri and a select mode whose
 * actions say how many chats and how many people they touch.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/admin/app-context";
import { cn } from "@/admin/lib/utils";
import { formatNumber } from "@/admin/lib/format";
import { Avatar, Empty, IconButton, ListItem, SearchField, Segmented, Tag } from "@/admin/components/shared/kit";
import { toast } from "sonner";
import { downloadFile } from "@/admin/components/conversions/exports";
import { toZonedDateKey } from "@/admin/lib/datetime";
import { errorText } from "@/admin/lib/api";
import { peopleCsv } from "./people-export";
import { BulkBar, BulkButton, RowCheck, bulkError, bulkToast, postBulk } from "@/admin/components/shared/bulk-select";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { openInboxToolsManager, useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { searchTerm } from "@/admin/hooks/use-conversations";
import type { PeopleFilters } from "@/admin/hooks/use-people";
import { MatchSnippet, RowTags } from "@/admin/components/conversations/inbox-tools";
import { RowTarget } from "@/admin/components/team/case-targets";
import { useTeamTargetsPoll } from "@/admin/hooks/use-team";
import { CaseOwnershipUpsell } from "@/admin/components/conversations/case-panel";
import { tf, useBotName } from "@/admin/components/conversations/inbox-format";
import { Check, CheckCheck, Download, Loader2, Lock, Trash2, Unlock, Users, X } from "@/components/icons";
import { groupPeople, personLabel, personStateLine, type PeopleCounts, type PeopleView, type PersonSummary } from "./people-model";
import "@/admin/components/conversations/inbox.css";
import "./people.css";

const VIEWS: PeopleView[] = ["attention", "ai", "all"];
/** A keystroke reaches the list after this pause (at once when the box is emptied). */
export const PEOPLE_SEARCH_DELAY_MS = 300;

export interface PeopleListProps {
  items: PersonSummary[];
  counts: PeopleCounts | null;
  total: number;
  loading: boolean;
  view: PeopleView;
  onViewChange: (view: PeopleView) => void;
  search: string;
  onSearchChange: (q: string) => void;
  filters: PeopleFilters;
  onFiltersChange: (filters: PeopleFilters) => void;
  /** The open person's id. */
  selected: string | null;
  onSelect: (personId: string) => void;
  /** A bulk action changed something: the list and the open person are read again. */
  onBulkDone: () => void;
  operators?: { id: number; name: string }[];
  /** Business: "I miei" / "Non assegnati" cases. */
  caseOwnership?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  error?: string | null;
  onRetry?: () => void;
  /** The clock the state lines read ("Aspetta da 12 min"); now by default. */
  now?: Date;
}

/** `filters` without one key (a chip's X, a box unticked). */
function without(filters: PeopleFilters, key: keyof PeopleFilters): PeopleFilters {
  const next = { ...filters };
  delete next[key];
  return next;
}

export function PeopleList({
  items, counts, total, loading, view, onViewChange, search, onSearchChange, filters, onFiltersChange,
  selected, onSelect, onBulkDone, operators = [], caseOwnership = false, hasMore, loadingMore, onLoadMore,
  error, onRetry, now,
}: PeopleListProps) {
  const { t, isAdmin, isWpAdmin } = useApp();
  // Business: the targets the rows' clocks (and the open case's chips) read.
  useTeamTargetsPoll();
  const bot = useBotName();
  const clock = now ?? new Date();
  const [draft, setDraft] = useSearchDraft(search, onSearchChange);
  const [ownerUpsell, setOwnerUpsell] = useState(false);
  const { state: inboxTools } = useInboxTools();
  const siteTags = inboxTools?.available ? inboxTools.tags : [];
  const term = searchTerm(search);
  const groups = useMemo(() => groupPeople(items), [items]);
  // A person opened from a link (or a click) is shown in the list: scrolled to once when the selection
  // changes or their row first arrives, never on a poll, so the list does not jump while someone reads it.
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedShown = !!selected && items.some((p) => p.person_id === selected);
  useEffect(() => {
    if (!selectedShown) return;
    scrollRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selected, selectedShown]);

  /* ----- Select mode ----- */
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  // A person who left the list (a filter, a poll) is no longer picked.
  const people = useMemo(() => items.filter((p) => picked.has(p.person_id)), [items, picked]);
  const threadIds = people.flatMap((p) => p.thread_ids);
  const visitorIds = people.flatMap((p) => p.visitor_ids);
  // Blocca for the people not blocked yet, Sblocca for the blocked ones; mark read only when there is something unread.
  const free = people.filter((p) => !p.banned && p.visitor_ids.length > 0);
  const freeVisitorIds = free.flatMap((p) => p.visitor_ids);
  const blockedVisitorIds = people.filter((p) => p.banned).flatMap((p) => p.visitor_ids);
  const unreadThreadIds = people.some((p) => p.unread > 0) ? threadIds : [];
  const pickAll = () => setPicked(new Set(items.map((p) => p.person_id)));
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const n = (key: string, count: number) => tf(t, `peoplePage.bulk.${key}.${count === 1 ? "one" : "many"}`, { n: formatNumber(count) });
  const chats = n("chats", threadIds.length);
  const who = n("people", people.length);
  // Blocking and erasing go by the visitor's record: a chat whose visitor is gone has none, and is skipped.
  const recorded = people.filter((p) => p.visitor_ids.length > 0);
  const unrecorded = people.length - recorded.length;
  const run = (path: string, body: Record<string, unknown>, rows: number[], done: string) => async () => {
    setBusy(true);
    try {
      const result = await postBulk(path, body, { field: "ids", rows });
      bulkToast(t, result, (count) => tf(t, done, { n: count }));
      stopSelecting();
      onBulkDone();
    } catch (err) {
      bulkError(t, err);
    } finally {
      setBusy(false);
    }
  };
  const ask = (key: "resolve" | "block" | "erase" | "delete", run: () => Promise<void>, destructive = true) => {
    const byRecord = key === "block" || key === "erase";
    const touched = key === "block" ? n("people", free.length) : key === "erase" ? n("people", recorded.length) : who;
    const body = t(`peoplePage.bulk.${key}Body`);
    setConfirm({
      title: tf(t, `peoplePage.bulk.${key}Title`, { chats, people: touched }),
      description: byRecord && unrecorded > 0 ? `${body} ${n("noRecord", unrecorded)}` : body,
      confirmLabel: tf(t, `peoplePage.bulk.${key}Confirm`, { chats, people: touched }),
      failed: t("bulk.failed"),
      destructive,
      run,
    });
  };

  /* ----- Export (what Contatti's "Esporta" was: the people shown, as CSV) ----- */
  const [exporting, setExporting] = useState(false);
  const exportList = async () => {
    setExporting(true);
    try {
      const out = await peopleCsv(view, term, filters, t);
      downloadFile(out.csv, `contatti-${toZonedDateKey()}.csv`, "text/csv;charset=utf-8");
      if (out.capped) {
        toast.warning(tf(t, "conversions.exportCapped", { count: formatNumber(out.count), total: formatNumber(out.total) }));
      } else {
        toast.success(tf(t, out.count === 1 ? "inboxPage.contacts.exportDoneOne" : "inboxPage.contacts.exportDone", { n: out.count }));
      }
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.contacts.exportFailed")));
    } finally {
      setExporting(false);
    }
  };

  /* ----- Filters ----- */
  const operatorName = filters.operatorId !== undefined ? operators.find((o) => o.id === filters.operatorId)?.name || `#${filters.operatorId}` : null;
  const tagName = filters.tagId !== undefined ? siteTags.find((tag) => tag.id === filters.tagId)?.name || `#${filters.tagId}` : null;
  const chips: { key: keyof PeopleFilters; label: string }[] = [
    ...(filters.unread ? [{ key: "unread" as const, label: t("peoplePage.filters.unread") }] : []),
    ...(filters.favorites ? [{ key: "favorites" as const, label: t("peoplePage.filters.favorites") }] : []),
    ...(filters.banned ? [{ key: "banned" as const, label: t("peoplePage.filters.banned") }] : []),
    ...(filters.spam ? [{ key: "spam" as const, label: t(`peoplePage.filters.${filters.spam}`) }] : []),
    ...(tagName ? [{ key: "tagId" as const, label: tf(t, "peoplePage.filters.tagChip", { name: tagName }) }] : []),
    ...(filters.caseOwner ? [{ key: "caseOwner" as const, label: t(filters.caseOwner === "me" ? "inboxPage.case.filters.chipMe" : "inboxPage.case.filters.chipNone") }] : []),
    ...(operatorName ? [{ key: "operatorId" as const, label: tf(t, "peoplePage.filters.operatorChip", { name: operatorName }) }] : []),
  ];
  const set = <K extends keyof PeopleFilters>(key: K, value: PeopleFilters[K] | undefined | null) =>
    onFiltersChange(value === undefined || value === null || value === false ? without(filters, key) : { ...filters, [key]: value });

  const label = (v: PeopleView) => tf(t, `inboxPage.filters.${v}`, { bot });
  const empty = term
    ? tf(t, "peoplePage.empty.search", { term })
    : chips.length
      ? t("peoplePage.empty.filtered")
      : tf(t, `peoplePage.empty.${view}`, { bot });

  return (
    <div className="ar-inbox-list-body ar-people-list">
      <div className="ar-inbox-list-head">
        <h1>{t("peoplePage.list.title")}</h1>
        {items.length > 0 && (
          <div className="ar-people-head-actions">
            {!selecting && (
              <IconButton icon={exporting ? Loader2 : Download} className={exporting ? "[&>svg]:animate-spin" : undefined} label={t("peoplePage.list.export")} aria-busy={exporting || undefined} disabled={exporting} onClick={() => void exportList()} />
            )}
            {selecting && people.length < items.length && (
              <Button variant="ghost" size="sm" onClick={pickAll}>{t("peoplePage.bulk.selectAll")}</Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
              {selecting ? t("peoplePage.bulk.cancel") : t("peoplePage.list.select")}
            </Button>
          </div>
        )}
      </div>

      <div className="ar-inbox-list-tools">
        <Segmented
          size="sm"
          className="ar-people-views"
          aria-label={t("peoplePage.list.views")}
          value={view}
          onValueChange={onViewChange}
          options={VIEWS.map((v) => ({ value: v, label: label(v), count: counts ? formatNumber(counts[v]) : undefined }))}
        />
        <SearchField value={draft} onChange={setDraft} placeholder={t("peoplePage.list.search")} className="ar-inbox-search" />
        <div className="ar-people-filter-row">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="ar-people-filter-btn">
                <ListFilter aria-hidden="true" />
                {t("peoplePage.list.moreFilters")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {/* The on/off filters had no header and no mark when off: one could not tell what they were. */}
              <DropdownMenuLabel>{t("peoplePage.filters.showOnly")}</DropdownMenuLabel>
              <DropdownMenuCheckboxItem checked={!!filters.unread} onCheckedChange={(on) => set("unread", on ? true : null)}>
                {t("peoplePage.filters.unread")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem checked={!!filters.favorites} onCheckedChange={(on) => set("favorites", on ? true : null)}>
                {t("peoplePage.filters.favorites")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem checked={!!filters.banned} onCheckedChange={(on) => set("banned", on ? true : null)}>
                {t("peoplePage.filters.banned")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t("peoplePage.filters.spamLabel")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={filters.spam ?? ""} onValueChange={(v) => set("spam", v === "spam" || v === "pitch" ? v : null)}>
                <DropdownMenuRadioItem value="">{t("peoplePage.filters.spamNone")}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="spam">{t("peoplePage.filters.spam")}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="pitch">{t("peoplePage.filters.pitch")}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              {(operators.length > 0 || operatorName) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t("peoplePage.filters.operator")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={filters.operatorId === undefined ? "" : String(filters.operatorId)} onValueChange={(v) => set("operatorId", v ? Number(v) : null)}>
                    <DropdownMenuRadioItem value="">{t("peoplePage.filters.operatorAll")}</DropdownMenuRadioItem>
                    {operators.map((o) => <DropdownMenuRadioItem key={o.id} value={String(o.id)}>{o.name}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t("inboxPage.case.filters.label")}</DropdownMenuLabel>
              {caseOwnership ? (
                <DropdownMenuRadioGroup value={filters.caseOwner ?? ""} onValueChange={(v) => set("caseOwner", v === "me" || v === "none" ? v : null)}>
                  <DropdownMenuRadioItem value="">{t("inboxPage.case.filters.all")}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="me">{t("inboxPage.case.filters.me")}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="none">{t("inboxPage.case.filters.none")}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              ) : (
                <DropdownMenuItem onClick={() => setOwnerUpsell(true)}>
                  <Lock aria-hidden="true" />
                  {t("inboxPage.case.filters.plan")}
                </DropdownMenuItem>
              )}
              {(siteTags.length > 0 || tagName) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t("peoplePage.filters.tag")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup className="ar-filter-tags" value={filters.tagId === undefined ? "" : String(filters.tagId)} onValueChange={(v) => set("tagId", v ? Number(v) : null)}>
                    <DropdownMenuRadioItem value="">{t("peoplePage.filters.tagAll")}</DropdownMenuRadioItem>
                    {siteTags.map((tag) => <DropdownMenuRadioItem key={tag.id} value={String(tag.id)}>{tag.name}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                  {inboxTools?.can_manage && (
                    <DropdownMenuItem onClick={() => openInboxToolsManager("tags")}>{t("inboxPage.tags.manage")}</DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="ar-inbox-chip ark-focus"
              onClick={() => onFiltersChange(without(filters, chip.key))}
              aria-label={tf(t, "peoplePage.filters.clear", { label: chip.label })}
            >
              {chip.label}
              <X aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      <div ref={scrollRef} className="ar-inbox-scroll" aria-busy={loading || undefined}>
        {ownerUpsell && !caseOwnership && (
          // The plan's button under the sentence, so the X has the corner to itself at any width.
          <div className="relative [&_.ark-lock-body]:!basis-full [&_.ark-lock-text]:!pr-7">
            <CaseOwnershipUpsell testId="case-filter-plan-note" />
            <IconButton icon={X} size="sm" label={t("common.close")} className="absolute right-3 top-2" onClick={() => setOwnerUpsell(false)} />
          </div>
        )}
        {error && (
          <div role="alert" className="ar-inbox-alert ar-inbox-list-alert">
            <span>{error}</span>
            {onRetry && <Button variant="secondary" size="sm" onClick={onRetry} disabled={loading}>{t("inboxPage.list.retry")}</Button>}
          </div>
        )}
        {loading && items.length === 0 ? (
          <div className="ar-inbox-skeleton" role="status" aria-label={t("peoplePage.list.loading")}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="ar-inbox-skel-row">
                <span className="ar-skel ar-skel-av" />
                <span className="ar-skel-lines">
                  <span className="ar-skel" style={{ width: `${50 + ((i * 13) % 30)}%` }} />
                  <span className="ar-skel" style={{ width: `${35 + ((i * 7) % 25)}%` }} />
                </span>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          error ? null : <Empty icon={Users} title={empty} className="ar-people-empty" />
        ) : (
          groups.map((group) => (
            <section key={group.key} className="ar-people-group" aria-labelledby={`ar-people-g-${group.key}`}>
              <h3 id={`ar-people-g-${group.key}`}>{t(`peoplePage.groups.${group.key}`)}</h3>
              <ul className="ar-inbox-items" data-bulk-selecting={selecting ? "" : undefined}>
                {group.items.map((p) => {
                  const name = personLabel(p, t);
                  return (
                    <li key={p.person_id} className="ar-people-row">
                      {selecting && (
                        <RowCheck
                          className="ar-people-check"
                          checked={picked.has(p.person_id)}
                          onToggle={() => toggle(p.person_id)}
                          label={tf(t, "peoplePage.list.selectPerson", { name })}
                        />
                      )}
                      <ListItem
                        className={cn("ar-people-item", p.unread > 0 && "ar-inbox-item-unread")}
                        active={!selecting && selected === p.person_id}
                        onClick={() => (selecting ? toggle(p.person_id) : onSelect(p.person_id))}
                        leading={<Avatar name={name} size="m" />}
                        title={name}
                        meta={p.unread > 0 ? (
                          <span className="ar-inbox-unread" aria-label={tf(t, p.unread === 1 ? "peoplePage.list.unreadOne" : "peoplePage.list.unread", { n: p.unread })}>
                            {formatNumber(p.unread)}
                          </span>
                        ) : undefined}
                        preview={term && p.match ? <MatchSnippet match={p.match as never} /> : personStateLine(p, clock, t)}
                        // One line under the preview, gone when the person has none of these.
                        status={
                          <span className="ar-people-tag flex min-w-0 items-center gap-2 empty:hidden">
                            {p.banned && <Tag tone="red">{t("peoplePage.list.banned")}</Tag>}
                            <RowTarget threadIds={p.thread_ids} />
                            {/* A tag just set in the open chat shows at once only when that chat is all they have. */}
                            <RowTags threadId={p.thread_ids.length === 1 ? p.thread_ids[0] : 0} tags={p.tags} />
                          </span>
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {hasMore && onLoadMore && items.length > 0 && (
          <div className="ar-inbox-more">
            <Button variant="ghost" size="sm" onClick={onLoadMore} disabled={loadingMore}>
              {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {tf(t, "peoplePage.list.loadMore", { n: formatNumber(Math.max(0, total - items.length)) })}
            </Button>
          </div>
        )}
        <BulkBar
          className="ar-bulk-compact"
          visible={selecting && people.length > 0}
          busy={busy}
          many
          countText={n("selected", people.length)}
          onClear={stopSelecting}
          clearLabel={t("peoplePage.bulk.cancel")}
          actions={
            <>
              <BulkButton disabled={busy || !threadIds.length} onClick={() => ask("resolve", run("/chat-threads/bulk", { action: "close" }, threadIds, "peoplePage.bulk.resolved"), false)}
                icon={<Check aria-hidden="true" />} label={t("peoplePage.bulk.resolve")} />
              {unreadThreadIds.length > 0 && (
                <BulkButton disabled={busy} onClick={() => void run("/chat-threads/bulk", { action: "read" }, unreadThreadIds, "peoplePage.bulk.readDone")()}
                  icon={<CheckCheck aria-hidden="true" />} label={t("peoplePage.bulk.read")} />
              )}
              {freeVisitorIds.length > 0 && (
                <BulkButton disabled={busy} onClick={() => ask("block", run("/visitors/bulk", { action: "ban" }, freeVisitorIds, "peoplePage.bulk.blocked"))}
                  icon={<Lock aria-hidden="true" />} label={t("peoplePage.bulk.block")} />
              )}
              {blockedVisitorIds.length > 0 && (
                <BulkButton disabled={busy} onClick={() => void run("/visitors/bulk", { action: "unban" }, blockedVisitorIds, "peoplePage.bulk.unblocked")()}
                  icon={<Unlock aria-hidden="true" />} label={t("peoplePage.bulk.unblock")} />
              )}
              {/* Erasure is the WordPress administrators' (the visitor's right to be forgotten), deleting chats the site admins'. */}
              {isWpAdmin && visitorIds.length > 0 && (
                <BulkButton danger disabled={busy} onClick={() => ask("erase", run("/gdpr/visitors/bulk-erase", {}, visitorIds, "peoplePage.bulk.erased"))}
                  icon={<Trash2 aria-hidden="true" />} label={t("peoplePage.bulk.erase")} />
              )}
              {isAdmin && (
                <BulkButton danger disabled={busy || !threadIds.length} onClick={() => ask("delete", run("/chat-threads/bulk", { action: "delete" }, threadIds, "peoplePage.bulk.deleted"))}
                  icon={<Trash2 aria-hidden="true" />} label={t("peoplePage.bulk.delete")} />
              )}
            </>
          }
        />
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}

/**
 * The search box's text, kept here so a keystroke renders only the box: the
 * list hears of it after a short pause, and at once when the box is emptied.
 * A value set from outside replaces the text.
 */
function useSearchDraft(value: string, onChange: (q: string) => void, delay = PEOPLE_SEARCH_DELAY_MS) {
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

