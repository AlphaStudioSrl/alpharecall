import { memo, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useId, Fragment } from "react";
import { createPortal } from "react-dom";
import { AttachmentDraftList, AttachmentPicker, useAttachmentDraft } from "@/components/chat/attachments";
import { wpAttachmentClient, type ChatAttachment } from "@/lib/chat-attachments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/admin/app-context";
import { cn } from "@/admin/lib/utils";
import { isSendShortcut, sendShortcutLabel } from "@/admin/lib/platform";
import { CaseTeamRow } from "@/admin/components/team/case-targets";
import { formatTime, toZonedDateKey, parseApiDate } from "@/admin/lib/datetime";
import { localizedId } from "@/admin/lib/config";
import { IconButton, Segmented, SelectPill, Tag } from "@/admin/components/shared/kit";
import { useSupportProfiles } from "@/admin/hooks/use-support-profiles";
import { useAgentProfile } from "@/admin/hooks/use-agent-profile";
import { isAiOwned, isClosed as threadClosed, needsPerson, threadUpdateKey, type ChatThread, type ChatMessage, type ThreadUpdate } from "@/admin/hooks/use-conversations";
import {
  MessageSquare,
  Loader2,
  MoreHorizontal,
  Pencil,
  Check,
  X,
  Trash2,
  Lock,
  Unlock,
  Sparkles,
  Star,
  ShieldAlert,
  Megaphone,
  ArrowUp,
  Bot,
  Download,
  FileText,
  Headset,
  AlertTriangle,
  Mail,
  Users,
  ChevronDown,
} from "@/components/icons";
import { MessageBubble } from "./message-bubble";
import { useCase } from "@/admin/hooks/use-case";
import { SpamLine } from "./spam-line";
import { CaseLine, CaseMailState, CaseNoteBlock, CaseNoteForm, CaseOwnershipUpsell, caseOwnerPeople } from "./case-panel";
import { caseView, replyTarget, type CaseExtra, type ReplyVia } from "./case-model";
import type { ComposerMemory } from "./composer-memory";
import { useCopilot } from "@/admin/hooks/use-copilot";
import { replyIsTranslated, shownMessage, type Suggestion } from "./copilot-model";
import { useInboxTools, useThreadTools } from "@/admin/hooks/use-inbox-tools";
import { CsatLine, ThreadTags, useSavedReplyPicker } from "./inbox-tools";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { CopilotBar, CopilotCapNote, CopilotMessageNote, CopilotSummaryBlock, CopilotUpsell, SuggestionCard, TranslationPreview, type ReplyPreviewState } from "./copilot";
import { dayLabel, elapsed, isEscalation, tf, threadStatus, transcript, unansweredMessage, useBotName, visitorEmail, visitorName, waitingSince } from "./inbox-format";

interface ConversationDetailProps {
  thread: ChatThread;
  messages: ChatMessage[];
  loading: boolean;
  sending: boolean;
  onSendReply: (
    content: string,
    profileInfo?: { profile_id?: number; profile_name?: string; profile_avatar?: string },
    attachmentIds?: string[],
    attachmentFiles?: ChatAttachment[],
    via?: ReplyVia,
    /** The server's message, when the reply was saved: the copilot keeps the staff's wording next to it. */
  ) => Promise<ChatMessage | void>;
  /** Resolves false when nothing was saved (another change was pending, or it failed). */
  onUpdateThread?: (threadId: number, updates: ThreadUpdate) => Promise<boolean | void>;
  onDeleteThread?: (threadId: number) => Promise<void>;
  onGenerateTitle?: (threadId: number) => Promise<void>;
  onToggleFavorite?: (threadId: number, favorite: boolean) => Promise<void>;
  /** "Segna come spam" / "Segna come proposta" / "Non è spam" (null). */
  onLabelSpam?: (threadId: number, label: "spam" | "pitch" | null) => Promise<void>;
  /** Error from the inbox hook, shown as an alert above the transcript. */
  error?: string | null;
  /** Set when this thread's transcript would not load: the pane shows `error` with "Riprova" in its place. */
  onRetryLoad?: () => void;
  /** The status/title change in flight for this thread (threadUpdateKey): its controls wait for it. */
  updating?: string | null;
  /**
   * Where the conversation's tags, summary, satisfaction answer and team targets are drawn: the
   * person head (Le persone, person-view.tsx). Without one (the thread on its own) they sit under the head.
   */
  detailsSlot?: HTMLElement | null;
  /**
   * Inside a person's timeline (Le persone): the person's head above already names them and
   * carries their marks, so this head names the chat (its title, else its day) and keeps only
   * the chat's own state and actions; the height is bounded so the transcript scrolls inside.
   */
  embedded?: boolean;
  /** Where unsent drafts and the "Rispondi come" pick are kept when this chat leaves the screen. */
  memory?: ComposerMemory;
}

/** The composer writes a reply to the visitor or a note for the team. */
type ComposerMode = "reply" | "note";
const NOBODY = "none";

/** The middle pane of the inbox: who, what they asked, and the operator's composer. */
/** "Rispondi come" value for answering under one's own name. */
export const REPLY_AS_SELF = "self";

/**
 * The profile an admin's reply is signed with unless they pick another: their
 * own linked profile, never the site's default one (that is another person or
 * a persona). Without a linked profile they sign as themselves.
 *
 * It is what reply_attribution signs with when no profile_id is sent, so the
 * pill and the server agree. Ids compare as numbers: wp_localize_script hands
 * the linked id over as a string ("3"), which never === 3.
 */
