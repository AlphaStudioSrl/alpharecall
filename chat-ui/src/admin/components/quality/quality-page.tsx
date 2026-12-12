/**
 * Addestramento > Qualità delle risposte (0.6.0).
 *
 * Three sections, top to bottom, each hidden when it has nothing to say:
 *   Pagine lette          the index: read, without text, not read, over the plan; the last
 *                         read of the site and the pages changed in WordPress since then
 *   Fonti da controllare  pages answers were drawn from that are gone or unchanged for a year
 *   Domande di prova      a question and the page that should answer it, run again after
 *                         every sync; a regression apart from one that never passed; the
 *                         suggestions to tick; the upsell on the free trial
 * Data and rules: hooks/use-quality.ts, quality-model.ts.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { errorText } from "@/admin/lib/api";
import { formatDate, formatNumber, formatRelativeTime } from "@/admin/lib/format";
import { interpolate } from "@/admin/lib/i18n";
import { useNavigate } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { assistantName } from "@/admin/components/assistant/shared";
import { IconButton, PageHead, SearchField, Stat, Tag } from "@/admin/components/shared/kit";
import { PageSkeleton } from "@/admin/components/shared/loading-skeleton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ExternalLink, Loader2, Pencil, Plus, RefreshCw, X } from "@/components/icons";
import { searchPages, useQuality, useSuggestions, type KeepItem } from "@/admin/hooks/use-quality";
import {
  MAX_QUESTION_CHARS, addProblem, changedText, failureText, groupQuestions, indexHasProblems, lastRunLine, originText,
  pageName, roomLeft, shortUrl, staleText, staleUse, summaryLine,
  type IndexHealth, type PageRef, type StaleSource, type Suggestion, type TestQuestion, type TestsBlock,
} from "./quality-model";
import "./quality.css";

const PREVIEW = 5;
type T = (key: string) => string;

export function QualityPage() {
  const { t, settings } = useApp();
  const name = assistantName(settings, t("assistant.common.fallbackName"));
  const quality = useQuality();
  const { data, loading, failed } = quality;

  return (
    <div className="as-page aq-page">
      <PageHead title={t("quality.head.title")} subtitle={interpolate(t("quality.head.subtitle"), { name })} />
      {loading && !data ? (
        <PageSkeleton />
      ) : failed && !data ? (
        <div className="aq-note" role="alert">
          <p>{t("quality.loadFailed")}</p>
          <Button variant="secondary" size="sm" onClick={() => void quality.reload(true)}>{t("quality.retry")}</Button>
        </div>
      ) : data ? (
        <>
          <IndexSection index={data.index} t={t} />
          <StaleSection sources={data.stale.sources} days={data.stale.used_days} name={name} onReviewed={quality.reviewed} t={t} />
          <TestsSection tests={data.tests} quality={quality} t={t} />
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Pagine lette                                                       */
/* ------------------------------------------------------------------ */

function PageLink({ page, className }: { page: PageRef; className?: string }) {
  if (!page.url) return <span className={className}>{pageName(page)}</span>;
  return (
    <a className={cn("aq-link", className)} href={page.url} target="_blank" rel="noopener noreferrer" title={shortUrl(page.url)}>
      {pageName(page)}
    </a>
  );
}

function Foldable<V>({ items, render, t }: { items: V[]; render: (item: V, index: number) => React.ReactNode; t: T }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, PREVIEW);
  return (
    <>
      <ul className="aq-list">{shown.map(render)}</ul>
      {items.length > PREVIEW && (
        <Button variant="ghost" size="sm" className="aq-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t("quality.showFewer") : interpolate(t("quality.showAll"), { n: formatNumber(items.length) })}
        </Button>
      )}
    </>
  );
}

