/**
 * Impostazioni > Messaggi: the satisfaction question asked after a resolved case (inbox tools,
 * every paid plan). On by default; the question's text is the site's own. Saved on its own
 * route, not with the page's settings: the switch at once, the text when it is left or on Enter.
 */
import { useEffect, useId, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useApp } from "@/admin/app-context";
import { Group, Row, Toggle } from "@/admin/components/shared/kit";
import { useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { useSaveNote } from "@/admin/lib/save-note";
import { InboxToolsUpsell } from "@/admin/components/conversations/inbox-tools";
import { LIMITS } from "@/admin/components/conversations/inbox-tools-model";

export function CsatSettings() {
  const { t, isAdmin } = useApp();
  const { state, busy, saveCsat } = useInboxTools();
  const note = useSaveNote();
  const [question, setQuestion] = useState("");
  const toggleId = useId();
  const questionId = useId();
  const saved = state?.csat.question ?? "";
  useEffect(() => { setQuestion(saved); }, [saved]);

  if (!state || !isAdmin) return null;
  if (!state.available) {
    return (
      <Group label={t("inboxPage.csat.settingsGroup")}>
        <InboxToolsUpsell testId="csat-plan-note" />
      </Group>
    );
  }
  const { enabled, default_question: fallback } = state.csat;
  /** The hook toasts a refusal; the page's note says "Non salvato" too. */
  const save = (next: { enabled: boolean; question: string }) => {
    const job = saveCsat(next).then((ok) => { if (!ok) throw new Error("not saved"); });
    void (note ? note.track(job) : job).catch(() => undefined);
  };
  const saveQuestion = () => {
    if (question.trim() !== saved.trim() && !busy) save({ enabled, question: question.trim() });
  };
  return (
    <Group label={t("inboxPage.csat.settingsGroup")}>
      <Row label={t("inboxPage.csat.settingsToggle")} help={t("inboxPage.csat.settingsToggleHint")} htmlFor={toggleId}>
        <Toggle
          id={toggleId}
          data-testid="csat-enabled"
          checked={enabled}
          disabled={busy !== null}
          onCheckedChange={(value) => save({ enabled: value, question: saved })}
        />
      </Row>
      {enabled && (
        <Row label={t("inboxPage.csat.settingsQuestion")} help={t("inboxPage.csat.settingsQuestionHint")} htmlFor={questionId}>
          <Textarea
            id={questionId}
            rows={1}
            // One line until the question needs more.
            className="ars-field min-h-9 resize-none [field-sizing:content]"
            data-testid="csat-question"
            value={question}
            maxLength={state.limits?.csat_question ?? LIMITS.csatQuestion}
            placeholder={fallback}
            onChange={(event) => setQuestion(event.target.value.replace(/\s*\n\s*/g, " "))}
            onBlur={saveQuestion}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); saveQuestion(); } }}
          />
        </Row>
      )}
    </Group>
  );
}