export function replyAsDefault<P extends { id: number | string }>(profiles: P[], linkedProfileId: number | string | null | undefined): P | undefined {
  const linked = localizedId(linkedProfileId);
  return linked > 0 ? profiles.find((p) => localizedId(p.id) === linked) : undefined;
}

/**
 * The name the server signs a profile-less reply with: public_name, which the
 * plugin computes like the proxy does (never the login or the e-mail). Empty
 * means the visitor sees "Team", so the pill must not promise a name.
 */
export function replyAsSelfName(user: { name?: string; public_name?: string } | undefined): string {
  return (user?.public_name ?? user?.name ?? "").trim();
}

/**
 * Memoised: a keystroke in the list's search box or a change elsewhere in the
 * inbox does not render the open transcript again.
 */
export const ConversationDetail = memo(ConversationDetailView);

function ConversationDetailView({
  thread,
  messages,
  loading,
  sending,
  onSendReply,
  onUpdateThread,
  onDeleteThread,
  onGenerateTitle,
  onToggleFavorite,
  onLabelSpam,
  error,
  onRetryLoad,
  updating = null,
  detailsSlot,
  embedded = false,
  memory,
}: ConversationDetailProps) {
  const { t, isAdmin, lang, currentUser, linkedProfileId } = useApp();
  // "⌘+Invio" on a Mac, "Ctrl+Invio" elsewhere: the label names the key that sends.
  const sendKeys = sendShortcutLabel(t("inboxPage.composer.enterKey"));
  const bot = useBotName();
  const attachmentClient = useMemo(() => wpAttachmentClient("operator-chat-attachments"), []);
  const attachments = useAttachmentDraft(attachmentClient, String(thread.id), lang);
  const summaryCapId = useId();
  const [kept] = useState(() => memory?.draft(thread.id));
  const [reply, setReply] = useState(kept?.reply ?? "");
  // "Nota interna" is a mode of the composer: its own text, kept while the person looks at the other mode.
  const [mode, setMode] = useState<ComposerMode>(kept?.mode ?? "reply");
  const [note, setNote] = useState(kept?.note ?? "");
  const [assignUpsell, setAssignUpsell] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isScrolledRef = useRef(true); // NEW-4: track bottom-anchored before render
  const isSendingRef = useRef(false); // NEW-3: local double-submit guard
  const { profiles } = useSupportProfiles();
  const { profile: agentProfile } = useAgentProfile();

  // Title editing state
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const titleInputRef = useRef<HTMLInputElement>(null);
  /** "Modifica titolo" was just picked: the closing menu leaves the focus to the title field. */
  const titleFromMenu = useRef(false);

  // The spam label is being changed: its buttons wait for the answer.
  const [labelling, setLabelling] = useState(false);
  const relabel = async (threadId: number, label: "spam" | "pitch" | null) => {
    if (!onLabelSpam || labelling) return;
    setLabelling(true);
    try {
      await onLabelSpam(threadId, label);
    } finally {
      setLabelling(false);
    }
  };

  // "Rispondi come": an admin signs with their own linked profile, else as
  // themselves (the server then uses their WordPress name). The other
  // profiles stay an explicit choice. Their pick holds until they change it.
  const preferredProfile = replyAsDefault(profiles, linkedProfileId);
  const [chosenProfileId, setChosenProfileId] = useState<string | null>(memory?.replyAs ?? null);
  const chooseProfile = (id: string) => {
    setChosenProfileId(id);
    if (memory) memory.replyAs = id;
  };
  // A pick kept from before may name a profile that is no longer there.
  const pickedProfileId = chosenProfileId === REPLY_AS_SELF || profiles.some((p) => String(p.id) === chosenProfileId) ? chosenProfileId : null;
  const selectedProfileId = pickedProfileId ?? (preferredProfile ? String(preferredProfile.id) : REPLY_AS_SELF);
  // With a linked profile, "as myself" would still be signed with it (the
  // proxy falls back to the link), so that option is not offered.
  const ownProfile = preferredProfile !== undefined;

  // NEW-1 + NEW-2: Reset reply and title-edit state when thread changes
  const prevThreadId = useRef(thread.id);
  useEffect(() => {
    if (thread.id !== prevThreadId.current) {
      prevThreadId.current = thread.id;
      const draft = memory?.draft(thread.id);
      setReply(draft?.reply ?? "");
      setMode(draft?.mode ?? "reply");
      setNote(draft?.note ?? "");
      setViaChoice(draft?.via ?? null);
      setAssignUpsell(false);
      setEditingTitle(false);
      setTitleDraft("");
      isScrolledRef.current = true; // scroll to bottom on thread switch
    }
  }, [thread.id, memory]);

  // NEW-4 fix: Capture anchored state before DOM updates via scroll listener
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const handler = () => {
      const threshold = 150;
      isScrolledRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
    };
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [thread.id]);

  // Auto-scroll only when user was at bottom (or first load). Before paint:
  // an opened chat shows its last message at once, never its top then a jump.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isScrolledRef.current || messages.length <= 1) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  // Content that grows after that (an attachment preview, the "unanswered"
  // note), or a box that shrinks because the composer grew (the case's modes,
  // the translation note, a card), keeps the bottom in view while the reader is there.
  useEffect(() => {
    const el = scrollRef.current;
    const log = el?.firstElementChild;
    if (!el || !log || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (isScrolledRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    observer.observe(log);
    return () => observer.disconnect();
  }, [thread.id]);

  // The conversation's support case, when a handoff opened one: read again when
  // a message lands or the conversation changes hands (Risolvi / Riapri move it).
  const lastSettled = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (!messages[i].pending) return messages[i].id;
    return 0;
  }, [messages]);
  const [caseSending, setCaseSending] = useState(false);
  const supportCase = useCase(thread.id, `${lastSettled}:${thread.status}`, caseSending);
  const view = useMemo(() => caseView(supportCase.data, messages), [supportCase.data, messages]);
  useEffect(() => { setCaseSending(view.sending); }, [view.sending]);
  // The operator's choice of channel for the next replies; null follows the API.
  const [viaChoice, setViaChoice] = useState<ReplyVia | null>(kept?.via ?? null);
  const target = replyTarget(supportCase.data, viaChoice, supportCase.preview);
  // What is not sent yet outlives this chat's time on screen.
  useEffect(() => {
    memory?.keep(thread.id, { reply, note, mode, via: viaChoice });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memory, thread.id, reply, note, mode, viaChoice]);

  // The staff copilot: summary, translations, a suggested reply, the preview of a translated one.
  const copilot = useCopilot(thread.id, `${lastSettled}`);
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(() => new Set());
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [replyPreview, setReplyPreview] = useState<ReplyPreviewState | null>(null);
  const [copilotUpsell, setCopilotUpsell] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    setFlipped(new Set());
    setSuggestion(null);
    setReplyPreview(null);
    setCopilotUpsell(false);
  }, [thread.id]);
  const flip = useCallback((id: number) => setFlipped((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const shown = useMemo(
    () => new Map(messages.map((msg) => [msg.id, shownMessage(msg, copilot.state, flipped)])),
    [messages, copilot.state, flipped],
  );
  const visitorLanguage = copilot.state?.visitor_language_name || copilot.state?.visitor_language || "";
  const hasVisitorMessage = useMemo(() => messages.some((msg) => msg.role === "user" && !msg.pending), [messages]);

  // The day of each message, worked out once per transcript (not twice per row per render).
  const dayKeys = useMemo(
    () => messages.map((msg) => toZonedDateKey(parseApiDate(msg.created_at) ?? new Date())),
    [messages]
  );

  // Focus title input when editing
  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  // The composer grows with its text, up to a few lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [reply]);

  const selectedProfile = profiles.find((p) => String(p.id) === selectedProfileId);
  // The name the server signs a profile-less reply with (public_name: never the
  // login or the e-mail). Empty means the visitor sees "Team".
  const selfName = replyAsSelfName(currentUser);
  const replyProfile = isAdmin
    ? selectedProfile
      ? { profile_id: selectedProfile.id, profile_name: selectedProfile.name, profile_avatar: selectedProfile.avatar_url }
      : selfName ? { profile_name: selfName } : undefined
    : agentProfile
      ? { profile_id: agentProfile.id, profile_name: agentProfile.name, profile_avatar: agentProfile.avatar_url }
      : undefined;

  // The composer empties at once: the reply shows in the transcript as
  // pending (useConversations sendReply). A failed send puts the draft back
  // (the files never left it) and the hook shows the error. Local guard
  // against a double submit.
  // `translated` is the reply as the customer will receive it: it is what goes out, and
  // the staff's own wording is kept next to the sent message.
  const deliver = useCallback(async (translated?: string) => {
    if ((!reply.trim() && !attachments.ready.length) || attachments.blocked || sending || isSendingRef.current) return;
    isSendingRef.current = true;
    const draft = reply;
    const text = translated || reply.trim() || attachments.labels.defaultMessage;
    const files = attachments.ready;
    const targetId = thread.id;
    // What the composer says is what happens: the channel on screen goes with the reply.
    const via = target?.via;
    setReply("");
    setReplyPreview(null);
    setSuggestion(null);
    try {
      const sent = files.length || via
        ? await onSendReply(text, replyProfile, files.map(file => file.id), files, via)
        : await onSendReply(text, replyProfile);
      if (translated && sent && sent.id > 0) void copilot.keepOriginal(sent.id, draft.trim());
      if (prevThreadId.current === targetId) attachments.clearSent();
    } catch {
      // Whatever was typed meanwhile stays; an empty box gets the draft back.
      if (prevThreadId.current === targetId) setReply((current) => current.trim() ? current : draft);
      memory?.putBack(targetId, draft);
    } finally {
      isSendingRef.current = false;
    }
  }, [reply, sending, onSendReply, replyProfile, attachments, thread.id, target?.via, copilot.keepOriginal, memory]);

  // For a customer who writes in another language the reply is translated first and shown:
  // it leaves on the second press, from the preview.
  const translateFirst = replyIsTranslated(copilot.state);
  const askPreview = copilot.translateReply;
  const previewReply = useCallback(async (draft: string) => {
    setReplyPreview({ draft });
    const result = await askPreview(draft);
    // A failed translation keeps the card: it is where the reply can still go as written.
    setReplyPreview((current) => current?.draft !== draft ? current
      : result ? { draft, text: result.text, language: result.language_name } : { draft, failed: true });
  }, [askPreview]);
  const handleSend = useCallback(async () => {
    const draft = reply.trim();
    if (!translateFirst || !draft) return deliver();
    if (replyPreview?.draft === draft && !replyPreview.failed) {
      if (replyPreview.text) await deliver(replyPreview.text);
      return;
    }
    if (attachments.blocked || sending) return;
    await previewReply(draft);
  }, [reply, translateFirst, replyPreview, deliver, previewReply, attachments.blocked, sending]);
  // A preview belongs to the text it was made from: editing the reply drops it.
  useEffect(() => {
    if (replyPreview && replyPreview.draft !== reply.trim()) setReplyPreview(null);
  }, [reply, replyPreview]);

  const askSuggestion = copilot.suggest;
  const handleSuggest = useCallback(async () => {
    const result = await askSuggestion();
    if (result) setSuggestion(result);
  }, [askSuggestion]);
  const useSuggestion = useCallback(() => {
    const text = suggestion?.text;
    if (!text) return;
    // What the person already typed stays, the draft after it.
    setReply((current) => current.trim() ? `${current.trimEnd()}\n\n${text}` : text);
    setSuggestion(null);
    inputRef.current?.focus();
  }, [suggestion]);

  // Inbox tools (every paid plan): the conversation's tags and satisfaction answer, and the saved replies of the composer.
  const inboxTools = useInboxTools();
  const threadTools = useThreadTools(thread.id, `${lastSettled}:${thread.status}`, !!inboxTools.state?.available);
  const savedReplies = useSavedReplyPicker({
    reply, setReply, input: inputRef, isAdmin, disabled: sending,
    values: {
      nome: threadTools.data?.placeholders.nome || thread.visitor?.display_name || thread.visitor_name,
      azienda: threadTools.data?.placeholders.azienda,
      riferimento: threadTools.data?.placeholders.riferimento || supportCase.data?.reference,
      operatore: replyProfile?.profile_name || inboxTools.state?.operator || selfName,
    },
  });
  const savedRepliesKey = savedReplies.onKeyDown;

  const addNote = supportCase.addNote;
  const saveNote = useCallback(async () => {
    const body = note.trim();
    if (!body || supportCase.busy) return;
    if (await addNote(body)) {
      setNote("");
      setMode("reply");
    }
  }, [note, supportCase.busy, addNote]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // While the saved replies are open, the arrows, Enter and Esc are the list's.
      if (savedRepliesKey(e)) return;
      if (isSendShortcut(e)) {
        e.preventDefault();
        void handleSend();
      }
    },
    [handleSend, savedRepliesKey]
  );

  const startEditingTitle = useCallback(() => {
    // In a person's page an untitled chat shows its day, not the person's name: the field starts empty over that.
    setTitleDraft(thread.title || (embedded ? "" : visitorName(thread, t)));
    titleFromMenu.current = true;
    setEditingTitle(true);
  }, [thread, t, embedded]);

  const saveTitle = useCallback(async () => {
    // Enter while a status change is pending used to close the editor and drop the title.
    if (!onUpdateThread || updating) return;
    const trimmed = titleDraft.trim();
    if (trimmed) {
      const saved = await onUpdateThread(thread.id, { title: trimmed });
      if (saved === false) return;
    }
    setEditingTitle(false);
  }, [thread, titleDraft, onUpdateThread, updating]);

  const cancelEditTitle = useCallback(() => {
    setEditingTitle(false);
  }, []);

  const downloadTranscript = useCallback(() => {
    const blob = new Blob([transcript(thread, messages, t, bot)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `conversazione-${thread.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, [thread, messages, t, bot]);

  const isClosed = threadClosed(thread);
  const aiOwned = isAiOwned(thread);
  const name = visitorName(thread, t);
  const email = visitorEmail(thread);
  const status = threadStatus(thread, t, bot);
  const waiting = waitingSince(thread);
  const waitingFor = waiting && (needsPerson(thread) || aiOwned) ? elapsed(waiting, t) : null;
  const untitled = tf(t, "peoplePage.chatOn", { date: dayLabel(thread.created_at, t).toLocaleLowerCase() });
  const left = needsPerson(thread) ? thread.visitor_left : null;
  const firstName = thread.visitor?.display_name ? thread.visitor.display_name.split(/\s+/)[0] : name;
  const placeholder = replyProfile?.profile_name
    ? tf(t, "inboxPage.composer.placeholderAs", { name: firstName, agent: replyProfile.profile_name })
    : tf(t, "inboxPage.composer.placeholder", { name: firstName });
  const takeoverAction: "takeover" | "resume_ai" | null = isClosed ? null : thread.status === "handoff" ? "resume_ai" : "takeover";
  const unanswered = loading ? null : unansweredMessage(thread, messages);
  // The buttons show the server's settled state: while a change is in flight
  // they are disabled, and the one that sent it spins.
  const busy = !!updating;
  const resolveUpdate: ThreadUpdate = { status: isClosed ? "open" : "closed" };
  const busyIcon = (updates: ThreadUpdate) =>
    updating === threadUpdateKey(updates) ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null;
  // The address is in the details pane: the head's second line is the title, the case and who has the chat.
  const title = thread.title && thread.title !== name ? thread.title : null;
  const caseData = supportCase.data;
  // "Aspetta una risposta del team" already says it waits: the time joins it instead of a second "aspetta da".
  // A case with an owner names the owner there, so the wait keeps its own part.
  const waitInStatus = !!waitingFor && thread.status === "handoff" && !caseData?.assignee;
  const statusLabel = waitInStatus ? tf(t, "inboxPage.status.waitingReplyFor", { time: waitingFor }) : status.label;
  const noteMode = mode === "note" && !!caseData;
  const me = Number(currentUser?.id) || 0;
  // "Rispondi come" is a choice only with more than one name to sign with.
  const replyAsOptions = [
    ...(ownProfile ? [] : [{ value: REPLY_AS_SELF, label: selfName ? tf(t, "inboxPage.composer.replyAsSelf", { name: selfName }) : t("inboxPage.composer.replyAsSelfUnsigned") }]),
    ...profiles.map((p) => ({ value: String(p.id), label: p.name + (p.title ? ` · ${p.title}` : "") })),
  ];
  const extras = (items: CaseExtra[] | undefined) => items?.map((extra) => extra.kind === "note"
    ? <CaseNoteBlock key={`note-${extra.note.id}`} note={extra.note} />
    : <CaseMailState key={`receipt-${extra.email.id}`} email={extra.email} side="center" busy={supportCase.busy} onResend={supportCase.resend} />);

  /* ---------- Thread selected ---------- */

  // The copilot's note sits above the box, its actions among the composer's buttons.
  const copilotBar = (part: "note" | "actions") => (
    <CopilotBar
      part={part}
      state={copilot.state}
      busy={copilot.busy}
      translating={copilot.translating}
      canSuggest={hasVisitorMessage}
      showUpsellAction={isAdmin}
      onSuggest={() => { savedReplies.close(); void handleSuggest(); }}
      onSummarise={() => void copilot.writeSummary()}
      onUpsell={() => setCopilotUpsell((open) => !open)}
    />
  );
  const showTags = !!inboxTools.state?.available && !!threadTools.data;
  const csat = threadTools.data?.csat;
  const summary = copilot.state?.available ? copilot.state.summary : null;
  // Asked for from the menu where the composer has no "Riassumi" (a closed chat, a note being written): its place says it is on the way.
  const writingSummary = (isClosed || noteMode) && !summary && copilot.busy === "summary";
  const canSummarise = !!copilot.state?.available && !copilot.state.summary;
  const copilotCapped = !!copilot.state?.cap?.reached;
  const threadDetails = showTags || csat || summary || writingSummary || caseData?.team ? (
    <>
      {showTags && threadTools.data && (
        <ThreadTags tags={threadTools.data.tags} busy={threadTools.busy} onAdd={threadTools.addTag} onRemove={threadTools.removeTag} />
      )}
      {caseData?.team && (
        <CaseTeamRow team={caseData.team} caseId={caseData.id} conversationId={thread.id} resolved={caseData.state === "resolved"}
          onChanged={supportCase.refresh} />
      )}
      {summary && (
        <CopilotSummaryBlock
          summary={summary}
          busy={copilot.busy}
          capReached={copilotCapped}
          onWrite={copilot.writeSummary}
          onSave={copilot.saveSummary}
        />
      )}
      {writingSummary && (
        <p className="ar-copilot-summary-by m-0 flex items-center gap-1.5" role="status">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          {t("inboxPage.copilot.summary.writing")}
        </p>
      )}
      {csat && <CsatLine csat={csat} />}
    </>
  ) : null;
  return (
    <div className={embedded ? "ar-thread ar-thread--embedded" : "ar-thread"}>
      <header className="ar-thread-head">
        <div className="ar-thread-who">
          {editingTitle ? (
            <div className="ar-thread-title-edit">
              <Input
                ref={titleInputRef}
                value={titleDraft}
                placeholder={embedded ? untitled : undefined}
                aria-label={t("conversations.editTitle")}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveTitle();
                  if (e.key === "Escape") cancelEditTitle();
                }}
                className="h-8 text-sm font-medium"
              />
              <IconButton icon={Check} size="sm" label={t("common.save") || "Save"} disabled={busy} onClick={() => void saveTitle()} />
              <IconButton icon={X} size="sm" label={t("common.cancel") || "Cancel"} onClick={cancelEditTitle} />
            </div>
          ) : (
            <>
              <div className="ar-thread-name">
                {embedded
                  ? <h3>{thread.title || untitled}</h3>
                  : <h2>{name}</h2>}
                {thread.is_favorite && <Star className="ar-thread-star" aria-label={t("filters.favorites")} />}
                {!embedded && thread.visitor?.wp_user_id && <Tag tone="mute">WP</Tag>}
                {!embedded && thread.visitor?.is_banned && <Tag tone="red">{t("visitors.statusBanned") || "Banned"}</Tag>}
                {left && <Tag tone="mute">{t(`inboxPage.visitorLeft.${left.reason}`)}</Tag>}
              </div>
              {/* One quiet line: the title, the case (reference, state, who has it) or who has the chat, how long it waits. */}
              <p className="ar-thread-sub">
                {title && !embedded && <span>{title}</span>}
                {thread.spam_label
                  ? <SpamLine thread={thread} />
                  : caseData
                    ? <CaseLine data={caseData} holder={isClosed ? "" : statusLabel} />
                    : <span className="ar-thread-status"><i className="ar-dot" data-tone={status.tone} aria-hidden="true" />{statusLabel}</span>}
                {waitingFor && !waitInStatus && !thread.spam_label && <span>{tf(t, "inboxPage.thread.waiting", { time: waitingFor })}</span>}
              </p>
            </>
          )}
        </div>

        <div className="ar-thread-actions">
          {/* One action leads for the state the chat is in; the other most likely one stays beside it, quiet. The rest is in the menu. */}
          {onLabelSpam && thread.spam_label && (
            <Button size="sm" variant="secondary" className="ar-thread-primary" data-testid="not-spam"
              disabled={labelling}
              aria-busy={labelling || undefined}
              onClick={() => void relabel(thread.id, null)}>
              {labelling && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("inboxPage.spam.notSpam")}
            </Button>
          )}
          {onUpdateThread && takeoverAction === "resume_ai" && (
            <Button
              size="sm"
              variant="ghost"
              className="ar-thread-second"
              disabled={busy}
              aria-busy={updating === threadUpdateKey({ action: "resume_ai" }) || undefined}
              onClick={() => void onUpdateThread(thread.id, { action: "resume_ai" })}
            >
              {busyIcon({ action: "resume_ai" })}
              {tf(t, "inboxPage.thread.resumeAI", { bot })}
            </Button>
          )}
          {onUpdateThread && (
            <Button
              variant={takeoverAction === "takeover" ? "ghost" : "secondary"}
              size="sm"
              className={takeoverAction === "takeover" ? "ar-thread-second" : "ar-thread-primary"}
              disabled={busy}
              aria-busy={updating === threadUpdateKey(resolveUpdate) || undefined}
              onClick={() => void onUpdateThread(thread.id, resolveUpdate)}
            >
              {busyIcon(resolveUpdate)}
              {isClosed ? t("inboxPage.thread.reopen") : t("inboxPage.thread.resolve")}
            </Button>
          )}
          {onUpdateThread && takeoverAction === "takeover" && (
            <Button
              size="sm"
              className="ar-thread-primary"
              disabled={busy}
              aria-busy={updating === threadUpdateKey({ action: "takeover" }) || undefined}
              onClick={() => void onUpdateThread(thread.id, { action: "takeover" })}
            >
              {busyIcon({ action: "takeover" })}
              {t("inboxPage.thread.takeover")}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon={MoreHorizontal} label={t("inboxPage.thread.more")} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-60"
              onCloseAutoFocus={(event) => {
                if (!titleFromMenu.current) return;
                titleFromMenu.current = false;
                event.preventDefault();
                // Already there when the menu fades out: what was typed meanwhile keeps its caret.
                if (document.activeElement !== titleInputRef.current) titleInputRef.current?.focus();
              }}
            >
              {onToggleFavorite && (
                <DropdownMenuItem onClick={() => void onToggleFavorite(thread.id, !thread.is_favorite)}>
                  <Star className="h-4 w-4" />
                  {t(thread.is_favorite ? "conversations.removeFavorite" : "conversations.addFavorite")}
                </DropdownMenuItem>
              )}
              {onUpdateThread && takeoverAction && (
                <DropdownMenuItem disabled={busy} onClick={() => void onUpdateThread(thread.id, { action: takeoverAction })}>
                  {takeoverAction === "takeover" ? <Headset className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
                  {takeoverAction === "takeover" ? t("inboxPage.thread.takeover") : tf(t, "inboxPage.thread.resumeAI", { bot })}
                </DropdownMenuItem>
              )}
              {onUpdateThread && thread.status === "escalated" && (
                <DropdownMenuItem disabled={busy} onClick={() => void onUpdateThread(thread.id, { action: "resume_ai" })}>
                  <Bot className="h-4 w-4" />
                  {tf(t, "inboxPage.thread.resumeAI", { bot })}
                </DropdownMenuItem>
              )}
              {onUpdateThread && (
                <DropdownMenuItem disabled={busy} onClick={() => void onUpdateThread(thread.id, resolveUpdate)}>
                  {isClosed ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  {isClosed ? t("conversations.reopen") : t("conversations.close")}
                </DropdownMenuItem>
              )}
              {caseData && (supportCase.ownership ? (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={supportCase.busy === "assign"} data-testid="case-assign">
                    <Users className="h-4 w-4" />
                    {t("inboxPage.case.assign")}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">
                    <DropdownMenuRadioGroup
                      aria-label={t("inboxPage.case.owner")}
                      value={caseData.assignee ? String(caseData.assignee.wp_user_id) : NOBODY}
                      onValueChange={(value) => {
                        if (value === NOBODY) void supportCase.assign(null);
                        else void supportCase.assign(Number(value), Number(value) === me);
                      }}
                    >
                      <DropdownMenuRadioItem value={NOBODY}>{t("inboxPage.case.ownerNone")}</DropdownMenuRadioItem>
                      {caseOwnerPeople(caseData, supportCase.assignees).map((person) => (
                        <DropdownMenuRadioItem key={person.id} value={String(person.id)}>
                          {person.id === me ? tf(t, "inboxPage.case.ownerYou", { name: person.name }) : person.name}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : (
                <DropdownMenuItem data-testid="case-assign" onClick={() => setAssignUpsell((open) => !open)}>
                  <Users className="h-4 w-4" />
                  {t("inboxPage.case.assign")}
                </DropdownMenuItem>
              ))}
              {onLabelSpam && !thread.spam_label && (
                <>
                  <DropdownMenuItem disabled={labelling} onClick={() => void relabel(thread.id, "spam")}>
                    <ShieldAlert className="h-4 w-4" />
                    {t("inboxPage.spam.markSpam")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={labelling} onClick={() => void relabel(thread.id, "pitch")}>
                    <Megaphone className="h-4 w-4" />
                    {t("inboxPage.spam.markPitch")}
                  </DropdownMenuItem>
                </>
              )}
              {canSummarise && (
                <>
                  <DropdownMenuItem
                    disabled={copilot.busy !== null || copilotCapped || !messages.length}
                    aria-describedby={copilotCapped ? summaryCapId : undefined}
                    onClick={() => void copilot.writeSummary()}
                  >
                    <FileText className="h-4 w-4" />
                    {t("inboxPage.copilot.summary.write")}
                  </DropdownMenuItem>
                  {copilotCapped && <CopilotCapNote id={summaryCapId} />}
                </>
              )}
              {onGenerateTitle && (
                <DropdownMenuItem onClick={() => void onGenerateTitle(thread.id)}>
                  <Sparkles className="h-4 w-4" />
                  {t("conversations.generateTitle") || "Generate title"}
                </DropdownMenuItem>
              )}
              {onUpdateThread && (
                <DropdownMenuItem disabled={busy} onClick={startEditingTitle}>
                  <Pencil className="h-4 w-4" />
                  {t("conversations.editTitle") || "Edit title"}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={downloadTranscript} disabled={!messages.length}>
                <Download className="h-4 w-4" />
                {t("inboxPage.thread.download")}
              </DropdownMenuItem>
              {onDeleteThread && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => setConfirm({
                      title: t("conversations.deleteTitle"),
                      description: t("conversations.confirmDelete"),
                      confirmLabel: t("conversations.deleteConfirm"),
                      run: () => onDeleteThread(thread.id),
                    })}
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("conversations.delete") || "Delete"}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {error && !onRetryLoad && <ErrorBanner message={error} />}

      {assignUpsell && caseData && !supportCase.ownership && <div className="ar-thread-note"><CaseOwnershipUpsell /></div>}
      {/* The conversation's tags, summary, answer and targets belong with the person: the details pane draws them. */}
      {threadDetails && (detailsSlot ? createPortal(threadDetails, detailsSlot) : <div className="ar-thread-extras">{threadDetails}</div>)}

      {/* Messages area */}
      <div ref={scrollRef} className="ar-thread-scroll">
        <div className="ar-thread-msgs" role="log" aria-label={name} aria-busy={loading || undefined}>
          {onRetryLoad ? (
            <div className="ar-thread-state">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              <span role="alert">{error || t("inboxPage.errors.messages")}</span>
              <Button variant="secondary" size="sm" onClick={onRetryLoad}>{t("inboxPage.list.retry")}</Button>
            </div>
          ) : loading ? (
            <div className="ar-thread-state" role="status">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>{t("inboxPage.thread.loading")}</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="ar-thread-state">
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
              <span>{t("inboxPage.thread.empty")}</span>
            </div>
          ) : (
            messages.map((msg, i) => {
              const mail = view.mail.get(msg.id);
              const display = shown.get(msg.id);
              const side = msg.role === "user" ? "visitor" : "team";
              return (
                <Fragment key={msg.id}>
                  {i === 0 && extras(view.leading)}
                  {(i === 0 || dayKeys[i] !== dayKeys[i - 1]) && <p className="ar-thread-day">{dayLabel(msg.created_at, t)}</p>}
                  <MessageBubble
                    message={display && display.kind !== "plain" ? { ...msg, content: display.text } : msg}
                    visitor={thread.visitor} visitorLabel={name} botName={bot}
                  />
                  {display && display.kind !== "plain" && (
                    <CopilotMessageNote kind={display.kind} side={side} language={visitorLanguage} onFlip={() => flip(msg.id)} />
                  )}
                  {mail && (
                    <CaseMailState
                      email={mail}
                      side={side}
                      busy={supportCase.busy}
                      onResend={supportCase.resend}
                    />
                  )}
                  {msg === unanswered && (
                    <p className="ar-thread-unanswered">
                      <AlertTriangle aria-hidden="true" />
                      {tf(t, "inboxPage.thread.unanswered", { bot })}
                    </p>
                  )}
                  {isEscalation(msg) && (
                    <Tag tone="warn" className="ar-thread-event">
                      {tf(t, "inboxPage.thread.handoff", { bot, time: formatTime(msg.created_at) })}
                    </Tag>
                  )}
                  {extras(view.after.get(msg.id))}
                </Fragment>
              );
            })
          )}
        </div>
      </div>

      {/* Composer (x-comp): one box at the foot of the thread, for a reply or, with a case, a note for the team */}
      <div className="ar-thread-foot" data-mode={noteMode ? "note" : "reply"}>
        {caseData && (
          <div className="ar-composer-modes">
            <Segmented
              size="sm"
              aria-label={t("inboxPage.composer.mode")}
              value={noteMode ? "note" : "reply"}
              onValueChange={(value: ComposerMode) => setMode(value)}
              options={[
                { value: "reply", label: t("inboxPage.composer.modeReply") },
                { value: "note", label: t("inboxPage.case.noteAdd") },
              ]}
            />
          </div>
        )}
        {noteMode ? (
          <CaseNoteForm value={note} onChange={setNote} busy={supportCase.busy} onSave={saveNote} />
        ) : isClosed ? (
          <div className="ar-composer ar-composer-closed">
            <p>
              {t("inboxPage.composer.closed")}
              <span className="ar-composer-closed-hint">{tf(t, "inboxPage.composer.reopenHint", { bot })}</span>
            </p>
            {onUpdateThread && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-busy={updating === threadUpdateKey({ status: "open" }) || undefined}
                onClick={() => void onUpdateThread(thread.id, { status: "open" })}
              >
                {busyIcon({ status: "open" })}
                {t("conversations.reopen") || "Reopen"}
              </Button>
            )}
          </div>
        ) : (
          <div className="ar-composer ark-focus-within">
            {aiOwned && (
              <div className="ar-composer-note">
                <Sparkles aria-hidden="true" />
                {tf(t, "inboxPage.composer.aiOwned", { bot })}
              </div>
            )}
            {left && target?.via !== "email" && (
              <div className="ar-composer-note ar-composer-note-left" role="note">
                <span>
                  {t(`inboxPage.visitorLeft.${left.reason}Note`)}
                  {(left.email || email) && <> {tf(t, "inboxPage.visitorLeft.contactHint", { email: left.email || email || "" })}</>}
                </span>
              </div>
            )}
            {target?.via === "email" && attachments.ready.length > 0 && (
              <div className="ar-composer-note" role="note">{t("inboxPage.case.replyEmailFiles")}</div>
            )}
            {copilotBar("note")}
            {copilotUpsell && copilot.state && !copilot.state.available && <CopilotUpsell />}
            {/* One panel above the box at a time: the draft is back when the saved replies close. */}
            {suggestion && !savedReplies.open && <SuggestionCard suggestion={suggestion} onUse={useSuggestion} onDiscard={() => setSuggestion(null)} />}
            {replyPreview && (
              <TranslationPreview
                preview={replyPreview}
                sending={sending}
                onSend={() => { if (replyPreview.text) void deliver(replyPreview.text); }}
                onSendAsIs={() => void deliver()}
                onRetry={translateFirst ? () => void previewReply(replyPreview.draft) : undefined}
                onEdit={() => { setReplyPreview(null); inputRef.current?.focus(); }}
              />
            )}
            {savedReplies.panel}
            {/* While a reply is on its way its files show in the pending bubble. */}
            {!sending && <AttachmentDraftList draft={attachments} />}
            <textarea
              ref={inputRef}
              rows={1}
              className="ar-composer-input"
              aria-label={tf(t, "conversations.replyPlaceholder", { keys: sendKeys })}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              // Read-only, not disabled, while a reply is on its way: the box
              // keeps focus, so the next message can follow right after.
              readOnly={sending}
              aria-busy={sending || undefined}
            />
            <div className="ar-composer-row">
              {/* Left: where the reply goes (a choice when the case has a working address) and, with more than one name, who signs it. */}
              <span className="ar-composer-meta">
                {target && (target.canEmail ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="ar-composer-where ar-composer-where-pick ark-focus"
                        title={(target.via === "email" && target.address) || undefined}
                        aria-label={`${t("inboxPage.case.via")}: ${target.via === "email" ? tf(t, "inboxPage.case.replyEmail", { email: target.address ?? "" }) : t("inboxPage.case.replyChat")}`}
                        data-testid="case-reply-channel"
                        data-via={target.via}
                      >
                        {target.via === "email" ? <Mail aria-hidden="true" /> : <MessageSquare aria-hidden="true" />}
                        <span>
                          {target.via === "email"
                            ? <>{tf(t, "inboxPage.case.replyEmail", { email: "" })}<b>{target.address}</b></>
                            : t("inboxPage.case.replyChat")}
                        </span>
                        <ChevronDown aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    {/* Below the line it belongs to, flipped up by Radix only when there is no room: opened upward it covered the
                        composer's "Risposta / Nota interna" tabs (visual sweep 2026-12-17). */}
                    <DropdownMenuContent align="start" side="bottom" collisionPadding={12} className="w-64">
                      <DropdownMenuRadioGroup aria-label={t("inboxPage.case.via")} value={target.via} onValueChange={(value) => setViaChoice(value as ReplyVia)}>
                        <DropdownMenuRadioItem value="chat">{t("inboxPage.case.viaChat")}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="email">{t("inboxPage.case.viaEmail")}</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span className="ar-composer-where" role="status" data-testid="case-reply-channel" data-via={target.via}>
                    <MessageSquare aria-hidden="true" />
                    <span>{target.bouncedAddress
                      ? tf(t, "inboxPage.case.replyChatBounced", { email: target.bouncedAddress })
                      : t("inboxPage.case.replyChatNoMail")}</span>
                  </span>
                ))}
                {isAdmin && replyAsOptions.length > 1 && (
                  <SelectPill
                    value={selectedProfileId}
                    onValueChange={chooseProfile}
                    aria-label={t("inboxPage.composer.replyAs")}
                    className="ar-composer-as"
                    options={replyAsOptions}
                  />
                )}
              </span>
              {/* Right: one group, so that in a narrow composer it drops under the line as a whole, still at the right edge. */}
              <span className="ar-composer-tools">
                {copilotBar("actions")}
                {savedReplies.button}
                <AttachmentPicker draft={attachments} disabled={sending} />
                <button
                  type="button"
                  className="ar-composer-send"
                  onClick={() => void handleSend()}
                  disabled={(!reply.trim() && !attachments.ready.length) || attachments.blocked || sending}
                  aria-label={t("buttons.send") || "Send"}
                >
                  {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
                </button>
              </span>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" aria-live="polite" className="ar-inbox-alert">
      {message}
    </div>
  );
}
