import { useEffect, useRef } from "react";
import { useApp } from "@/admin/app-context";
import type { PreviewFocus } from "./preview-focus";

/**
 * Personalizzazione's settings as five topics behind a tab row, one on screen at
 * a time (owner, 2026-12-09: the one-column page with every group "feels insanely
 * overwhelming"; picked tabs over summary rows, essentials-first and
 * click-the-preview, built and compared live in a picker).
 */
export type TopicKey = "look" | "identity" | "welcome" | "launcher" | "behaviour";

export interface CustomizerTopic {
  key: TopicKey;
  /** The topic's full name (the tab panel's label). */
  label: string;
  /** The tab's text. */
  short: string;
  /** What the preview shows when the tab is opened. */
  focus: PreviewFocus["target"];
  body: React.ReactNode;
}

export function CustomizerTabs({ head, topics, active, onSelect }: {
  head: React.ReactNode;
  topics: CustomizerTopic[];
  active: TopicKey;
  onSelect: (key: TopicKey) => void;
}) {
  const { t } = useApp();
  const current = topics.find((x) => x.key === active) ?? topics[0];
  const row = useRef<HTMLDivElement>(null);
  // Only the row scrolls: on a phone the tabs sit below the preview and scrollIntoView would move the page.
  useEffect(() => {
    const box = row.current?.getBoundingClientRect();
    const tab = document.getElementById(`we-tab-${current.key}`)?.getBoundingClientRect();
    if (!row.current || !box || !tab) return;
    // 24px: the faded end of the row (widget-editor.css .we-tabs).
    if (tab.right > box.right - 24) row.current.scrollLeft += tab.right - box.right + 24;
    else if (tab.left < box.left) row.current.scrollLeft -= box.left - tab.left;
  }, [current.key]);
  const select = (key: TopicKey) => {
    onSelect(key);
    requestAnimationFrame(() => document.getElementById(`we-tab-${key}`)?.focus());
  };
  return (
    <>
      {head}
      <div ref={row} className="we-tabs" role="tablist" aria-label={t("widget.editor.layout.topics")}
        onKeyDown={(event) => {
          // Arrow keys move between tabs, as a tab list should.
          const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          const i = topics.findIndex((x) => x.key === current.key);
          select(topics[(i + step + topics.length) % topics.length].key);
        }}>
        {topics.map((topic) => (
          <button key={topic.key} id={`we-tab-${topic.key}`} type="button" role="tab"
            aria-selected={topic.key === current.key} aria-controls={`we-topic-${topic.key}`}
            tabIndex={topic.key === current.key ? 0 : -1}
            className="we-tab" data-active={topic.key === current.key || undefined}
            onClick={() => onSelect(topic.key)}>
            {topic.short}
          </button>
        ))}
      </div>
      {/* Every panel stays mounted, the others hidden: a field holding a draft (a held
          empty title, a margin being typed) keeps it across a tab switch. */}
      {topics.map((topic) => (
        <div key={topic.key} id={`we-topic-${topic.key}`} className="we-topic" role="tabpanel"
          aria-labelledby={`we-tab-${topic.key}`} hidden={topic.key !== current.key}>
          {topic.body}
        </div>
      ))}
    </>
  );
}
