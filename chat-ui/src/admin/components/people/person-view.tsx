/**
 * Le persone, the right side of Messaggi: one person. The head says who they
 * are (name, address, phone, one line of facts, the open chat's tags); below,
 * every chat and what came of it as one timeline, with one chat open whole
 * (ConversationDetail, embedded: its own head keeps Prendi in carico, Ridai,
 * Risolvi and its menu). The open chat is driven by useConversations:
 * transcript, poll, replies and status changes are the inbox's own. What was
 * typed and not sent waits in composerMemory while another chat is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/app-context";
import { Button } from "@/components/ui/button";
import { Empty, IconButton, Tag } from "@/admin/components/shared/kit";
import { ConversationDetail } from "@/admin/components/conversations/conversation-detail";
import { composerMemory } from "@/admin/components/conversations/composer-memory";
import { tf } from "@/admin/components/conversations/inbox-format";
import { useConversations, type ChatThread, type ThreadUpdate } from "@/admin/hooks/use-conversations";
import { usePerson } from "@/admin/hooks/use-people";
import { ArrowLeft, Users } from "@/components/icons";
import { chatsOf, personFacts, personLabel, type PersonSummary } from "./people-model";
import { PersonChats } from "./person-chats";
import { PersonMenu } from "./person-actions";
import { OrderPanel } from "@/admin/components/conversations/order-panel";
import type { ChatMessage } from "@/admin/hooks/use-conversations";

/** One empty transcript, so the chat's and the order panel's memos hold while a chat loads. */
const NO_MESSAGES: ChatMessage[] = [];
import "./people.css";

export interface PersonViewProps {
  personId: string;
  /** The chat to open (a deep link, a list row's waiting chat); the person's open one by default. */
  expandThreadId?: number | null;
  /** The chat drawn whole, whenever it changes (a click, the person's open chat on arrival): the page keeps it in the address. */
  onThreadChange?: (threadId: number) => void;
  /** The person as the API names them (a "t<chat>" or a later visitor's id resolves to the person's own id). */
  onResolved?: (person: PersonSummary) => void;
  /** Phones: back to the list. */
  onBack?: () => void;
  /** The person is gone (erased, every chat deleted): the page closes them. */
  onGone?: () => void;
  /** Something of the person changed (a status, a block): the list is read again. */
  onChanged?: () => void;
}

