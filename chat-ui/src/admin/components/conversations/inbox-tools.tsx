/**
 * Inbox tools in Messaggi (every paid plan): the saved-reply picker of the composer, a
 * conversation's tags, the customer's answer to the satisfaction question, what a list row
 * shows of them, and the dialog where an administrator keeps the two lists.
 *
 * A saved reply only fills the composer: nothing here sends a message.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Check, Loader2, Pencil, Plus, Star, Tag as TagIcon, Trash2, X, Zap } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { formatDateTime } from "@/admin/lib/datetime";
import { IconButton, SearchField, Segmented } from "@/admin/components/shared/kit";
import {
  openInboxToolsManager, useInboxTools, useInboxToolsManager, useRowTags, type ManagerTab,
} from "@/admin/hooks/use-inbox-tools";
import { tf } from "./inbox-format";
import {
  LIMITS, PLACEHOLDERS, fillPlaceholders, filterReplies, greetingName, insertReply, isNewTag, rowMatchParts, slashQuery, tagChoices,
  type ConversationTag, type CsatAnswer, type FilledReply, type Placeholder, type SavedReply, type SearchMatch,
} from "./inbox-tools-model";
import "./inbox-tools.css";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";

/** The plan note for an administrator on the free trial; the team sees nothing. */
export function InboxToolsUpsell({ testId = "inbox-tools-plan-note" }: { testId?: string }) {
  const { t } = useApp();
  return <PlanLock plan="pro" text={t("planLock.inboxTools")} testId={testId} className="ar-tools-upsell" />;
}

/* ---------- Saved replies in the composer ---------- */

export interface SavedReplyPickerOptions {
  /** The composer's text and how to change it. */
  reply: string;
  setReply: (text: string) => void;
  input: React.RefObject<HTMLTextAreaElement | null>;
  /** What the placeholders take in this conversation. */
  values: Partial<Record<Placeholder, string | null | undefined>>;
  /** Administrators see the plan note where the picker would be. */
  isAdmin: boolean;
  disabled?: boolean;
}

/**
 * The picker of the composer: its button for the composer's row, its panel for above the box,
 * and the keys the box hands it while it is open. Typing "/" in an empty box opens it and what
 * follows is the search; the button opens it with its own search field.
 */
