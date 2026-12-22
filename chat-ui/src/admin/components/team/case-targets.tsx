/**
 * Team scale on a case (Business): under the case strip, the topic the case was given, its
 * two targets with the time left or the delay, and why it has no owner when the routing
 * left it without one. In a person's row of the list, the one target that needs attention first.
 *
 * Times are the team's working time: outside its hours, and while the case waits for the
 * customer, the clock does not run.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Clock } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { apiFetch, errorText } from "@/admin/lib/api";
import { formatDateTime } from "@/admin/lib/datetime";
import { interpolate } from "@/admin/lib/i18n";
import { SelectPill, Tag } from "@/admin/components/shared/kit";
import { teamChanged, useTeamTargets } from "@/admin/hooks/use-team";
import { formatSpan, rowUrgency, targetChip, type CaseTarget, type CaseTeam, type TargetName } from "./team-model";
import "./team.css";

const NO_TOPIC = "none";
const NAMES: TargetName[] = ["first_reply", "resolution"];

function dueTitle(target: CaseTarget | null | undefined, t: (key: string) => string): string | undefined {
  if (!target) return undefined;
  if (target.done_at) return interpolate(t("teamScale.target.doneAt"), { when: formatDateTime(target.done_at) });
  if (target.due_at) return interpolate(t("teamScale.target.dueAt"), { when: formatDateTime(target.due_at) });
  return t("teamScale.target.pausedHint");
}

export function CaseTeamRow({ team, caseId, conversationId, resolved, onChanged }: {
  team: CaseTeam;
  caseId: number;
  conversationId: number;
  resolved: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const { t } = useApp();
  const live = useTeamTargets()[String(conversationId)];
  const [saving, setSaving] = useState(false);
  // The inbox poll is fresher than the case read a minute ago; a resolved case is not in it.
  const targets = !resolved && live ? live : team.targets;
  const topics = team.topics ?? [];
  const chips = NAMES.map((name) => ({ name, target: targets?.[name], chip: targetChip(name, targets?.[name], t) }))
    .filter((item) => item.chip !== null);
  const waiting = team.routing === "nobody_online" || team.routing === "outside_hours";
  if (!chips.length && !topics.length && !waiting) return null;

  const setTopic = async (value: string) => {
    setSaving(true);
    try {
      await apiFetch(`/team/cases/${caseId}/topic`, { method: "PUT", body: JSON.stringify({ topic: value === NO_TOPIC ? null : value }) });
      await onChanged();
      teamChanged();
    } catch (err) {
      toast.error(errorText(err, t("teamScale.errors.topic")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ar-case-row ar-team-row" data-testid="case-team-row">
      {topics.length > 0 && (
        <SelectPill
          className="ar-team-topic"
          aria-label={t("teamScale.case.topic")}
          value={team.topic ?? NO_TOPIC}
          disabled={saving}
          onValueChange={(value) => void setTopic(value)}
          options={[{ value: NO_TOPIC, label: t("teamScale.case.topicNone") }, ...topics.map((topic) => ({ value: topic.id, label: topic.name }))]}
        />
      )}
      {chips.map(({ name, target, chip }) => (
        <span key={name} className="ar-team-chip" data-testid={`case-target-${name}`} data-state={chip!.state} title={dueTitle(target, t)}>
          <Tag tone={chip!.tone}>
            <Clock aria-hidden="true" />
            <span className="ar-team-chip-long">{chip!.text}</span>
            <span className="ar-team-chip-short" aria-hidden="true">{chip!.short}</span>
          </Tag>
        </span>
      ))}
      {waiting && (
        <span className="ar-team-why" data-testid="case-routing-note">{t(`teamScale.case.routing.${team.routing}`)}</span>
      )}
    </div>
  );
}

/**
 * In a person's row: a clock when a target of one of their chats is close ("12 min" left) or past
 * ("+25 min"), the most urgent one. A target with time to spare shows nothing: nothing needs doing.
 */
export function RowTarget({ threadIds }: { threadIds: number[] }) {
  const { t } = useApp();
  const targets = useTeamTargets();
  const urgent = threadIds
    .map((id) => rowUrgency(targets[String(id)]))
    .filter((item) => item !== null)
    .sort((a, b) => a.target.remaining_seconds - b.target.remaining_seconds)[0];
  if (!urgent) return null;
  const chip = targetChip(urgent.name, urgent.target, t);
  if (!chip) return null;
  const span = formatSpan(urgent.target.remaining_seconds, t);
  return (
    <span className="ar-team-rowchip" data-tone={chip.tone} title={chip.text} data-testid="row-target">
      <Clock aria-hidden="true" />
      <span className="sr-only">{chip.text}</span>
      <span aria-hidden="true">{urgent.late ? `+${span}` : span}</span>
    </span>
  );
}
