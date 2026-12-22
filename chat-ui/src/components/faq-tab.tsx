"use client";

import * as React from "react";
import { useMemo, useState } from "react";
import { BookOpen, ChevronDown, MessageCircle, Search, X } from "lucide-react";
import { SafeMarkdown } from "@/components/safe-markdown";
import { markdownComponents } from "@/components/tambo/markdown-components";
import { getChatStrings } from "@/strings";

interface FaqEntry {
  id: number | string;
  question: string;
  answer: string;
  category?: string;
  category_id?: number | null;
  enabled?: boolean;
}

interface FaqTabProps {
  entries: FaqEntry[];
  /** Sends the question to the chat ("Chiedi in chat" under an answer). */
  onAskAbout?: (question: string) => void;
  /** An answer is being written: a second question cannot be sent yet. */
  askDisabled?: boolean;
  /** Back to the chat composer ("Non trovi? Chiedi a ..."). */
  onOpenChat?: () => void;
  /** The assistant's name for the bottom call to action. */
  assistantName?: string;
  /** False while the tab is kept mounted but hidden: its scroll is given back when it returns. */
  active?: boolean;
  className?: string;
}

/** Longer than any --ar-duration the widget offers: the entrance is over by then even without animationend. */
const INTRO_MS = 1200;

/**
 * The FAQ as the chat's quiet second tab: search first, then every topic as a
 * group of questions that open in place. Every answer can continue in the chat
 * so nobody hits a dead end.
 */
export function FaqTab({ entries, onAskAbout, askDisabled = false, onOpenChat, assistantName, active = true, className }: FaqTabProps) {
  const strings = getChatStrings();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<FaqEntry["id"] | null>(null);
  const baseId = React.useId();
  // The fade-in is the tab's entrance only. Groups that come back when a search widens, or the
  // whole list shown again after a trip to the chat, appear in place instead of replaying it.
  const [intro, setIntro] = useState(true);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const fadeIn = intro ? " ar-faq-fade-in" : "";
  // Hidden with display:none the list may lose its scroll offset: keep it, give it back on return.
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const scrollTop = React.useRef(0);
  const wasActive = React.useRef(active);
  React.useLayoutEffect(() => {
    const returning = active && !wasActive.current;
    wasActive.current = active;
    if (!returning) return;
    setIntro(false);
    if (scrollRef.current) scrollRef.current.scrollTop = scrollTop.current;
  }, [active]);

  const visible = useMemo(() => entries.filter((e) => e.enabled !== false), [entries]);
  const categoryOf = React.useCallback(
    (e: FaqEntry) => e.category?.trim() || strings.faqGeneralCategory,
    [strings.faqGeneralCategory],
  );

  const query = search.trim().toLowerCase();
  const matches = useMemo(
    () => (query
      ? visible.filter((e) => e.question.toLowerCase().includes(query) || e.answer.toLowerCase().includes(query))
      : visible),
    [visible, query],
  );

  const groups = useMemo(() => {
    const map = new Map<string, FaqEntry[]>();
    for (const entry of matches) {
      const cat = categoryOf(entry);
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(entry);
    }
    return [...map.entries()]
      .map(([name, items]) => ({ name, items }))
      // Topics keep the order the tenant wrote them in; uncategorized goes last.
      .sort((a, b) => Number(a.name === strings.faqGeneralCategory) - Number(b.name === strings.faqGeneralCategory));
  }, [matches, categoryOf, strings.faqGeneralCategory]);

  const askLabel = strings.faqAskAssistant.replace("{name}", assistantName || strings.assistantFallbackName);

  if (visible.length === 0) {
    return (
      <div className={`ar-faq ar-faq--empty${fadeIn} ${className || ""}`}>
        <BookOpen aria-hidden="true" className="ar-faq-empty-icon" />
        <p className="ar-faq-empty-title">{strings.faqEmptyTitle}</p>
        <p className="ar-faq-empty-text">{strings.faqEmptyDesc}</p>
      </div>
    );
  }

  return (
    <div className={`ar-faq ${className || ""}`}>
      <div className="ar-faq-scroll" ref={scrollRef}
        onScroll={(event) => { scrollTop.current = event.currentTarget.scrollTop; }}>
        <div className="ar-faq-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Escape empties a search first; on an empty box it closes the chat, as anywhere in the panel.
              if (e.key !== "Escape" || !search) return;
              e.preventDefault();
              e.stopPropagation();
              setSearch("");
            }}
            aria-label={strings.faqSearchPlaceholder}
            placeholder={strings.faqSearchPlaceholder}
          />
          {search ? (
            <button type="button" className="ar-faq-clear" onClick={() => setSearch("")} aria-label={strings.faqClearSearch}>
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {query ? (
          <p className="ar-faq-count" role="status">
            {matches.length === 1
              ? strings.faqResultsCountOne
              : matches.length
                ? strings.faqResultsCount.replace("{n}", String(matches.length))
                : strings.faqNoResults}
          </p>
        ) : null}

        {groups.map((group, groupIndex) => {
          const headingId = `${baseId}-g${groupIndex}`;
          const titled = groups.length > 1 || group.name !== strings.faqGeneralCategory;
          return (
            <section key={group.name} className={`ar-faq-group${fadeIn}`}
              aria-labelledby={titled ? headingId : undefined} aria-label={titled ? undefined : group.name}>
              {titled ? (
                <h3 id={headingId} className="ar-faq-group-title">{group.name}</h3>
              ) : null}
              <ul className="ar-faq-list">
                {group.items.map((entry) => {
                  const expanded = openId === entry.id;
                  const panelId = `${baseId}-a${groupIndex}-${String(entry.id).replace(/[^\w-]/g, "")}`;
                  return (
                    <li key={entry.id} className="ar-faq-item" data-open={expanded ? "true" : undefined}>
                      <button type="button" className="ar-faq-question" aria-expanded={expanded} aria-controls={panelId}
                        onClick={() => setOpenId(expanded ? null : entry.id)}>
                        <span>{entry.question}</span>
                        <ChevronDown aria-hidden="true" />
                      </button>
                      {expanded ? (
                        <div id={panelId} role="region" aria-label={entry.question} className="ar-faq-answer">
                          <div className="ar-faq-answer-text">
                            <SafeMarkdown components={markdownComponents}>{entry.answer}</SafeMarkdown>
                          </div>
                          {onAskAbout ? (
                            <button type="button" className="ar-faq-ask" disabled={askDisabled} onClick={() => onAskAbout(entry.question)}>
                              <MessageCircle aria-hidden="true" />{strings.faqAskAbout}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {onOpenChat ? (
        <div className="ar-faq-footer">
          <button type="button" className="ar-faq-cta" onClick={onOpenChat}>
            <MessageCircle aria-hidden="true" />{askLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
