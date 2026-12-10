"use client";

import * as React from "react";
import { Check, ChevronLeft } from "lucide-react";
import type {
  QuestionFlowProps,
  QuestionFlowReceiptProps,
  QuestionFlowUpfrontProps,
  QuestionFlowOption,
} from "./schema";
import { cardCopy } from "@/lib/card-copy";
import { moveRadioFocus, radioTabIndex } from "@/components/generative-ui/radio-keys";
import { DrawnCheck, useAutoHeight } from "@/lib/card-motion";

const DoneMark = () => <span className="ar-flow-done-mark" aria-hidden="true"><DrawnCheck /></span>;

type Step = {
  id: string;
  title: string;
  description?: string;
  options: QuestionFlowOption[];
  selectionMode: "single" | "multi";
};

type Answer = { question: string; value: string };

// "Altro", "Altro...", "Altro (specifica)", "Other: please say": a free-text
// option. "Altri orari", "Altra sede", "Other services" are ordinary choices.
const OTHER = /^(altro|altra|altri|altre|other|something else)(?:[\s.…!?]*|\s*[:,(\-–].*)$/i;

export function getQuestionFlowStepIds(id: string, stepKey: string) {
  const safeId = encodeURIComponent(id).replace(/%/g, "_");
  const safeStepKey = encodeURIComponent(stepKey).replace(/%/g, "_");
  return {
    titleId: `${safeId}-${safeStepKey}-title`,
    descriptionId: `${safeId}-${safeStepKey}-description`,
  };
}

function QuestionFlowReceipt({ id, choice, className }: QuestionFlowReceiptProps) {
  return (
    <section className={`ar-card ar-flow-card ar-m-card${className ? ` ${className}` : ""}`} data-slot="question-flow"
      data-tool-ui-id={id} data-receipt="true" role="status" aria-label={choice.title}>
      <div className="ar-card-head">
        <DoneMark />
        <div className="ar-card-heading"><h3 className="ar-card-title">{choice.title}</h3></div>
      </div>
      <dl className="ar-fields ar-flow-sum" data-stagger>
        {choice.summary.map((item, index) => (
          <div key={index} className="ar-field ar-field--static">
            <dt className="ar-field-label">{item.label}</dt>
            <dd className="ar-field-value">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function OptionRow({ option, checked, multi, tabIndex, onToggle, index }: {
  option: QuestionFlowOption;
  checked: boolean;
  multi: boolean;
  tabIndex: number;
  index: number;
  onToggle: () => void;
}) {
  return (
    <button type="button" role={multi ? "checkbox" : "radio"} aria-checked={checked} className="ar-option"
      data-index={index} tabIndex={multi ? 0 : tabIndex} disabled={option.disabled} onClick={onToggle}>
      {option.icon ? <span className="ar-option-icon" aria-hidden="true">{option.icon}</span> : null}
      <span className="ar-option-text">
        <b>{option.label}</b>
        {option.description ? <small>{option.description}</small> : null}
      </span>
      <span className="ar-option-radio" aria-hidden="true">{checked ? <Check className="ar-m-pop" /> : null}</span>
    </button>
  );
}

/**
 * Guided questions, answered in the thread: a card titled by the question
 * itself, with where the visitor is ("Domanda 2", or "Domanda 2 di 3" with a
 * bar when every question came at once), the options, a box for "Altro" and,
 * past the first question, a way back. Once answered the card keeps a receipt.
 * A question one answer per turn (clarify) gets its number from the server.
 */
function QuestionFlowSteps(props: Exclude<QuestionFlowProps, QuestionFlowReceiptProps>) {
  const copy = cardCopy();
  const steps = React.useMemo<Step[]>(() => {
    if ("steps" in props && props.steps) {
      return props.steps.map((s) => ({ ...s, selectionMode: s.selectionMode || "single" }));
    }
    const p = props as Extract<QuestionFlowProps, { step: number }>;
    return [{ id: `step-${p.step}`, title: p.title, description: p.description, options: p.options, selectionMode: p.selectionMode || "single" }];
  }, [props]);
  const progressiveStep = "step" in props && typeof props.step === "number" ? props.step : null;
  // One question per turn: how many there will be is not known yet.
  const total = progressiveStep ? null : steps.length;

  const [index, setIndex] = React.useState(0);
  // Which way the question body slides in: forward from the right, back from the left.
  const [dir, setDir] = React.useState<1 | -1>(1);
  const [outer, inner] = useAutoHeight<HTMLElement>();
  const [selected, setSelected] = React.useState<Record<string, string[]>>(() =>
    "defaultValue" in props && props.defaultValue ? { [steps[0].id]: props.defaultValue } : {});
  const [other, setOther] = React.useState<Record<string, string>>({});
  const [answers, setAnswers] = React.useState<Answer[] | null>(null);
  const questionId = React.useId();
  const otherId = React.useId();

  const step = steps[Math.min(index, steps.length - 1)];
  const chosen = selected[step.id] || [];
  const multi = step.selectionMode === "multi";
  const otherPicked = chosen.some((idv) => OTHER.test(step.options.find((o) => o.id === idv)?.label || ""));
  const otherText = (other[step.id] || "").trim();
  const ready = chosen.length > 0 && (!otherPicked || otherText.length > 0);
  const last = index >= steps.length - 1;
  const stepNumber = progressiveStep ?? index + 1;
  const progress = total && total > 1
    ? copy.flowQuestionOf(stepNumber, total)
    : progressiveStep && (props.showProgress || progressiveStep > 1) ? copy.flowQuestion(progressiveStep) : "";

  const toggle = (optionId: string) => {
    setSelected((current) => {
      const list = current[step.id] || [];
      if (!multi) return { ...current, [step.id]: [optionId] };
      return { ...current, [step.id]: list.includes(optionId) ? list.filter((x) => x !== optionId) : [...list, optionId] };
    });
  };

  const answerText = (s: Step) => {
    const ids = selected[s.id] || [];
    return ids
      .map((idv) => {
        const label = s.options.find((o) => o.id === idv)?.label || "";
        return OTHER.test(label) ? (other[s.id] || "").trim() || label : label;
      })
      .filter(Boolean)
      .join(", ");
  };

  const focusQuestion = () => {
    window.requestAnimationFrame(() => document.getElementById(questionId)?.focus({ preventScroll: true }));
  };

  const next = async () => {
    if (!ready) return;
    if (!last) {
      setDir(1);
      setIndex((i) => i + 1);
      focusQuestion();
      return;
    }
    const result = steps.map((s) => ({ question: s.title, value: answerText(s) }));
    setAnswers(result);
    if ("steps" in props && props.steps) {
      await (props as QuestionFlowUpfrontProps).onComplete?.(Object.fromEntries(steps.map((s) => [s.id, selected[s.id] || []])));
    } else {
      await (props as Extract<QuestionFlowProps, { step: number }>).onSelect?.(selected[step.id] || []);
    }
    props.onAnswer?.(result.length === 1 ? result[0].value : result.map((a) => `${a.question}: ${a.value}`).join("\n"));
  };

  const back = () => {
    if (index > 0) { setDir(-1); setIndex((i) => i - 1); focusQuestion(); return; }
    if ("onBack" in props && props.onBack) props.onBack();
  };

  if (answers) {
    return (
      <section className={`ar-card ar-flow-card ar-m-card${props.className ? ` ${props.className}` : ""}`} data-slot="question-flow"
        data-tool-ui-id={props.id} data-receipt="true" role="status">
        <div className="ar-card-head">
          <DoneMark />
          <div className="ar-card-heading">
            {answers.length === 1 ? (
              <>
                <h3 className="ar-card-title">{answers[0].value}</h3>
                <p className="ar-card-sub">{answers[0].question}</p>
              </>
            ) : (
              <h3 className="ar-card-title">{copy.flowAnswered}</h3>
            )}
          </div>
        </div>
        {answers.length > 1 ? (
          <dl className="ar-fields ar-flow-sum" data-stagger>
            {answers.map((a, i) => (
              <div key={i} className="ar-field ar-field--static">
                <dt className="ar-field-label">{a.question}</dt>
                <dd className="ar-field-value">{a.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>
    );
  }

  const showBack = !props.stale && (index > 0 || ("onBack" in props && !!props.onBack));
  // Segments: one per question (all known), or one per question so far in a guided run.
  const segments = total && total > 1 ? total : progressiveStep && progress ? progressiveStep : 0;
  const filled = (total ? index : (progressiveStep ?? 1) - 1) + (chosen.length > 0 && !props.stale ? 1 : 0);

  return (
    <section ref={outer} className={`ar-card ar-flow-card ar-m-card${props.className ? ` ${props.className}` : ""}`} data-slot="question-flow"
      data-tool-ui-id={props.id} aria-labelledby={questionId} data-stale={props.stale ? "true" : undefined}>
      <div ref={inner} className="ar-flow-inner">
        {progress || showBack ? (
          <div className="ar-flow-meta">
            {showBack ? (
              <button type="button" className="ar-flow-back" aria-label={copy.flowBack} onClick={back}>
                <ChevronLeft aria-hidden="true" />
              </button>
            ) : null}
            {segments ? (
              <div className="ar-flow-prog" role="progressbar" aria-valuemin={0} aria-valuemax={segments} aria-valuenow={Math.min(filled, segments)}
                aria-label={progress}>
                {Array.from({ length: segments }, (_, i) => <i key={i} data-fill={i < filled ? "true" : "false"} />)}
              </div>
            ) : null}
            {progress ? <small className="ar-flow-step">{progress}</small> : null}
          </div>
        ) : null}
        <div className="ar-flow-body" key={step.id} data-dir={dir}>
          <div className="ar-card-heading">
            <h3 id={questionId} className="ar-card-title ar-flow-title" tabIndex={-1}>{step.title}</h3>
            {step.description ? <p className="ar-card-sub">{step.description}</p> : null}
          </div>
          {props.stale ? null : (
            <>
              {multi ? <p className="ar-note ar-note--start">{copy.flowMulti}</p> : null}
              <div className="ar-options" role={multi ? "group" : "radiogroup"} aria-labelledby={questionId} data-stagger
                onKeyDown={multi ? undefined : (event) => moveRadioFocus(event, (el) => {
                  const option = step.options[Number(el.dataset.index)];
                  if (option) toggle(option.id);
                })}>
                {step.options.map((option, i) => {
                  const checked = chosen.includes(option.id);
                  return (
                    <OptionRow key={option.id} option={option} index={i} checked={checked} multi={multi}
                      tabIndex={radioTabIndex(checked, i, chosen.length > 0)} onToggle={() => toggle(option.id)} />
                  );
                })}
              </div>
              {otherPicked ? (
                <label className="ar-field ar-m-in" htmlFor={otherId}>
                  <span className="ar-field-label">{copy.flowOther}</span>
                  <textarea id={otherId} rows={2} value={other[step.id] || ""} autoFocus
                    onChange={(e) => setOther((v) => ({ ...v, [step.id]: e.target.value }))} />
                </label>
              ) : null}
            </>
          )}
        </div>
        {props.stale ? null : (
          <button type="button" className="ar-btn ar-btn--primary" disabled={!ready} onClick={() => { void next(); }}>
            {last ? (steps.length > 1 ? copy.flowDone : copy.flowNext) : copy.flowNext}
          </button>
        )}
      </div>
    </section>
  );
}

export function QuestionFlow(props: QuestionFlowProps) {
  if ("choice" in props && props.choice) {
    return <QuestionFlowReceipt {...(props as QuestionFlowReceiptProps)} />;
  }
  return <QuestionFlowSteps {...(props as Exclude<QuestionFlowProps, QuestionFlowReceiptProps>)} />;
}
