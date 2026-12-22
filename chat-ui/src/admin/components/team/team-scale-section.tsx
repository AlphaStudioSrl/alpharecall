/**
 * Impostazioni > Team, the Business part (team scale, 0.7.0): who gets a case when it opens
 * (the routing switch, the site's topics, what each person speaks and handles), the hours the
 * team works and its closed days, and the two targets with their warning. Everything saves at
 * once (owner pick 15): a switch or a select when changed, a text field when it is left or on
 * Enter (hooks/use-autosave); a person's ticks are saved as they are made.
 *
 * On another plan an administrator sees one note with what Business adds; nothing is asked.
 */
import { DateField } from "@/admin/components/shared/date-field";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Plus, Trash2, X } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { errorText, saveErrorText } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { useSaveNote } from "@/admin/lib/save-note";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { getLocale } from "@/admin/lib/datetime";
import { supportTeamAvailable } from "@/admin/lib/support-team";
import { dayProblem, readDay, writeDay, type DayHours } from "@/admin/lib/week-hours";
import { HoursEditor, hoursProblemKey } from "@/admin/components/content/hours-editor";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { Group, IconButton, Row, SelectPill, Status, Toggle } from "@/admin/components/shared/kit";
import { useTeamState, type MemberPatch } from "@/admin/hooks/use-team";
import { useAutosave } from "@/admin/hooks/use-autosave";
import {
  EMPTY_SETTINGS, WEEKDAYS, cleanHolidays, joinMinutes, languageName, languageOptions, settingsProblem, spanUnreadable, splitKeywords,
  splitMinutes, teamRows, type HoursMode, type SpanUnit, type TeamSettings, type TeamTopic, type TopicTargets, type Weekday,
} from "./team-model";
import "@/admin/components/assistant/assistant.css"; // .as-week (the hours editor)
import "./team.css";

const DAY_KEYS: Record<Weekday, string> = {
  mon: "conversions.monday", tue: "conversions.tuesday", wed: "conversions.wednesday", thu: "conversions.thursday",
  fri: "conversions.friday", sat: "conversions.saturday", sun: "conversions.sunday",
};
const WARNINGS = [50, 60, 70, 75, 80, 90];

/** What Business adds, for an administrator of a site on another plan. */
export function TeamScalePlanNote() {
  const { t } = useApp();
  // A band of the page like the others (title at the left), so the lock does not stretch across it.
  return (
    <Group label={t("teamScale.routing.title")}>
      <PlanLock plan="enterprise" text={t("planLock.teamScale")} testId="team-scale-plan-note" />
    </Group>
  );
}

const SPAN_ERROR = "team-targets-error";

/**
 * A duration typed as a number and a unit. Text that is no number ("1h") changes nothing: the field
 * is marked and `onUnreadable` tells the form, which saves nothing until it is fixed.
 */