export function PersonView({ personId, expandThreadId = null, onThreadChange, onResolved, onBack, onGone, onChanged }: PersonViewProps) {
  const { t, isAdmin } = useApp();
  const { detail, loading, error, gone, refresh } = usePerson(personId);
  const chats = useConversations();
  const { selectThread, selectedThreadId } = chats;
  const [picked, setPicked] = useState<number | null>(expandThreadId);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => { setPicked(expandThreadId); }, [personId, expandThreadId]);

  // The chat drawn whole: the one asked for while it is the person's, else their open one.
  const openId = detail
    ? (picked !== null && detail.threads.some((thread) => thread.id === picked) ? picked : detail.person.open_thread_id)
    : picked;
  // Once resolved, the open chat stays the one drawn until the owner opens another (or it goes): a poll that
  // makes another chat the person's open one never swaps it from under a reply being written.
  useEffect(() => {
    if (detail && openId !== null && picked !== openId) setPicked(openId);
  }, [detail, openId, picked]);
  // Asked for once per chat: a transcript that would not load (deleted, offline) clears the selection, and
  // asking again on that would loop requests and toasts. The pane then offers "Riprova" (loadFailed).
  const asked = useRef<number | null>(null);
  useEffect(() => { asked.current = null; }, [personId]);
  useEffect(() => {
    if (openId === null || openId === asked.current) return;
    asked.current = openId;
    if (openId !== selectedThreadId) selectThread(openId);
  }, [openId, selectedThreadId, selectThread]);
  useEffect(() => {
    if (gone) onGone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  const open = useCallback((threadId: number) => setPicked(threadId), []);
  useEffect(() => {
    if (openId !== null) onThreadChange?.(openId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  const resolvedId = detail?.person.person_id;
  useEffect(() => {
    if (detail) onResolved?.(detail.person);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedId, detail?.person.spam_label]);

  const changed = useCallback(() => {
    void refresh();
    onChanged?.();
  }, [refresh, onChanged]);

  const onUpdateThread = useCallback(async (threadId: number, updates: ThreadUpdate) => {
    const saved = await chats.updateThread(threadId, updates);
    changed();
    return saved;
  }, [chats.updateThread, changed]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSendReply = useCallback(async (...args: Parameters<typeof chats.sendReply>) => {
    const saved = await chats.sendReply(...args);
    changed();
    return saved;
  }, [chats.sendReply, changed]); // eslint-disable-line react-hooks/exhaustive-deps

  const onLabelSpam = useCallback(async (threadId: number, label: "spam" | "pitch" | null) => {
    await chats.labelSpam(threadId, label);
    changed();
  }, [chats.labelSpam, changed]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDeleteThread = useCallback(async (threadId: number) => {
    // Not deleted (the toast said why): the person and the chat stay as they are.
    if (!(await chats.deleteThread(threadId))) return;
    composerMemory.forget(threadId);
    // The person's last chat: nothing of them is left to show.
    if (detail && detail.threads.every((thread) => thread.id === threadId)) onGone?.();
    else changed();
  }, [chats.deleteThread, detail, onGone, changed]); // eslint-disable-line react-hooks/exhaustive-deps

  const threads = useMemo(() => (detail ? chatsOf(detail) : []), [detail]);

  // Phones hide the list while a person is open: the way back is there before (and without) their data too.
  const back = onBack && <IconButton icon={ArrowLeft} label={t("peoplePage.person.back")} onClick={onBack} className="ar-person-back" />;

  if (!detail) {
    return (
      <div className="ar-person">
        {back && <div className="ar-person-head">{back}</div>}
        {loading ? (
          <div className="ar-person-loading" role="status" aria-label={t("peoplePage.person.loading")}>
            <span className="ar-skel" style={{ width: "38%" }} />
            <span className="ar-skel" style={{ width: "26%" }} />
            <span className="ar-skel" style={{ width: "62%" }} />
            <span className="ar-skel ar-person-loading-chat" />
          </div>
        ) : (
          <div className="ar-person-empty">
            <Empty
              icon={Users}
              title={error ? t("peoplePage.person.loadFailed") : t("peoplePage.person.gone")}
              action={error ? <Button variant="secondary" size="sm" onClick={() => void refresh()}>{t("inboxPage.list.retry")}</Button> : undefined}
            />
          </div>
        )}
      </div>
    );
  }

  const { person } = detail;
  const name = personLabel(person, t);
  const live = (thread: ChatThread) => (chats.selectedThread?.id === thread.id ? chats.selectedThread : thread);
  const mine = (thread: ChatThread) => chats.messagesThreadId === thread.id;
  // The open chat's transcript would not load: the selection is empty and the hook holds the error.
  const loadFailed = selectedThreadId === null && !!chats.error;

  return (
    <div className="ar-person">
      <header className="ar-person-head">
        {back}
        <div className="ar-person-who">
          <div className="ar-person-name">
            <h2>{name}</h2>
            {person.banned && <Tag tone="red">{t("peoplePage.list.banned")}</Tag>}
          </div>
          {(person.email || person.unverified_email || detail.phone) && (
            <p className="ar-person-contact">
              {person.email
                ? <span>{person.email}</span>
                : person.unverified_email && <span className="ar-person-claim">{tf(t, "peoplePage.person.claim", { email: person.unverified_email })}</span>}
              {detail.phone && <span>{detail.phone}</span>}
            </p>
          )}
          <p className="ar-person-facts">{personFacts(detail, new Date(), t)}</p>
          {/* The open chat's tags, summary, rating and targets (ConversationDetail's details, portalled here). */}
          <div ref={setSlot} className="ar-person-details" />
        </div>
        <div className="ar-person-actions">
          <PersonMenu detail={detail} onChanged={changed} onErased={() => onGone?.()} />
        </div>
      </header>

      <PersonChats
        chats={threads}
        openId={openId}
        onOpen={open}
        renderOpen={(thread) => (
          <ConversationDetail
            key={thread.id}
            embedded
            thread={live(thread)}
            messages={mine(thread) ? chats.messages : NO_MESSAGES}
            loading={chats.loadingMessages || !mine(thread)}
            sending={chats.sending}
            error={chats.error}
            onRetryLoad={loadFailed ? () => selectThread(thread.id) : undefined}
            onSendReply={onSendReply}
            onUpdateThread={onUpdateThread}
            updating={chats.updating[thread.id] ?? null}
            onDeleteThread={isAdmin ? onDeleteThread : undefined}
            onGenerateTitle={chats.generateTitle}
            onToggleFavorite={chats.toggleFavorite}
            onLabelSpam={onLabelSpam}
            detailsSlot={slot}
            memory={composerMemory}
          />
        )}
        renderAfter={(thread) => <OrderPanel threadId={thread.id} messages={mine(thread) ? chats.messages : NO_MESSAGES} />}
      />
    </div>
  );
}