function IndexSection({ index, t }: { index: IndexHealth; t: T }) {
  const navigate = useNavigate();
  const changed = changedText(t, index);
  const status = index.syncing ? t("quality.index.syncing")
    : index.never_synced ? t("quality.index.neverSynced")
    : index.last_sync_at ? interpolate(t("quality.index.lastSync"), { when: formatRelativeTime(index.last_sync_at) }) : "";
  return (
    <section className="as-section" aria-labelledby="aq-index-title" data-testid="quality-index">
      <div className="as-section-head">
        <h2 id="aq-index-title" className="as-section-title">{t("quality.index.title")}</h2>
        <span className="as-spacer" />
        {status && <span className="aq-meta">{status}</span>}
      </div>
      <div className="aq-stats">
        <Stat value={formatNumber(index.indexed)} label={t("quality.index.indexed")} size="mid" />
        <Stat value={formatNumber(index.empty)} label={t("quality.index.empty")} size="mid" className={cn(index.empty === 0 && "aq-zero")} />
        <Stat value={formatNumber(index.failed)} label={t("quality.index.failed")} size="mid" className={cn(index.failed > 0 ? "aq-bad" : "aq-zero")} />
        <Stat value={formatNumber(index.skipped)} label={t("quality.index.skippedLabel")} size="mid" className={cn(index.skipped === 0 && "aq-zero")} />
      </div>

      {index.last_sync_failed && (
        <p className="aq-line aq-line-warn"><AlertTriangle aria-hidden="true" />{t("quality.index.lastFailed")}</p>
      )}
      {!indexHasProblems(index) && !index.never_synced && !index.syncing && (
        <p className="aq-line aq-line-ok"><CheckCircle2 aria-hidden="true" />{t("quality.index.allGood")}</p>
      )}

      {changed && (
        <div className="aq-card" data-testid="quality-changed">
          <div className="aq-card-text">
            <h3 className="aq-card-title">{changed}</h3>
            <p>{index.sync_scheduled ? t("quality.index.changedScheduled") : t("quality.index.changedHint")}</p>
            {(index.changed_pages?.length ?? 0) > 0 && (
              <p className="aq-names">
                {index.changed_pages!.map((page, i) => (
                  <span key={page.url || i}><PageLink page={page} />{i < index.changed_pages!.length - 1 ? ", " : ""}</span>
                ))}
                {(index.changed_since_sync ?? 0) > index.changed_pages!.length && " ..."}
              </p>
            )}
          </div>
          <Button variant="secondary" size="sm" disabled={index.syncing} onClick={() => navigate("assistente/contenuti", { intent: "sync" })}>
            <RefreshCw className="size-4" />
            {t("quality.index.syncNow")}
          </Button>
        </div>
      )}

      {index.failed > 0 && (
        <div className="aq-group" data-testid="quality-failed">
          <h3 className="aq-group-title">{t("quality.index.failedTitle")}</h3>
          <p className="aq-group-hint">{t("quality.index.failedHint")}</p>
          <Foldable
            items={index.failed_pages}
            t={t}
            render={(page, i) => (
              <li key={`${page.url}-${i}`} className="aq-item">
                <span className="aq-item-main">
                  {page.url ? <PageLink page={{ url: page.url, title: "" }} /> : <span className="as-muted">{t("quality.index.unknownPage")}</span>}
                </span>
                <Tag tone="warn">{t(`quality.index.reasons.${page.reason}`)}</Tag>
              </li>
            )}
          />
        </div>
      )}

      {index.empty > 0 && (
        <div className="aq-group" data-testid="quality-empty">
          <h3 className="aq-group-title">{t("quality.index.emptyTitle")}</h3>
          <p className="aq-group-hint">{t("quality.index.emptyHint")}</p>
          <Foldable
            items={index.empty_pages}
            t={t}
            render={(page, i) => (
              <li key={`${page.url}-${i}`} className="aq-item">
                <span className="aq-item-main"><PageLink page={page} /></span>
                <span className="aq-url">{shortUrl(page.url)}</span>
              </li>
            )}
          />
        </div>
      )}

      {index.skipped > 0 && (
        <div className="aq-card" data-testid="quality-skipped">
          <div className="aq-card-text">
            <p className="aq-card-plain">
              {interpolate(t(index.skipped === 1 ? "quality.index.skippedOne" : "quality.index.skipped"), {
                n: formatNumber(index.skipped), quota: formatNumber(index.page_quota ?? index.indexed),
              })}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate("impostazioni/piano")}>
            {t("quality.index.skippedCta")}
            <ArrowRight className="size-4" />
          </Button>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Fonti da controllare                                               */
/* ------------------------------------------------------------------ */

function StaleSection({ sources, days, name, onReviewed, t }: {
  sources: StaleSource[]; days: number; name: string; onReviewed: (source: StaleSource) => Promise<void>; t: T;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (sources.length === 0) return null;
  const review = async (source: StaleSource) => {
    setBusy(source.url);
    try {
      await onReviewed(source);
      toast(t("quality.stale.reviewedToast"));
    } catch (err) {
      toast.error(errorText(err, t("quality.stale.reviewFailed")));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="as-section" aria-labelledby="aq-stale-title" data-testid="quality-stale">
      <div className="as-section-head">
        <h2 id="aq-stale-title" className="as-section-title">{t("quality.stale.title")}</h2>
        <Tag tone="warn">{sources.length}</Tag>
      </div>
      <p className="aq-hint">{interpolate(t("quality.stale.hint"), { name, days })}</p>
      <ul className="ark-rows ark-on-fill aq-rows">
        {sources.map((source) => (
          <li key={source.url} className="aq-row">
            <span className="aq-row-text">
              <b><PageLink page={source} /></b>
              <small>
                <Tag tone={source.kind === "gone" ? "red" : "warn"}>{staleText(t, source)}</Tag>
                <span>{staleUse(t, source)}</span>
              </small>
              <small className="aq-help">{t(source.kind === "gone" ? "quality.stale.goneHelp" : "quality.stale.oldHelp")}</small>
            </span>
            <span className="aq-row-actions">
              {source.kind === "old" && (
                <IconButton icon={ExternalLink} size="sm" label={`${t("quality.stale.open")}: ${pageName(source)}`}
                  onClick={() => window.open(source.url, "_blank", "noopener,noreferrer")} />
              )}
              <Button variant="secondary" size="sm" className="as-btn-sm aq-on-panel" disabled={busy === source.url} onClick={() => void review(source)}>
                {busy === source.url ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" />}
                {t("quality.stale.reviewed")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Domande di prova                                                   */
/* ------------------------------------------------------------------ */

type Quality = ReturnType<typeof useQuality>;

function TestsSection({ tests, quality, t }: { tests: TestsBlock; quality: Quality; t: T }) {
  const navigate = useNavigate();
  const [running, setRunning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<TestQuestion | null>(null);
  // Bumped when the kept list changes, so the suggestions are read again.
  const [version, setVersion] = useState(0);
  const groups = useMemo(() => groupQuestions(tests.questions), [tests.questions]);
  const room = roomLeft(tests);

  if (!tests.allowed) {
    return (
      <section className="as-section" aria-labelledby="aq-tests-title" data-testid="quality-tests">
        <div className="as-section-head">
          <h2 id="aq-tests-title" className="as-section-title">{t("quality.tests.title")}</h2>
        </div>
        <div className="aq-upsell" data-testid="quality-tests-upsell">
          <div>
            <b>{t("quality.tests.upsellTitle")}</b>
            <p>{t("quality.tests.upsellBody")}</p>
          </div>
          <span>
            <Button size="sm" onClick={() => navigate("impostazioni/piano")}>
              {t("quality.tests.upsellCta")}
              <ArrowRight className="size-4" />
            </Button>
          </span>
        </div>
      </section>
    );
  }

  const runAll = async () => {
    setRunning(true);
    try {
      const res = await quality.run();
      const summary = res.tests.summary;
      if ((res.run?.errors ?? 0) > 0) {
        toast.error(interpolate(t("quality.tests.runErrors"), { n: formatNumber(res.run!.errors) }));
      } else {
        toast(interpolate(t("quality.tests.runDone"), { n: formatNumber(summary.passing), total: formatNumber(summary.total) }));
      }
    } catch (err) {
      toast.error(errorText(err, t("quality.tests.runFailed")));
    } finally {
      setRunning(false);
    }
  };

  const remove = async (question: TestQuestion) => {
    try {
      await quality.remove(question.id);
      setVersion((v) => v + 1);
      toast(t("quality.tests.removed"));
    } catch (err) {
      toast.error(errorText(err, t("quality.tests.saveFailed")));
    }
  };

  const keep = async (items: KeepItem[]): Promise<boolean> => {
    try {
      const res = await quality.keep(items);
      setVersion((v) => v + 1);
      const failing = res.run?.failed ?? 0;
      toast(items.length === 1 ? t("quality.tests.keptOne") : interpolate(t("quality.tests.kept"), { n: formatNumber(items.length) }), {
        description: failing > 0 ? interpolate(t("quality.tests.keptFailing"), { n: formatNumber(failing) }) : undefined,
      });
      return true;
    } catch (err) {
      toast.error(errorText(err, t("quality.tests.saveFailed")));
      return false;
    }
  };

  const summary = [summaryLine(t, tests.summary), lastRunLine(t, tests.summary)].filter(Boolean).join(" · ");
  const row = (question: TestQuestion) => (
    <QuestionRow key={question.id} question={question} onChange={() => setChanging(question)} onRemove={() => void remove(question)} t={t} />
  );

  return (
    <section className="as-section" aria-labelledby="aq-tests-title" data-testid="quality-tests">
      <div className="as-section-head">
        <h2 id="aq-tests-title" className="as-section-title">{t("quality.tests.title")}</h2>
        {tests.questions.length > 0 && (
          <span className="aq-meta as-num">{interpolate(t("quality.tests.count"), { n: tests.questions.length, limit: tests.limit })}</span>
        )}
        <span className="as-spacer" />
        {tests.questions.length > 0 && (
          <Button variant="secondary" size="sm" disabled={running} onClick={() => void runAll()}>
            <RefreshCw className={cn("size-4", running && "animate-spin")} />
            {running ? t("quality.tests.running") : t("quality.tests.run")}
          </Button>
        )}
        <Button size="sm" disabled={room === 0} onClick={() => setAdding(true)}>
          <Plus className="size-4" />
          {t("quality.tests.add")}
        </Button>
      </div>
      <p className="aq-hint">{t("quality.tests.hint")}</p>

      {tests.questions.length === 0 ? (
        <div className="aq-empty" data-testid="quality-tests-empty">
          <b>{t("quality.tests.emptyTitle")}</b>
          <p>{t("quality.tests.emptyBody")}</p>
        </div>
      ) : (
        <p className={cn("aq-line", tests.summary.failing > 0 ? "aq-line-warn" : "aq-line-ok")} data-testid="quality-tests-summary">
          {tests.summary.failing > 0 ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          {summary}
        </p>
      )}
      {room === 0 && <p className="aq-hint">{interpolate(t("quality.tests.full"), { limit: tests.limit })}</p>}

      {groups.regressions.length > 0 && (
        <div className="aq-group" data-testid="quality-regressions">
          <h3 className="aq-group-title">
            {t("quality.tests.regressionsTitle")}
            <Tag tone="red">{groups.regressions.length}</Tag>
          </h3>
          <p className="aq-group-hint">{t("quality.tests.regressionsHint")}</p>
          <ul className="ark-rows ark-on-fill aq-rows">{groups.regressions.map(row)}</ul>
        </div>
      )}
      {groups.neverPassed.length > 0 && (
        <div className="aq-group" data-testid="quality-never">
          <h3 className="aq-group-title">
            {t("quality.tests.neverTitle")}
            <Tag tone="warn">{groups.neverPassed.length}</Tag>
          </h3>
          <p className="aq-group-hint">{t("quality.tests.neverHint")}</p>
          <ul className="ark-rows ark-on-fill aq-rows">{groups.neverPassed.map(row)}</ul>
        </div>
      )}
      {groups.passing.length > 0 && (
        <div className="aq-group" data-testid="quality-passing">
          {(groups.regressions.length > 0 || groups.neverPassed.length > 0) && (
            <h3 className="aq-group-title">
              {t("quality.tests.passingTitle")}
              <Tag tone="accent">{groups.passing.length}</Tag>
            </h3>
          )}
          <ul className="ark-rows ark-on-fill aq-rows">{groups.passing.map(row)}</ul>
        </div>
      )}

      {room > 0 && <Suggestions version={version} room={room} empty={tests.questions.length === 0} onKeep={keep} onDismiss={quality.dismiss} t={t} />}

      {adding && <QuestionDialog tests={tests} onClose={() => setAdding(false)} onSave={(question, page) => keep([{ question, expected_url: page.url, origin: "manual" }])} t={t} />}
      {changing && (
        <QuestionDialog
          tests={tests}
          change={changing}
          onClose={() => setChanging(null)}
          onSave={async (_question, page) => {
            try {
              await quality.setExpected(changing.id, page);
              return true;
            } catch (err) {
              toast.error(errorText(err, t("quality.tests.saveFailed")));
              return false;
            }
          }}
          t={t}
        />
      )}
    </section>
  );
}

function QuestionRow({ question, onChange, onRemove, t }: { question: TestQuestion; onChange: () => void; onRemove: () => void; t: T }) {
  const failing = question.state === "regression" || question.state === "never_passed";
  return (
    <li className="aq-row" data-state={question.state} data-testid="quality-question">
      <span className="aq-row-text">
        <b>{question.question}</b>
        <small>
          <span className="aq-expected">
            <span className="as-faint">{t("quality.tests.expected")}:</span> <PageLink page={question.expected} />
          </span>
          {question.state === "not_run" && <Tag tone="mute">{t("quality.tests.notRun")}</Tag>}
          {question.state === "regression" && question.last_passed_at && (
            <span className="as-faint">{interpolate(t("quality.tests.passedUntil"), { date: formatDate(question.last_passed_at) })}</span>
          )}
        </small>
        {failing && (
          <small className="aq-found">
            <span>{failureText(t, question)}</span>
            {question.reason !== "page_gone" && question.found.slice(0, 3).map((page, i) => (
              <span key={page.url || i} className="aq-found-page"><PageLink page={page} /></span>
            ))}
          </small>
        )}
      </span>
      <span className="aq-row-actions">
        <IconButton icon={Pencil} size="sm" label={`${t("quality.tests.changePage")}: ${question.question}`} onClick={onChange} />
        <IconButton icon={X} size="sm" label={interpolate(t("quality.tests.remove"), { q: question.question })} onClick={onRemove} />
      </span>
    </li>
  );
}

/* ----- Suggestions ----- */

function Suggestions({ version, room, empty, onKeep, onDismiss, t }: {
  version: number; room: number; empty: boolean;
  onKeep: (items: KeepItem[]) => Promise<boolean>; onDismiss: (items: KeepItem[]) => Promise<void>; t: T;
}) {
  const { items, loading, failed, drop } = useSuggestions(true, version);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // A suggestion that left the list cannot stay ticked.
  useEffect(() => {
    setPicked((prev) => {
      const next = new Set([...prev].filter((q) => items.some((s) => s.question === q)));
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  if (loading && items.length === 0) return null;
  if (items.length === 0) {
    // The first visit with nothing to offer still says why the list is empty.
    if (!empty && !failed) return null;
    return <p className="aq-hint" data-testid="quality-suggestions-empty">{t(failed ? "quality.tests.suggestionsFailed" : "quality.tests.suggestionsEmpty")}</p>;
  }

  const item = (s: Suggestion): KeepItem => ({ question: s.question, expected_url: s.expected.url, origin: s.origin });
  const toggle = (question: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(question)) next.delete(question);
    else if (next.size < room) next.add(question);
    return next;
  });
  const keep = async () => {
    const chosen = items.filter((s) => picked.has(s.question));
    if (!chosen.length) return;
    setBusy(true);
    const ok = await onKeep(chosen.map(item));
    setBusy(false);
    if (ok) setPicked(new Set());
  };
  const dismiss = async (s: Suggestion) => {
    drop(s.question);
    try {
      await onDismiss([item(s)]);
    } catch (err) {
      toast.error(errorText(err, t("quality.tests.saveFailed")));
    }
  };

  return (
    <div className="aq-group aq-suggest" data-testid="quality-suggestions">
      <div className="aq-suggest-head">
        <h3 className="aq-group-title">{t("quality.tests.suggestionsTitle")}</h3>
        <span className="as-spacer" />
        <Button size="sm" disabled={picked.size === 0 || busy} onClick={() => void keep()}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {picked.size === 0 ? t("quality.tests.keepNone") : picked.size === 1 ? t("quality.tests.keepOne") : interpolate(t("quality.tests.keepN"), { n: picked.size })}
        </Button>
      </div>
      <p className="aq-group-hint">{t("quality.tests.suggestionsHint")}</p>
      <ul className="aq-suggest-list">
        {items.map((s) => {
          const on = picked.has(s.question);
          return (
            <li key={s.question} className={cn("aq-suggestion", on && "aq-on")}>
              <label className="aq-suggestion-pick">
                <Checkbox checked={on} disabled={!on && picked.size >= room} onCheckedChange={() => toggle(s.question)}
                  aria-label={interpolate(t("quality.tests.select"), { q: s.question })} />
                <span className="aq-row-text">
                  <b>{s.question}</b>
                  <small>
                    <span className="aq-expected">
                      <span className="as-faint">{t("quality.tests.expected")}:</span> {pageName(s.expected)}
                    </span>
                    <span className="as-faint">{originText(t, s)}</span>
                  </small>
                </span>
              </label>
              <IconButton icon={X} size="sm" label={interpolate(t("quality.tests.dismiss"), { q: s.question })} onClick={() => void dismiss(s)} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ----- Add a question / change its page ----- */

function QuestionDialog({ tests, change, onClose, onSave, t }: {
  tests: TestsBlock; change?: TestQuestion; onClose: () => void;
  onSave: (question: string, page: PageRef) => Promise<boolean>; t: T;
}) {
  const [question, setQuestion] = useState(change?.question ?? "");
  const [page, setPage] = useState<PageRef | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const questionId = useId();
  const problem = change ? (page ? null : "quality.add.needPage") : addProblem(question, page, tests);

  const submit = async () => {
    setTried(true);
    if (problem || !page) return;
    setSaving(true);
    const ok = await onSave(question.trim().replace(/\s+/g, " "), page);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg" data-testid="quality-dialog">
        <DialogHeader>
          <DialogTitle>{t(change ? "quality.add.changeTitle" : "quality.add.title")}</DialogTitle>
        </DialogHeader>
        <form className="aq-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {change ? (
            <p className="aq-form-question">{change.question}</p>
          ) : (
            <div className="aq-field">
              <label htmlFor={questionId}>{t("quality.add.questionLabel")}</label>
              <input
                id={questionId}
                className="aq-input"
                value={question}
                maxLength={MAX_QUESTION_CHARS}
                autoFocus
                placeholder={t("quality.add.questionPlaceholder")}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </div>
          )}
          <PagePicker value={page} onChange={setPage} t={t} />
          {tried && problem && <p className="aq-form-error" role="alert">{t(problem)}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {t(change ? "quality.add.saveChange" : "quality.add.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PagePicker({ value, onChange, t }: { value: PageRef | null; onChange: (page: PageRef | null) => void; t: T }) {
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<PageRef[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (value) return;
    const controller = new AbortController();
    setState("loading");
    // The first list comes at once; typing waits for a pause.
    timer.current = window.setTimeout(() => {
      searchPages(query, controller.signal).then(
        (found) => { setPages(found); setState("ready"); },
        () => { if (!controller.signal.aborted) setState("failed"); },
      );
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [query, value]);

  if (value) {
    return (
      <div className="aq-field">
        <span className="aq-field-label">{t("quality.add.pageLabel")}</span>
        <div className="aq-picked" data-testid="quality-picked">
          <span className="aq-row-text">
            <b>{pageName(value)}</b>
            <small>{shortUrl(value.url)}</small>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>{t("quality.add.otherPage")}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="aq-field">
      <span className="aq-field-label">{t("quality.add.pageLabel")}</span>
      <SearchField value={query} onChange={setQuery} placeholder={t("quality.add.pagePlaceholder")} label={t("quality.add.pageLabel")} />
      <div className="aq-pages scrollbar-none" role="listbox" aria-label={t("quality.add.pageLabel")}>
        {state === "failed" ? (
          <p className="aq-pages-note">{t("quality.add.pagesFailed")}</p>
        ) : state === "ready" && pages.length === 0 ? (
          <p className="aq-pages-note">{t("quality.add.noPages")}</p>
        ) : (
          pages.map((page) => (
            <button key={page.url} type="button" role="option" aria-selected="false" className="aq-page-option ark-focus" onClick={() => onChange(page)}>
              <b>{pageName(page)}</b>
              <small>{shortUrl(page.url)}</small>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
