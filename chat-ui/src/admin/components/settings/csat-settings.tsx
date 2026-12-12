/**
 * Impostazioni > Notifiche: the satisfaction question asked after a resolved case (inbox tools,
 * every paid plan). On by default; the question's text is the site's own. Saved on its own
 * route, not with the page's settings: the switch acts at once, the text on "Salva".
 */
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2 } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { Group, Row, Toggle } from "@/admin/components/shared/kit";
import { useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { InboxToolsUpsell } from "@/admin/components/conversations/inbox-tools";
import { LIMITS } from "@/admin/components/conversations/inbox-tools-model";

export function CsatSettings() {
  const { t, isAdmin } = useApp();
  const { state, busy, saveCsat } = useInboxTools();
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
  const changed = question.trim() !== saved.trim();
  return (
    <Group label={t("inboxPage.csat.settingsGroup")}>
      <Row label={t("inboxPage.csat.settingsToggle")} description={t("inboxPage.csat.settingsToggleHint")} htmlFor={toggleId}>
        <Toggle
          id={toggleId}
          data-testid="csat-enabled"
          checked={enabled}
          disabled={busy !== null}
          onCheckedChange={(value) => void saveCsat({ enabled: value, question: saved })}
        />
      </Row>
      {enabled && (
        <Row label={t("inboxPage.csat.settingsQuestion")} description={t("inboxPage.csat.settingsQuestionHint")} htmlFor={questionId}>
          <form
            className="ars-ctl"
            onSubmit={(event) => {
              event.preventDefault();
              if (changed && !busy) void saveCsat({ enabled, question: question.trim() });
            }}
          >
            <Input
              id={questionId}
              className="ars-field"
              data-testid="csat-question"
              value={question}
              maxLength={state.limits?.csat_question ?? LIMITS.csatQuestion}
              placeholder={fallback}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={!changed || busy !== null} aria-busy={busy === "csat" || undefined}>
              {busy === "csat" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {t("common.save")}
            </Button>
          </form>
        </Row>
      )}
    </Group>
  );
}
