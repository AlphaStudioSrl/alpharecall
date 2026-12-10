import * as React from "react";
import { ChevronDown } from "lucide-react";
import { SafeMarkdown } from "@/components/safe-markdown";
import { markdownComponents } from "@/components/tambo/markdown-components";
import { cardCopy } from "@/lib/card-copy";

export type FaqListItem = { question: string; answer: string; category?: string | null };

type FaqListCardProps = {
  component: { title?: unknown; items?: unknown };
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The entries worth a row: a question and its answer, both written. */
export function faqListItems(items: unknown): FaqListItem[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const question = text(record.question);
    const answer = text(record.answer);
    if (!question || !answer) return [];
    const category = text(record.category);
    return [{ question, answer, category: category || null }];
  });
}

/**
 * The FAQ entries faq_search found, as a compact accordion: one row per question,
 * one answer open at a time, the answer written in markdown like the chat's
 * replies. The topic sits under the question as quiet metadata when it has one.
 */
export function FaqListCard({ component }: FaqListCardProps) {
  const copy = cardCopy();
  const items = faqListItems(component.items);
  const [open, setOpen] = React.useState<number | null>(null);
  const baseId = React.useId();
  if (!items.length) return null;
  const title = text(component.title) || copy.faqTitle;

  return (
    <section className="ar-card ar-faqc ar-m-card" aria-label={title}>
      <div className="ar-card-heading">
        <h3 className="ar-card-title">{title}</h3>
        <p className="ar-card-sub">{copy.faqCount(items.length)}</p>
      </div>
      <ul className="ar-faqc-list" data-stagger="">
        {items.map((item, index) => {
          const expanded = open === index;
          const answerId = `${baseId}-a${index}`;
          return (
            <li key={`${index}-${item.question}`} className="ar-faqc-item" data-open={expanded ? "true" : undefined}>
              <button type="button" className="ar-faqc-q" aria-expanded={expanded} aria-controls={answerId}
                onClick={() => setOpen(expanded ? null : index)}>
                <span className="ar-faqc-qtext">
                  <span>{item.question}</span>
                  {item.category ? <span className="ar-faqc-cat">{item.category}</span> : null}
                </span>
                <ChevronDown aria-hidden="true" />
              </button>
              {expanded ? (
                <div id={answerId} role="region" aria-label={item.question} className="ar-faqc-a">
                  <SafeMarkdown components={markdownComponents}>{item.answer}</SafeMarkdown>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
