/**
 * The support case of the conversation open in Messaggi: read with its notes
 * and e-mail states, and the team's actions on it (note, owner, resend). The
 * reply itself goes through the conversation (useConversations sendReply),
 * and Risolvi / Riapri are the conversation's: the API moves the case along.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch, errorText } from "@/admin/lib/api";
import type { ReplyPreview, SupportCase } from "@/admin/components/conversations/case-model";

export interface CaseAssignee { id: number; name: string; is_self?: boolean }
export type CaseAction = "note" | "assign" | `resend:${number}`;

/** How often, and how many times, an e-mail still leaving is asked about again. */
export const CASE_SENDING_POLL_MS = 3000;
const CASE_SENDING_POLLS = 6;

interface CaseAnswer extends ReplyPreview { case?: SupportCase | null; ownership?: boolean }

export function useCase(threadId: number | null, refreshKey: string, sending = false) {
  const { t } = useApp();
  const [state, setState] = useState<{ threadId: number | null; data: SupportCase | null; ownership: boolean; preview: ReplyPreview | null }>(
    { threadId: null, data: null, ownership: false, preview: null });
  const [busy, setBusy] = useState<CaseAction | null>(null);
  const [assignees, setAssignees] = useState<CaseAssignee[] | null>(null);
  const run = useRef(0);

  const load = useCallback(async () => {
    if (threadId === null) return;
    const mine = ++run.current;
    try {
      const res = await apiFetch<CaseAnswer>(`/cases/by-conversation/${threadId}`, { cache: "reload" });
      if (run.current !== mine) return;
      setState({
        threadId, data: res?.case ?? null, ownership: !!res?.ownership,
        preview: res?.case ? null : { reply_channel: res?.reply_channel, reply_address: res?.reply_address ?? null },
      });
    } catch {
      // A conversation reads fine without its case: the next refresh asks again.
    }
  }, [threadId]);

  useEffect(() => {
    void load();
    return () => { run.current += 1; };
  }, [load, refreshKey]);

  // An e-mail leaves after the reply is saved: ask again until it says how it went.
  const polls = useRef(0);
  useEffect(() => { polls.current = 0; }, [threadId, refreshKey]);
  useEffect(() => {
    if (!sending || polls.current >= CASE_SENDING_POLLS) return;
    const timer = window.setTimeout(() => { polls.current += 1; void load(); }, CASE_SENDING_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [sending, load, state]);

  const ownership = state.threadId === threadId && state.ownership;
  useEffect(() => {
    if (!ownership || assignees !== null) return;
    let alive = true;
    apiFetch<{ items?: CaseAssignee[] }>("/cases/assignees")
      .then((res) => { if (alive) setAssignees(Array.isArray(res?.items) ? res.items : []); })
      .catch(() => { if (alive) setAssignees([]); });
    return () => { alive = false; };
  }, [ownership, assignees]);

  const act = useCallback(async (action: CaseAction, path: string, body: unknown, failed: string): Promise<boolean> => {
    setBusy(action);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify(body) });
      await load();
      return true;
    } catch (err) {
      toast.error(errorText(err, failed));
      return false;
    } finally {
      setBusy(null);
    }
  }, [load]);

  const data = state.threadId === threadId ? state.data : null;
  const caseId = data?.id ?? null;
  const addNote = useCallback((body: string) => caseId === null ? Promise.resolve(false)
    : act("note", `/cases/${caseId}/notes`, { body }, t("inboxPage.case.errors.note")), [act, caseId, t]);
  /** `wpUserId` null frees the case; the acting user's own id claims it. */
  const assign = useCallback((wpUserId: number | null, self = false) => caseId === null ? Promise.resolve(false)
    : self ? act("assign", `/cases/${caseId}/claim`, {}, t("inboxPage.case.errors.assign"))
      : act("assign", `/cases/${caseId}/assign`, { wp_user_id: wpUserId }, t("inboxPage.case.errors.assign")), [act, caseId, t]);
  const resend = useCallback((emailId: number) => caseId === null ? Promise.resolve(false)
    : act(`resend:${emailId}`, `/cases/${caseId}/emails/${emailId}/resend`, {}, t("inboxPage.case.errors.resend")), [act, caseId, t]);

  const preview = state.threadId === threadId ? state.preview : null;
  return { data, preview, ownership, assignees: assignees ?? [], busy, addNote, assign, resend, refresh: load };
}