export function useSavedReplyPicker({ reply, setReply, input, values, isAdmin, disabled = false }: SavedReplyPickerOptions) {
  const { t } = useApp();
  const { state } = useInboxTools();
  const [byButton, setByButton] = useState(false);
  const [search, setSearch] = useState("");
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [upsell, setUpsell] = useState(false);
  const [active, setActive] = useState(0);
  const select = useRef<FilledReply["missing"] | "end">(null);
  const listId = useId();
  const searchId = useId();

  const available = !!state?.available;
  const replies = state?.saved_replies ?? [];
  const slash = available && !disabled ? slashQuery(reply) : null;
  // Escape closes the list for the text it was closed on: typing on opens it again.
  const bySlash = slash !== null && dismissed !== reply;
  const open = available && (byButton || bySlash);
  const query = byButton ? search : slash ?? "";
  const shown = useMemo(() => (open ? filterReplies(replies, query) : []), [open, replies, query]);

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => { if (slash === null && dismissed !== null) setDismissed(null); }, [slash, dismissed]);

  // After a reply lands in the box: the caret at its end, or on the first placeholder left to fill.
  useEffect(() => {
    const where = select.current;
    const box = input.current;
    if (!where || !box) return;
    select.current = null;
    box.focus();
    if (where === "end") box.setSelectionRange(box.value.length, box.value.length);
    else box.setSelectionRange(where.start, where.end);
  }, [reply, input]);

  const close = () => {
    setByButton(false);
    setSearch("");
    if (slash !== null) setDismissed(reply);
  };

  const pick = (item: SavedReply) => {
    const filled = insertReply(reply, fillPlaceholders(item.body, { ...values, nome: greetingName(values.nome) }));
    select.current = filled.missing ?? "end";
    setByButton(false);
    setSearch("");
    setReply(filled.text);
  };

  /** True when the key was the picker's: the composer then does nothing with it. */
  const onKeyDown = (event: KeyboardEvent): boolean => {
    if (!open) return false;
    // Opened with the button, the list's keys are its search field's: in the box Enter stays a new line,
    // on "Gestisci risposte" it presses the button.
    if (byButton && event.key !== "Escape" && (event.target as HTMLElement).id !== searchId) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      input.current?.focus();
      return true;
    }
    if (!shown.length) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
      return true;
    }
    // Tab inserts while typing in the box; from the search field it moves on, as anywhere else.
    if ((event.key === "Enter" || (event.key === "Tab" && !byButton)) && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      pick(shown[Math.min(active, shown.length - 1)]);
      return true;
    }
    return false;
  };

  let button: ReactNode = null;
  if (available) {
    button = (
      <IconButton
        icon={Zap}
        size="sm"
        label={t("inboxPage.replies.open")}
        className="ar-replies-btn"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        data-testid="saved-replies-button"
        onClick={() => {
          if (open) { close(); return; }
          setByButton(true);
        }}
      />
    );
  } else if (state && isAdmin) {
    button = (
      <IconButton
        icon={Zap}
        size="sm"
        label={t("inboxPage.replies.open")}
        className="ar-replies-btn"
        aria-expanded={upsell}
        data-testid="saved-replies-button"
        onClick={() => setUpsell((value) => !value)}
      />
    );
  }

  let panel: ReactNode = null;
  if (open) {
    panel = (
      <div className="ar-replies" data-testid="saved-replies" onKeyDown={(event) => { if (byButton) onKeyDown(event); }}>
        <div className="ar-replies-head">
          <b>{t("inboxPage.replies.title")}</b>
          {byButton
            ? (
              <SearchField
                id={searchId}
                autoFocus
                value={search}
                onChange={setSearch}
                placeholder={t("inboxPage.replies.search")}
                className="ar-replies-search"
                aria-controls={shown.length ? listId : undefined}
                aria-activedescendant={shown.length ? `${listId}-${Math.min(active, shown.length - 1)}` : undefined}
              />
            )
            : <span>{t("inboxPage.replies.slashHint")}</span>}
        </div>
        {shown.length > 0 ? (
          <ul id={listId} role="listbox" aria-label={t("inboxPage.replies.title")} className="ar-replies-list">
            {shown.map((item, index) => (
              <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  data-active={index === active || undefined}
                  ref={(node) => { if (node && index === active) node.scrollIntoView({ block: "nearest" }); }}
                  onMouseEnter={() => setActive(index)}
                  // The box keeps the caret: the reply lands where the person was typing.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(item)}
                >
                  <b>{item.name}</b>
                  <span>{item.body}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ar-replies-empty" role="status">
            {replies.length === 0
              ? t(state?.can_manage ? "inboxPage.replies.emptyAdmin" : "inboxPage.replies.emptyStaff")
              : tf(t, "inboxPage.replies.noMatch", { query })}
          </p>
        )}
        <div className="ar-replies-foot">
          <span>{shown.length > 0 ? t("inboxPage.replies.keys") : ""}</span>
          {state?.can_manage && (
            <Button type="button" variant="ghost" size="sm" data-testid="saved-replies-manage" onClick={() => { close(); openInboxToolsManager("replies"); }}>
              {t(replies.length ? "inboxPage.replies.manage" : "inboxPage.replies.create")}
            </Button>
          )}
        </div>
      </div>
    );
  } else if (upsell && state && !available && isAdmin) {
    panel = <InboxToolsUpsell />;
  }

  return { button, panel, onKeyDown, open, close };
}

/* ---------- A conversation's tags ---------- */

export function ThreadTags({ tags, busy, onAdd, onRemove }: {
  tags: ConversationTag[];
  busy: boolean;
  onAdd: (tag: { id: number } | { name: string }) => Promise<unknown>;
  onRemove: (id: number) => Promise<unknown>;
}) {
  const { t } = useApp();
  const { state } = useInboxTools();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const all = state?.tags ?? [];
  const choices = tagChoices(all, tags, typed);
  const name = typed.trim().replace(/\s+/g, " ");
  const fresh = isNewTag(all, name) && !tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const full = tags.length >= (state?.limits?.tags_per_conversation ?? LIMITS.tagsPerConversation);

  const add = async (tag: { id: number } | { name: string }) => {
    setTyped("");
    await onAdd(tag);
  };

  return (
    <div className="ar-tags" data-testid="thread-tags" aria-label={t("inboxPage.tags.label")} role="group">
      <TagIcon className="ar-tags-icon" aria-hidden="true" />
      {tags.map((tag) => (
        <span key={tag.id} className="ar-tag">
          {tag.name}
          <button type="button" className="ark-focus" disabled={busy} aria-label={tf(t, "inboxPage.tags.remove", { name: tag.name })} onClick={() => void onRemove(tag.id)}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      {!full && (
        <Popover open={open} onOpenChange={(value) => { setOpen(value); if (!value) setTyped(""); }}>
          <PopoverTrigger asChild>
            <button type="button" className="ar-tags-add ark-focus" data-testid="thread-tags-add">
              <Plus aria-hidden="true" />
              {t(tags.length ? "inboxPage.tags.addMore" : "inboxPage.tags.add")}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={12} className="ar-tags-pop w-64 p-2">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const exact = choices.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
                if (exact) void add({ id: exact.id });
                // The one tag left by what is typed, before a new one: "prev" is Preventivo. "Crea" still makes "prev".
                else if (choices.length === 1) void add({ id: choices[0].id });
                else if (fresh) void add({ name });
              }}
            >
              <input
                autoFocus
                className="ar-tags-input"
                value={typed}
                maxLength={state?.limits?.tag_name ?? LIMITS.tagName}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={t("inboxPage.tags.placeholder")}
                aria-label={t("inboxPage.tags.placeholder")}
              />
            </form>
            {choices.length > 0 && (
              <ul className="ar-tags-choices" aria-label={t("inboxPage.tags.choices")}>
                {choices.map((tag) => (
                  <li key={tag.id}>
                    <button type="button" disabled={busy} onClick={() => void add({ id: tag.id })}>{tag.name}</button>
                  </li>
                ))}
              </ul>
            )}
            {fresh && (
              <button type="button" className="ar-tags-create" disabled={busy} data-testid="thread-tags-create" onClick={() => void add({ name })}>
                <Plus aria-hidden="true" />
                <span>{tf(t, "inboxPage.tags.create", { name })}</span>
              </button>
            )}
            {!choices.length && !fresh && (
              <p className="ar-tags-none">
                {name ? tf(t, "inboxPage.tags.alreadyOn", { name }) : t(all.length ? "inboxPage.tags.allUsed" : "inboxPage.tags.none")}
              </p>
            )}
            {state?.can_manage && all.length > 0 && (
              <button type="button" className="ar-tags-manage" onClick={() => { setOpen(false); openInboxToolsManager("tags"); }}>
                {t("inboxPage.tags.manage")}
              </button>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

/** A list row's tags: how many, with their names on hover and for a screen reader. The names are in the open conversation's details. */
export function RowTags({ threadId, tags }: { threadId: number; tags?: ConversationTag[] }) {
  const { t } = useApp();
  const shown = useRowTags(threadId, tags);
  if (!shown.length) return null;
  const names = shown.map((tag) => tag.name).join(", ");
  return (
    <span className="ar-row-tags" role="img" aria-label={`${t("inboxPage.tags.label")}: ${names}`} title={names} data-testid="row-tags">
      <TagIcon aria-hidden="true" />
      {shown.length}
    </span>
  );
}

/** Why the search found the row: the message's words around the hit, or the reference / tag that matched. */
export function MatchSnippet({ match }: { match: SearchMatch }) {
  const { t } = useApp();
  const [before, hit, after] = rowMatchParts(match);
  const label = match.kind === "reference" ? t("inboxPage.search.reference") : match.kind === "tag" ? t("inboxPage.search.tag") : null;
  return (
    <span className="ar-match" data-testid="search-match" data-kind={match.kind}>
      {label && <span className="ar-match-kind">{label} </span>}
      {before}<mark>{hit}</mark>{after}
    </span>
  );
}

/* ---------- The customer's answer ---------- */

function Score({ score }: { score: number }) {
  return (
    <span className="ar-csat-stars" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} data-on={n <= score || undefined} />)}
    </span>
  );
}

/** Under the case strip: the answer to the satisfaction question, or that it was asked. */
export function CsatLine({ csat }: { csat: CsatAnswer }) {
  const { t } = useApp();
  const answer = csat.score !== null ? csat : csat.previous ?? null;
  const waiting = csat.score === null;
  return (
    <section className="ar-csat" data-testid="thread-csat" aria-label={t("inboxPage.csat.label")}>
      {answer && answer.score !== null && (
        <div className="ar-csat-answer">
          <b>{t("inboxPage.csat.label")}</b>
          <Score score={answer.score} />
          <span>{tf(t, "inboxPage.csat.score", { score: answer.score })}</span>
          <span className="ar-csat-when">
            {tf(t, answer.answered_via === "email" ? "inboxPage.csat.answeredEmail" : "inboxPage.csat.answeredChat", { when: formatDateTime(answer.answered_at) })}
          </span>
        </div>
      )}
      {answer?.comment && <p className="ar-csat-comment">{answer.comment}</p>}
      {waiting && (
        <p className="ar-csat-wait" role="status">
          {!answer && <b>{t("inboxPage.csat.label")}</b>}
          {tf(t, csat.asked_via === "email" ? "inboxPage.csat.askedEmail" : "inboxPage.csat.askedChat", { when: formatDateTime(csat.asked_at) })}
        </p>
      )}
    </section>
  );
}

/* ---------- The administrator's dialog: saved replies and tags ---------- */

/** The form open inside a manager, for the dialog around it: whether closing would lose text, and how to leave it. */
interface OpenForm { dirty: boolean; leave: () => void }
type OpenFormRef = MutableRefObject<OpenForm | null>;

/** Tells the dialog (when there is one) which form is open. */
function useOpenForm(ref: OpenFormRef | undefined, form: OpenForm | null): void {
  useEffect(() => {
    if (!ref) return;
    ref.current = form;
    return () => { ref.current = null; };
  });
}

/**
 * Focus after a form or a confirmation closes: the control that had it is gone, so it goes to the row's
 * `data-focus` button named here, else to the list's "new" control (the row was deleted).
 */
function useFocusBack() {
  const pane = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted.current || !pane.current) return;
    const target = pane.current.querySelector<HTMLElement>(`[data-focus="${wanted.current}"]`)
      ?? pane.current.querySelector<HTMLElement>('[data-focus="new"]');
    wanted.current = null;
    target?.focus();
  });
  return { pane, focusBack: (name: string) => { wanted.current = name; } };
}

export function InboxToolsManager() {
  const { t } = useApp();
  const tab = useInboxToolsManager();
  const [shown, setShown] = useState<ManagerTab>("replies");
  useEffect(() => { if (tab) setShown(tab); }, [tab]);
  const form = useRef<OpenForm | null>(null);
  // A reply being written is not thrown away without asking (the X, the other tab).
  const mayLeave = () => !form.current?.dirty || window.confirm(t("common.unsavedLeave"));
  return (
    <Dialog open={tab !== null} onOpenChange={(open) => { if (!open && mayLeave()) openInboxToolsManager(null); }}>
      <DialogContent
        className="ar-tools-dialog max-w-xl"
        data-testid="inbox-tools-manager"
        // Escape leaves the open form first, the dialog after.
        onEscapeKeyDown={(event) => {
          if (!form.current) return;
          event.preventDefault();
          if (mayLeave()) form.current.leave();
        }}
        onInteractOutside={(event) => { if (form.current?.dirty) event.preventDefault(); }}
      >
        <DialogHeadingWithHelp
          title={t("inboxPage.inboxTools.managerTitle")}
          help={t(shown === "replies" ? "inboxPage.replies.managerHint" : "inboxPage.tags.managerHint")}
        />
        <Segmented<ManagerTab>
          size="sm"
          aria-label={t("inboxPage.inboxTools.managerTitle")}
          value={shown}
          onValueChange={(next) => { if (next !== shown && mayLeave()) setShown(next); }}
          options={[
            { value: "replies", label: t("inboxPage.replies.title") },
            { value: "tags", label: t("inboxPage.tags.title") },
          ]}
        />
        {shown === "replies" ? <RepliesManager openForm={form} /> : <TagsManager openForm={form} />}
      </DialogContent>
    </Dialog>
  );
}

/** The saved replies of the site: in the manager dialog and on Impostazioni > Messaggi. */
export function RepliesManager({ openForm }: { openForm?: OpenFormRef } = {}) {
  const { t } = useApp();
  const { state, busy, saveReply, deleteReply } = useInboxTools();
  const replies = state?.saved_replies ?? [];
  const [editing, setEditing] = useState<{ id?: number; name: string; body: string } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const nameId = useId();
  const bodyId = useId();
  const nameMax = state?.limits?.saved_reply_name ?? LIMITS.savedReplyName;
  const bodyMax = state?.limits?.saved_reply_body ?? LIMITS.savedReplyBody;
  const full = replies.length >= (state?.limits?.saved_replies ?? 100);
  const { pane, focusBack } = useFocusBack();
  const closeForm = () => {
    focusBack(editing?.id ? `edit-${editing.id}` : "new");
    setEditing(null);
  };
  const closeConfirm = (focus: string) => { focusBack(focus); setRemoving(null); };
  const stored = editing?.id ? replies.find((reply) => reply.id === editing.id) : undefined;
  useOpenForm(openForm, editing && {
    dirty: editing.name !== (stored?.name ?? "") || editing.body !== (stored?.body ?? ""),
    leave: closeForm,
  });

  if (editing) {
    const ready = editing.name.trim() !== "" && editing.body.trim() !== "";
    const put = (placeholder: string) => {
      const box = body.current;
      const start = box?.selectionStart ?? editing.body.length;
      const end = box?.selectionEnd ?? editing.body.length;
      const token = `{${placeholder}}`;
      setEditing({ ...editing, body: (editing.body.slice(0, start) + token + editing.body.slice(end)).slice(0, bodyMax) });
      requestAnimationFrame(() => { box?.focus(); box?.setSelectionRange(start + token.length, start + token.length); });
    };
    return (
      <form
        className="ar-tools-form"
        data-testid="saved-reply-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready || busy) return;
          if (await saveReply({ id: editing.id, name: editing.name.trim(), body: editing.body.trim() })) closeForm();
        }}
      >
        <label htmlFor={nameId}>{t("inboxPage.replies.name")}</label>
        <input id={nameId} autoFocus className="ar-tools-input" value={editing.name} maxLength={nameMax} placeholder={t("inboxPage.replies.namePlaceholder")} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
        <label htmlFor={bodyId}>{t("inboxPage.replies.body")}</label>
        <textarea id={bodyId} ref={body} className="ar-tools-input" rows={6} value={editing.body} maxLength={bodyMax} placeholder={t("inboxPage.replies.bodyPlaceholder")} onChange={(event) => setEditing({ ...editing, body: event.target.value })} />
        <div className="ar-tools-placeholders">
          <span>{t("inboxPage.replies.placeholders")}</span>
          {PLACEHOLDERS.map((placeholder) => (
            <button key={placeholder} type="button" className="ark-focus" title={t(`inboxPage.replies.placeholder.${placeholder}`)} onClick={() => put(placeholder)}>
              {`{${placeholder}}`}
            </button>
          ))}
        </div>
        <p className="ar-tools-hint">{t("inboxPage.replies.placeholdersHint")}</p>
        <div className="ar-tools-actions">
          <Button type="button" variant="ghost" size="sm" onClick={closeForm}>{t("common.cancel")}</Button>
          <Button type="submit" size="sm" disabled={!ready || busy !== null} aria-busy={busy === "reply" || undefined}>
            {busy === "reply" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            {t("common.save")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div ref={pane} className="ar-tools-pane">
      {replies.length === 0 ? (
        <p className="ar-tools-empty">{t("inboxPage.replies.managerEmpty")}</p>
      ) : (
        <ul className="ar-tools-list" data-testid="saved-replies-list">
          {replies.map((reply) => (
            <li key={reply.id}>
              <div className="ar-tools-item-text">
                <b>{reply.name}</b>
                <span>{reply.body}</span>
              </div>
              {removing === reply.id ? (
                <span className="ar-tools-confirm">
                  <Button type="button" variant="ghost" size="sm" autoFocus onClick={() => closeConfirm(`delete-${reply.id}`)}>{t("common.cancel")}</Button>
                  <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={async () => { if (await deleteReply(reply.id)) closeConfirm("new"); }}>
                    {t("inboxPage.inboxTools.delete")}
                  </Button>
                </span>
              ) : (
                <span className="ar-tools-item-actions">
                  <IconButton icon={Pencil} size="sm" data-focus={`edit-${reply.id}`} label={tf(t, "inboxPage.replies.edit", { name: reply.name })} onClick={() => setEditing({ id: reply.id, name: reply.name, body: reply.body })} />
                  <IconButton icon={Trash2} size="sm" data-focus={`delete-${reply.id}`} label={tf(t, "inboxPage.replies.delete", { name: reply.name })} onClick={() => setRemoving(reply.id)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="ar-tools-actions">
        {full && <span className="ar-tools-hint">{t("inboxPage.replies.full")}</span>}
        {/* The same add button as the tags' "Crea": one pattern for both lists. */}
        <Button type="button" variant="secondary" size="sm" disabled={full} data-focus="new" data-testid="saved-reply-new" onClick={() => setEditing({ name: "", body: "" })}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t("inboxPage.replies.new")}
        </Button>
      </div>
    </div>
  );
}

/** The tags of the site: in the manager dialog and on Impostazioni > Messaggi. */
export function TagsManager({ openForm }: { openForm?: OpenFormRef } = {}) {
  const { t } = useApp();
  const { state, busy, createTag, renameTag, deleteTag } = useInboxTools();
  const tags = state?.tags ?? [];
  const [fresh, setFresh] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const max = state?.limits?.tag_name ?? LIMITS.tagName;
  const full = tags.length >= (state?.limits?.tags ?? 100);
  const { pane, focusBack } = useFocusBack();
  const closeRename = () => {
    if (editing) focusBack(`edit-${editing.id}`);
    setEditing(null);
  };
  const closeConfirm = (focus: string) => { focusBack(focus); setRemoving(null); };
  // A name is a word or two: Escape leaves the rename without asking.
  useOpenForm(openForm, editing && { dirty: false, leave: closeRename });
  return (
    <div ref={pane} className="ar-tools-pane">
      {tags.length === 0 ? (
        <p className="ar-tools-empty">{t("inboxPage.tags.managerEmpty")}</p>
      ) : (
        <ul className="ar-tools-list" data-testid="tags-list">
          {tags.map((tag) => (
            <li key={tag.id}>
              {editing?.id === tag.id ? (
                <form
                  className="ar-tools-inline"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const name = editing.name.trim();
                    if (!name || busy) return;
                    if (name === tag.name || await renameTag(tag.id, name)) closeRename();
                  }}
                >
                  <input autoFocus className="ar-tools-input" value={editing.name} maxLength={max} aria-label={tf(t, "inboxPage.tags.rename", { name: tag.name })} onChange={(event) => setEditing({ id: tag.id, name: event.target.value })} />
                  <IconButton icon={Check} size="sm" type="submit" label={t("common.save")} disabled={busy !== null} />
                  <IconButton icon={X} size="sm" label={t("common.cancel")} onClick={closeRename} />
                </form>
              ) : (
                <>
                  <div className="ar-tools-item-text">
                    <b>{tag.name}</b>
                    <span>{tf(t, tag.conversations === 1 ? "inboxPage.tags.countOne" : "inboxPage.tags.count", { n: tag.conversations ?? 0 })}</span>
                  </div>
                  {removing === tag.id ? (
                    <span className="ar-tools-confirm">
                      <Button type="button" variant="ghost" size="sm" autoFocus onClick={() => closeConfirm(`delete-${tag.id}`)}>{t("common.cancel")}</Button>
                      <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={async () => { if (await deleteTag(tag.id)) closeConfirm("new"); }}>
                        {t("inboxPage.inboxTools.delete")}
                      </Button>
                    </span>
                  ) : (
                    <span className="ar-tools-item-actions">
                      <IconButton icon={Pencil} size="sm" data-focus={`edit-${tag.id}`} label={tf(t, "inboxPage.tags.rename", { name: tag.name })} onClick={() => setEditing({ id: tag.id, name: tag.name })} />
                      <IconButton icon={Trash2} size="sm" data-focus={`delete-${tag.id}`} label={tf(t, "inboxPage.tags.delete", { name: tag.name })} onClick={() => setRemoving(tag.id)} />
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {removing !== null && <p className="ar-tools-hint" role="status">{t("inboxPage.tags.deleteHint")}</p>}
      <form
        className="ar-tools-inline ar-tools-new"
        onSubmit={async (event) => {
          event.preventDefault();
          const name = fresh.trim();
          if (!name || busy || full) return;
          if (await createTag(name)) setFresh("");
        }}
      >
        <input data-focus="new" className="ar-tools-input" value={fresh} maxLength={max} disabled={full} placeholder={t("inboxPage.tags.newPlaceholder")} aria-label={t("inboxPage.tags.newPlaceholder")} onChange={(event) => setFresh(event.target.value)} />
        <Button type="submit" variant="secondary" size="sm" disabled={!fresh.trim() || busy !== null || full}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t("inboxPage.tags.new")}
        </Button>
      </form>
      {full && <p className="ar-tools-hint">{t("inboxPage.tags.full")}</p>}
    </div>
  );
}