function SpanField({ id, label, minutes, onChange, onUnreadable }: {
  id: string;
  label: string;
  minutes: number | null;
  onChange: (minutes: number | null) => void;
  onUnreadable: (id: string, on: boolean) => void;
}) {
  const { t } = useApp();
  const start = splitMinutes(minutes);
  const [value, setValue] = useState(start.value);
  const [unit, setUnit] = useState<SpanUnit>(start.unit);
  // The saved value came back different (a reload, a topic removed): show it.
  useEffect(() => {
    if (joinMinutes(value, unit) !== (minutes ?? null)) {
      const next = splitMinutes(minutes);
      setValue(next.value);
      setUnit(next.unit);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minutes]);
  const unreadable = spanUnreadable(value);
  useEffect(() => {
    if (!unreadable) return;
    onUnreadable(id, true);
    return () => onUnreadable(id, false);
  }, [id, unreadable, onUnreadable]);
  const send = (text: string, as: SpanUnit) => { if (!spanUnreadable(text)) onChange(joinMinutes(text, as)); };
  return (
    <span className="ar-team-span">
      <input
        id={id}
        className="ar-team-input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        maxLength={5}
        placeholder={t("teamScale.targets.none")}
        aria-label={label}
        aria-invalid={unreadable || undefined}
        aria-describedby={unreadable ? SPAN_ERROR : undefined}
        value={value}
        onChange={(e) => { setValue(e.target.value); send(e.target.value, unit); }}
      />
      <SelectPill
        aria-label={interpolate(t("teamScale.targets.unitOf"), { label })}
        value={unit}
        onValueChange={(next) => { setUnit(next); send(value, next); }}
        options={[{ value: "minutes", label: t("teamScale.targets.minutes") }, { value: "hours", label: t("teamScale.targets.hours") }]}
      />
    </span>
  );
}

function Ticks({ legend, options, ticked, disabled, onToggle }: {
  legend: string;
  options: { value: string; label: string }[];
  ticked: string[];
  disabled: boolean;
  onToggle: (value: string) => void;
}) {
  return (
    <fieldset className="ar-team-ticks">
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <button key={option.value} type="button" className="ar-team-tick ark-focus" aria-pressed={ticked.includes(option.value)}
            disabled={disabled} onClick={() => onToggle(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const toggled = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

export function TeamScaleSection() {
  const { t, licenseTier, isAdmin } = useApp();
  const planAllows = supportTeamAvailable(licenseTier);
  if (!isAdmin) return null;
  if (!planAllows) return <TeamScalePlanNote />;
  return <TeamScaleSettings t={t} />;
}

function TeamScaleSettings({ t }: { t: (key: string) => string }) {
  const { state, loading, failed, reload, saveSettings, saveMember } = useTeamState();
  const [draft, setDraft] = useState<TeamSettings>(EMPTY_SETTINGS);
  const [week, setWeek] = useState<Record<Weekday, DayHours>>(() => weekOf(EMPTY_SETTINGS));
  const [saved, setSaved] = useState("");
  // Bumped when the settings are read again from the server: the topics' word fields (uncontrolled) follow.
  const [reads, setReads] = useState(0);
  // The answer to our own save is not a reload: the draft keeps what was typed meanwhile.
  const ownSave = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const [busyMember, setBusyMember] = useState<number | null>(null);
  const [shownLanguages, setShownLanguages] = useState<number | null>(null);
  // New topics have no id and are keyed by position: after one is removed the rows are
  // drawn again, or the next new topic showed the removed one's words in its (uncontrolled) field.
  const [removals, setRemovals] = useState(0);
  // Removing a saved topic takes its words, its targets and people's choices with it: asked first.
  const [removeAsk, setRemoveAsk] = useState<ConfirmRequest | null>(null);
  // The target fields whose text is not a duration.
  const [unreadableSpans, setUnreadableSpans] = useState<ReadonlySet<string>>(() => new Set());
  const markSpan = useCallback((id: string, on: boolean) => setUnreadableSpans((prev) => {
    if (prev.has(id) === on) return prev;
    const next = new Set(prev);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  }), []);
  const note = useSaveNote();
  const locale = getLocale();

  const settings = state?.settings;
  useEffect(() => {
    if (!settings) return;
    if (ownSave.current) {
      ownSave.current = false;
      return;
    }
    setDraft(settings);
    setWeek(weekOf(settings));
    setSaved(JSON.stringify(bodyOf(settings, weekOf(settings))));
    setReads((n) => n + 1);
  }, [settings]);

  const body = useMemo<TeamSettings>(() => bodyOf(draft, week), [draft, week]);
  const snapshot = JSON.stringify(body);
  // Nothing is "changed" before the settings were read into the draft: in the render that brings them
  // the draft is still empty, and saving it would wipe the server's topics and hours.
  const spansUnreadable = unreadableSpans.size > 0;
  const dirty = !!settings && saved !== "" && (snapshot !== saved || spansUnreadable);
  // Each problem is said where it is: under the topics, the week or the targets.
  const topicsProblem = settingsProblem(draft);
  const oneDayProblem = draft.hours.mode === "custom" ? WEEKDAYS.map((day) => dayProblem(week[day])).find(Boolean) ?? null : null;
  const hoursProblem = oneDayProblem
    ?? (draft.hours.mode === "custom" && WEEKDAYS.every((day) => !week[day].open) ? "empty" : null);

  useAutosave({
    ref: root,
    snapshot,
    dirty,
    blocked: !!topicsProblem || !!hoursProblem || spansUnreadable,
    save: async () => {
      const sent = body;
      ownSave.current = true;
      try {
        const res = await saveSettings(sent);
        // New topics got their ids: the draft takes them, and what is saved is the body with them.
        const topics = res?.settings?.topics ?? [];
        const withIds = (list: TeamTopic[]) => list.map((topic) => topic.id ? topic
          : { ...topic, id: topics.find((own) => own.name.trim().toLowerCase() === topic.name.trim().toLowerCase())?.id ?? topic.id });
        if (!res?.settings) ownSave.current = false;
        setDraft((prev) => ({ ...prev, topics: withIds(prev.topics) }));
        setSaved(JSON.stringify({ ...sent, topics: withIds(sent.topics) }));
      } catch (err) {
        ownSave.current = false;
        toast.error(saveErrorText(err, t("teamScale.errors.save")));
        throw err;
      }
    },
  });

  if (state && state.available === false) return <TeamScalePlanNote />;
  if (loading && !state) {
    return <Group label={t("teamScale.routing.title")}><Row label={t("messages.loading")} /></Group>;
  }
  if (failed || !state || !settings) {
    return (
      <Group label={t("teamScale.routing.title")}>
        <Row label={t("teamScale.errors.load")}>
          <Button variant="secondary" onClick={() => void reload()}>{t("common.retry")}</Button>
        </Row>
      </Group>
    );
  }

  const patch = (next: Partial<TeamSettings>) => setDraft((prev) => ({ ...prev, ...next }));
  const setTopic = (index: number, next: Partial<TeamTopic>) =>
    patch({ topics: draft.topics.map((topic, i) => (i === index ? { ...topic, ...next } : topic)) });
  const setTargets = (next: Partial<TeamSettings["targets"]>) => patch({ targets: { ...draft.targets, ...next } });
  const setTopicTarget = (id: string, next: Partial<TopicTargets>) => {
    const before = draft.targets.by_topic[id] ?? { first_reply_minutes: null, resolution_minutes: null };
    setTargets({ by_topic: { ...draft.targets.by_topic, [id]: { ...before, ...next } } });
  };

  const rows = teamRows(state);
  const savedTopics = settings.topics.filter((topic) => topic.id);
  const tick = async (wpUserId: number, next: MemberPatch) => {
    setBusyMember(wpUserId);
    try {
      const job = saveMember(wpUserId, next);
      await (note ? note.track(job) : job);
    } catch (err) {
      toast.error(errorText(err, t("teamScale.errors.member")));
    } finally {
      setBusyMember(null);
    }
  };
  const addHoliday = (day: string) => {
    if (!day || draft.hours.holidays.length >= 60) return;
    patch({ hours: { ...draft.hours, holidays: cleanHolidays([...draft.hours.holidays, day]) } });
  };
  const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const removeTopic = (topic: TeamTopic, index: number) => {
    const drop = () => {
      setDraft((prev) => ({ ...prev, topics: prev.topics.filter((item, i) => (topic.id ? item.id !== topic.id : i !== index)) }));
      setRemovals((n) => n + 1);
    };
    if (!topic.id) {
      drop();
      return;
    }
    const name = settings.topics.find((own) => own.id === topic.id)?.name ?? topic.name;
    setRemoveAsk({
      title: interpolate(t("teamScale.topics.removeTitle"), { name }),
      description: t("teamScale.topics.removeBody"),
      confirmLabel: t("teamScale.topics.removeConfirm"),
      run: drop,
    });
  };
  // "Negli orari di apertura" can be picked with no opening hours set: the line under it then says what is missing.
  const modes: { value: HoursMode; label: string }[] = [
    { value: "always", label: t("teamScale.hours.always") },
    { value: "business", label: t("teamScale.hours.business") },
    { value: "custom", label: t("teamScale.hours.custom") },
  ];


  return (
    <div className="ark-split-groups" data-testid="team-scale-settings" ref={root}>
      {/* ─── Routing ─── */}
      <Group label={t("teamScale.routing.title")}>
        <Row label={t("teamScale.routing.switch")} help={t("teamScale.routing.switchDesc")} htmlFor="team-routing-switch">
          <Toggle id="team-routing-switch" checked={draft.routing_enabled} onCheckedChange={(routing_enabled) => patch({ routing_enabled })} />
        </Row>
        <div className="ar-team-block">
          <LabelWithHelp help={t("teamScale.topics.hint")} label={t("teamScale.topics.title")}><h3 className="ar-team-sub">{t("teamScale.topics.title")}</h3></LabelWithHelp>
          {draft.topics.length > 0 && (
            <ul className="ar-team-topics" data-testid="team-topics">
              {draft.topics.map((topic, index) => (
                <li key={`${index}-${removals}`}>
                  <input className="ar-team-input" type="text" maxLength={40} value={topic.name}
                    aria-label={interpolate(t("teamScale.topics.nameOf"), { n: index + 1 })}
                    placeholder={t("teamScale.topics.namePlaceholder")}
                    aria-invalid={!topic.name.trim() || undefined}
                    onChange={(e) => setTopic(index, { name: e.target.value })} />
                  <input className="ar-team-input" type="text" defaultValue={topic.keywords.join(", ")}
                    key={`${index}-${removals}-${reads}`}
                    aria-label={interpolate(t("teamScale.topics.wordsOf"), { name: topic.name || index + 1 })}
                    placeholder={t("teamScale.topics.wordsPlaceholder")}
                    onChange={(e) => setTopic(index, { keywords: splitKeywords(e.target.value) })} />
                  <IconButton icon={Trash2} size="sm" label={interpolate(t("teamScale.topics.remove"), { name: topic.name || index + 1 })}
                    onClick={() => removeTopic(topic, index)} />
                </li>
              ))}
            </ul>
          )}
          {topicsProblem && <span className="ar-field-error" role="alert">{t(topicsProblem)}</span>}
          <ConfirmDialog request={removeAsk} onClose={() => setRemoveAsk(null)} t={t} />
          <div>
            <Button variant="secondary" size="sm" disabled={draft.topics.length >= 12}
              onClick={() => patch({ topics: [...draft.topics, { name: "", keywords: [] }] })}>
              <Plus className="size-4" />
              {t("teamScale.topics.add")}
            </Button>
          </div>
        </div>
        <div>
          <div className="ar-team-block" style={{ paddingBottom: 0 }}>
            <LabelWithHelp help={t("teamScale.people.hint")} label={t("teamScale.people.title")}><h3 className="ar-team-sub">{t("teamScale.people.title")}</h3></LabelWithHelp>
          </div>
          {rows.length === 0 ? (
            <div className="ar-team-block"><p>{t("teamScale.people.none")}</p></div>
          ) : (
            <ul className="ar-team-people" data-testid="team-people">
              {rows.map((row) => {
                const busy = busyMember === row.wp_user_id;
                const current: MemberPatch = { languages: row.languages, topics: row.topics, auto_assign: row.auto_assign };
                const all = languageOptions(state.site_language, row.languages);
                const languages = shownLanguages === row.wp_user_id ? all : all.filter((code, i) => i < 4 || row.languages.includes(code));
                const switchId = `team-auto-${row.wp_user_id}`;
                return (
                  <li key={row.wp_user_id} className="ar-team-person" data-testid={`team-person-${row.wp_user_id}`}>
                    <div className="ar-team-person-head">
                      <span className="ar-team-person-name">{row.name || `#${row.wp_user_id}`}</span>
                      <Status tone={row.online ? "accent" : "mute"}>{t(row.online ? "teamScale.people.online" : "teamScale.people.offline")}</Status>
                      <span className="ar-team-person-meta">
                        {row.open_cases === 1 ? t("teamScale.people.openOne") : interpolate(t("teamScale.people.openMany"), { n: row.open_cases })}
                      </span>
                      <span className="ar-team-person-switch">
                        <label htmlFor={switchId}>{t("teamScale.people.takes")}</label>
                        <Toggle id={switchId} checked={row.auto_assign} disabled={busy}
                          onCheckedChange={(auto_assign) => void tick(row.wp_user_id, { ...current, auto_assign })} />
                      </span>
                    </div>
                    {row.auto_assign && (
                      <>
                        <Ticks legend={row.languages.length ? t("teamScale.people.languages") : t("teamScale.people.languagesAny")}
                          disabled={busy} ticked={row.languages}
                          options={[
                            ...languages.map((code) => ({ value: code, label: languageName(code, locale) })),
                            ...(languages.length < all.length ? [{ value: "+", label: t("teamScale.people.moreLanguages") }] : []),
                          ]}
                          onToggle={(code) => (code === "+" ? setShownLanguages(row.wp_user_id)
                            : void tick(row.wp_user_id, { ...current, languages: toggled(row.languages, code) }))} />
                        {savedTopics.length > 0 && (
                          <Ticks legend={row.topics.length ? t("teamScale.people.topics") : t("teamScale.people.topicsAny")}
                            disabled={busy} ticked={row.topics}
                            options={savedTopics.map((topic) => ({ value: topic.id!, label: topic.name }))}
                            onToggle={(id) => void tick(row.wp_user_id, { ...current, topics: toggled(row.topics, id) })} />
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Group>

      {/* ─── Hours ─── */}
      <Group label={t("teamScale.hours.title")}>
        <Row label={t("teamScale.hours.mode")}
          help={interpolate(t(`teamScale.hours.${draft.hours.mode}Desc`), { timezone: state.timezone ?? "" })}>
          <SelectPill aria-label={t("teamScale.hours.mode")} value={draft.hours.mode} options={modes}
            onValueChange={(mode) => patch({ hours: { ...draft.hours, mode } })} />
        </Row>
        {draft.hours.mode === "business" && !state.business_hours_set && (
          <div className="ar-team-block"><p role="status">{t("teamScale.hours.businessMissing")}</p></div>
        )}
        {draft.hours.mode === "custom" && (
          <div className="ar-team-week">
            <span id="as-hours-title" className="sr-only">{t("teamScale.hours.weekLabel")}</span>
            <HoursEditor
              days={WEEKDAYS.map((day) => ({ key: day, label: t(DAY_KEYS[day]) }))}
              value={week}
              onChange={(day, next) => setWeek((prev) => ({ ...prev, [day]: next }))}
              t={t}
            />
            {/* A day's own problem is already written on its row: here it is only announced. */}
            {hoursProblem && (
              <p className={oneDayProblem ? "sr-only" : "ar-field-error"} role="alert">{t(hoursProblemKey(hoursProblem))}</p>
            )}
          </div>
        )}
        {draft.hours.mode !== "always" && (
          <div className="ar-team-block">
            <LabelWithHelp help={t("teamScale.hours.holidaysHint")} label={t("teamScale.hours.holidays")}><h3 className="ar-team-sub">{t("teamScale.hours.holidays")}</h3></LabelWithHelp>
            {draft.hours.holidays.length > 0 && (
              <ul className="ar-team-days" data-testid="team-holidays">
                {draft.hours.holidays.map((day) => (
                  <li key={day}>
                    {longDay(day)}
                    <button type="button" className="ark-focus" aria-label={interpolate(t("teamScale.hours.holidayRemove"), { day: longDay(day) })}
                      onClick={() => patch({ hours: { ...draft.hours, holidays: draft.hours.holidays.filter((item) => item !== day) } })}>
                      <X aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="ar-team-inline">
              {/* The dashboard's calendar, not the browser's date input ("mm/dd/yyyy"): a picked day is added. */}
              {draft.hours.holidays.length < 60 && (
                <DateField value="" onChange={addHoliday} ariaLabel={t("teamScale.hours.holidayDay")} className="ar-date-add"
                  trigger={<><Plus aria-hidden="true" className="size-4" />{t("teamScale.hours.holidayAdd")}</>} />
              )}
            </div>
          </div>
        )}
      </Group>

      {/* ─── Targets ─── */}
      <Group label={t("teamScale.targets.title")}>
        <Row label={t("teamScale.targets.firstReply")} help={t("teamScale.targets.firstReplyDesc")} htmlFor="team-target-first">
          <SpanField id="team-target-first" label={t("teamScale.targets.firstReply")} minutes={draft.targets.first_reply_minutes}
            onUnreadable={markSpan} onChange={(first_reply_minutes) => setTargets({ first_reply_minutes })} />
        </Row>
        <Row label={t("teamScale.targets.resolution")} help={t("teamScale.targets.resolutionDesc")} htmlFor="team-target-resolution">
          <SpanField id="team-target-resolution" label={t("teamScale.targets.resolution")} minutes={draft.targets.resolution_minutes}
            onUnreadable={markSpan} onChange={(resolution_minutes) => setTargets({ resolution_minutes })} />
        </Row>
        <Row label={t("teamScale.targets.warning")} help={t("teamScale.targets.warningDesc")}>
          <SelectPill aria-label={t("teamScale.targets.warning")} value={String(draft.targets.warning_percent)}
            onValueChange={(value) => setTargets({ warning_percent: Number(value) })}
            options={[...new Set([...WARNINGS, draft.targets.warning_percent])].sort((a, b) => a - b)
              .map((n) => ({ value: String(n), label: interpolate(t("teamScale.targets.warningAt"), { n }) }))} />
        </Row>
        {savedTopics.length > 0 && (
          <Row label={t("teamScale.targets.advanced")} help={t("teamScale.targets.advancedDesc")} htmlFor="team-targets-advanced">
            <Toggle id="team-targets-advanced" checked={draft.targets.advanced} onCheckedChange={(advanced) => setTargets({ advanced })} />
          </Row>
        )}
        {draft.targets.advanced && savedTopics.length > 0 && (
          <div className="ar-team-block" data-testid="team-targets-by-topic">
            <div className="ar-team-bytopic">
              <span className="ar-team-th">{t("teamScale.targets.topic")}</span>
              <span className="ar-team-th">{t("teamScale.targets.firstReply")}</span>
              <span className="ar-team-th">{t("teamScale.targets.resolution")}</span>
              {savedTopics.map((topic) => {
                const own = draft.targets.by_topic[topic.id!];
                return [
                  <span key={`${topic.id}-n`} className="ar-team-topicname">{topic.name}</span>,
                  // A phone stacks the two fields: each then carries its column's name (team.css).
                  <span key={`${topic.id}-f`} className="ar-team-cell" data-label={t("teamScale.targets.firstReply")}>
                    <SpanField id={`team-target-first-${topic.id}`}
                      label={interpolate(t("teamScale.targets.firstReplyOf"), { name: topic.name })}
                      minutes={own?.first_reply_minutes ?? null} onUnreadable={markSpan} onChange={(first_reply_minutes) => setTopicTarget(topic.id!, { first_reply_minutes })} />
                  </span>,
                  <span key={`${topic.id}-r`} className="ar-team-cell" data-label={t("teamScale.targets.resolution")}>
                    <SpanField id={`team-target-resolution-${topic.id}`}
                      label={interpolate(t("teamScale.targets.resolutionOf"), { name: topic.name })}
                      minutes={own?.resolution_minutes ?? null} onUnreadable={markSpan} onChange={(resolution_minutes) => setTopicTarget(topic.id!, { resolution_minutes })} />
                  </span>,
                ];
              })}
            </div>
          </div>
        )}
        {spansUnreadable && (
          <div className="ar-team-block">
            <span id={SPAN_ERROR} className="ar-field-error" role="alert">{t("teamScale.errors.target")}</span>
          </div>
        )}
      </Group>

      {state.open_now === false && (
        <div className="ar-team-save">
          <span>{t("teamScale.hours.closedNow")}</span>
        </div>
      )}
    </div>
  );
}

/** What a save sends: the settings with the week as the editor writes it and the closed days cleaned. */
function bodyOf(draft: TeamSettings, week: Record<Weekday, DayHours>): TeamSettings {
  return {
    ...draft,
    hours: {
      ...draft.hours,
      week: Object.fromEntries(WEEKDAYS.map((day) => [day, writeDay(week[day])])) as Record<Weekday, string>,
      holidays: cleanHolidays(draft.hours.holidays),
    },
  };
}

function weekOf(settings: TeamSettings): Record<Weekday, DayHours> {
  return Object.fromEntries(WEEKDAYS.map((day) => [day, readDay(settings.hours.week?.[day])])) as Record<Weekday, DayHours>;
}
