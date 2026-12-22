/**
 * Prova > Controlli: what was the page "Qualità delle risposte" (0.6.0), as the second tab of
 * Prova's right panel since 0.7.2. Two groups, each line hidden when it has nothing to say:
 *   Domande di prova  a question and the page that should answer it, run again after every
 *                     sync; the failing ones first, with what came back instead; the
 *                     suggestions; one sentence on the free trial
 *   Pagine e fonti    the index and the sources to check as short lines: one that lists
 *                     pages opens in place, one with a remedy links to it
 * Data and rules: hooks/use-quality.ts, components/quality/quality-model.ts. No model call.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { errorText } from "@/admin/lib/api";
import { formatDayTime, formatNumber, formatRelativeTime } from "@/admin/lib/format";
import { interpolate } from "@/admin/lib/i18n";
import { useNavigate } from "@/admin/lib/nav-context";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { cn } from "@/admin/lib/utils";
import { IconButton, SearchField, Tag } from "@/admin/components/shared/kit";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { HelpTooltip } from "@/admin/components/shared/help-tooltip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronDown, Loader2, Pencil, Plus, RefreshCw, X } from "@/components/icons";
import { searchPages, useSuggestions, type KeepItem, type useQuality } from "@/admin/hooks/use-quality";
import { assistantName } from "./shared";
import {
  MAX_QUESTION_CHARS, addProblem, changedText, failureText, indexHasProblems, lastRunLine, orderQuestions, originText,
  pageName, roomLeft, shortUrl, staleText, staleUse, summaryLine,
  type IndexHealth, type PageRef, type StaleSource, type Suggestion, type TestQuestion, type TestsBlock,
} from "@/admin/components/quality/quality-model";

/** Rows shown before "Vedi tutte": the passing questions, the suggestions. */
const PREVIEW = 5;
const SUGGESTIONS_PREVIEW = 3;
/** How long the toast of a refused suggestion keeps its "Annulla". */
const UNDO_MS = 10_000;
type T = (key: string) => string;
export type Quality = ReturnType<typeof useQuality>;

/** Keep questions and say how it went. Shared by the panel and the chat's "Salva come domanda di prova". */
export function useKeepQuestions(quality: Quality): (items: KeepItem[]) => Promise<boolean> {
  const { t } = useApp();
  return async (items) => {
    try {
      const res = await quality.keep(items);
      const failing = res.run?.failed ?? 0;
      toast(items.length === 1 ? t("quality.tests.keptOne") : interpolate(t("quality.tests.kept"), { n: formatNumber(items.length) }), {
        description: failing === 0 ? undefined
          : items.length === 1 ? t("quality.tests.keptFailingOne") : interpolate(t("quality.tests.keptFailing"), { n: formatNumber(failing) }),
      });
      return true;
    } catch (err) {
      toast.error(errorText(err, t("quality.tests.saveFailed")));
      return false;
    }
  };
}

export function ProvaChecks({ quality }: { quality: Quality }) {
  const { t } = useApp();
  const { data, loading, failed } = quality;
  if (!data) {
    if (loading) {
      return (
        <div className="flex items-center gap-2 text-[length:var(--ar-fs-sm)] text-ink-3" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <p>{t("quality.loading")}</p>
        </div>
      );
    }
    if (!failed) return null;
    return (
      <div className="as-ctl-failed" role="alert">
        <p>{t("quality.loadFailed")}</p>
        <Button variant="secondary" size="sm" className="self-start" onClick={() => void quality.reload(true)}>{t("quality.retry")}</Button>
      </div>
    );
  }
  return (
    <div className="as-ctl" data-testid="prova-checks">
      <TestsGroup tests={data.tests} quality={quality} t={t} />
      <PagesGroup index={data.index} sources={data.stale.sources} days={data.stale.used_days} onReviewed={quality.reviewed} t={t} />
    </div>
  );
}

function PageLink({ page, className }: { page: PageRef; className?: string }) {
  // A page of the site: only an http(s) address becomes a link.
  if (!page.url || !/^https?:\/\//i.test(page.url)) return <span className={className}>{pageName(page)}</span>;
  return (
    <a className={cn("as-ctl-link", className)} href={page.url} target="_blank" rel="noopener noreferrer" title={shortUrl(page.url)}>
      {pageName(page)}
    </a>
  );
}

/** "Vedi tutte (12)" under a list cut to its first rows. */
function More({ total, open, onToggle, t }: { total: number; open: boolean; onToggle: () => void; t: T }) {
  return (
    <button type="button" className="as-ctl-more" aria-expanded={open} onClick={onToggle}>
      {open ? t("quality.showFewer") : interpolate(t("quality.showAll"), { n: formatNumber(total) })}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Domande di prova                                                   */
/* ------------------------------------------------------------------ */

function TestsGroup({ tests, quality, t }: { tests: TestsBlock; quality: Quality; t: T }) {
  const keep = useKeepQuestions(quality);
  const [running, setRunning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<TestQuestion | null>(null);
  const [removing, setRemoving] = useState<ConfirmRequest | null>(null);
  const [all, setAll] = useState(false);
  const ordered = useMemo(() => orderQuestions(tests.questions), [tests.questions]);
  const room = roomLeft(tests);

  if (!tests.allowed) {
    return (
      <section className="as-ctl-group" aria-labelledby="as-ctl-tests" data-testid="prova-checks-upsell">
        <h2 id="as-ctl-tests" className="ark-lbl">{t("quality.tests.title")}</h2>
        <PlanLock plan="pro" text={t("planLock.testQuestions")} />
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

  // Asked first: a question kept again would start without the history of its checks.
  const remove = (question: TestQuestion) => setRemoving({
    title: t("quality.tests.removeTitle"),
    description: interpolate(t("quality.tests.removeBody"), { q: question.question }),
    confirmLabel: t("quality.tests.removeConfirm"),
    failed: t("quality.tests.saveFailed"),
    run: async () => {
      await quality.remove(question.id);
      toast(t("quality.tests.removed"));
    },
  });

  const summary = [summaryLine(t, tests.summary), lastRunLine(t, tests.summary)].filter(Boolean).join(" · ");
  // The failing ones are never folded away; the passing ones are, past the first few.
  const failing = ordered.filter((q) => q.state === "regression" || q.state === "never_passed").length;
  // A fold that would hide one or two rows is not worth its button.
  const cut = ordered.length > Math.max(failing, PREVIEW) + 2 ? Math.max(failing, PREVIEW) : ordered.length;
  const shown = all ? ordered : ordered.slice(0, cut);

  return (
    <section className="as-ctl-group" aria-labelledby="as-ctl-tests" data-testid="prova-checks-tests">
      <div className="as-ctl-head">
        <h2 id="as-ctl-tests" className="ark-lbl">{t("quality.tests.title")}</h2>
        <HelpTooltip text={t("quality.tests.hint")} label={t("quality.tests.title")} />
        {tests.questions.length > 0 && (
          <span className="as-ctl-meta">{interpolate(t("quality.tests.count"), { n: tests.questions.length, limit: tests.limit })}</span>
        )}
        <span className="as-spacer" />
        {tests.questions.length > 0 && (
          <IconButton icon={running ? Loader2 : RefreshCw} size="sm" label={running ? t("quality.tests.running") : t("quality.tests.run")}
            className={cn(running && "as-ctl-spin")} disabled={running} onClick={() => void runAll()} />
        )}
        <IconButton icon={Plus} size="sm" label={t("quality.tests.add")} disabled={room === 0} onClick={() => setAdding(true)} />
      </div>

      {tests.questions.length === 0 ? (
        <p className="as-ctl-text" data-testid="prova-checks-empty">{t("quality.tests.emptyBody")}</p>
      ) : (
        <p className={cn("as-ctl-line", tests.summary.failing > 0 ? "as-ctl-warn" : "as-ctl-ok")} data-testid="prova-checks-summary">
          {tests.summary.failing > 0 ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          <span>{summary}</span>
        </p>
      )}
      {room === 0 && <p className="as-ctl-text">{interpolate(t("quality.tests.full"), { limit: tests.limit })}</p>}

      {shown.length > 0 && (
        <ul className="as-ctl-rows">
          {shown.map((question) => (
            <QuestionRow key={question.id} question={question} onChange={() => setChanging(question)} onRemove={() => remove(question)} t={t} />
          ))}
        </ul>
      )}
      {ordered.length > cut && <More total={ordered.length} open={all} onToggle={() => setAll((v) => !v)} t={t} />}

      {room > 0 && <Suggestions known={tests.questions.length} room={room} onKeep={keep} onDismiss={quality.dismiss} t={t} />}

      {adding && (
        <TestQuestionDialog tests={tests} onClose={() => setAdding(false)}
          onSave={(question, page) => keep([{ question, expected_url: page.url, origin: "manual" }])} />
      )}
      {changing && (
        <TestQuestionDialog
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
        />
      )}
      <ConfirmDialog request={removing} onClose={() => setRemoving(null)} t={t} />
    </section>
  );
}

function QuestionRow({ question, onChange, onRemove, t }: { question: TestQuestion; onChange: () => void; onRemove: () => void; t: T }) {
  const failing = question.state === "regression" || question.state === "never_passed";
  return (
    <li className="as-ctl-row" data-state={question.state} data-testid="prova-checks-question">
      <span className="as-ctl-row-text">
        <b>{question.question}</b>
        <small>
          {question.state === "regression" && <Tag tone="red">{t("quality.tests.stateRegression")}</Tag>}
          {question.state === "never_passed" && <Tag tone="warn">{t("quality.tests.stateNever")}</Tag>}
          {question.state === "not_run" && <Tag tone="mute">{t("quality.tests.notRun")}</Tag>}
          <span>
            <span className="as-faint">{t("quality.tests.expected")}:</span> <PageLink page={question.expected} />
          </span>
        </small>
        {failing && (
          <small className="as-ctl-found">
            <span>
              {failureText(t, question)}
              {question.reason !== "page_gone" && question.found.slice(0, 3).map((page, i) => (
                <span key={page.url || i}>{i ? ", " : " "}<PageLink page={page} /></span>
              ))}
            </span>
            {question.state === "regression" && question.last_passed_at && (
              <span className="as-faint">{interpolate(t("quality.tests.passedUntil"), { date: formatDayTime(question.last_passed_at) })}</span>
            )}
          </small>
        )}
      </span>
      <span className="as-ctl-row-actions">
        <IconButton icon={Pencil} size="sm" label={`${t("quality.tests.changePage")}: ${question.question}`} onClick={onChange} />
        <IconButton icon={X} size="sm" label={interpolate(t("quality.tests.remove"), { q: question.question })} onClick={onRemove} />
      </span>
    </li>
  );
}

/* ----- Suggestions: one tap keeps, one refuses (with "Annulla") ----- */

function Suggestions({ known, room, onKeep, onDismiss, t }: {
  /** How many questions are kept: the list is read again when it changes. */
  known: number; room: number;
  onKeep: (items: KeepItem[]) => Promise<boolean>; onDismiss: (items: KeepItem[]) => Promise<void>; t: T;
}) {
  const { items: offered, failed, drop } = useSuggestions(true, known);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // The API cannot take a refusal back, so it is sent only when its toast, with the "Annulla", has gone.
  // Until then the row is just hidden (also from a list read again meanwhile).
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const waiting = useRef(new Map<string, { item: KeepItem; toastId: string | number }>());
  useEffect(() => {
    const left = waiting.current;
    // Leaving the panel is not an "Annulla": what waits is sent at once and its toast goes. If that fails, the
    // suggestion is simply offered again.
    return () => {
      const last = [...left.values()];
      left.clear();
      if (last.length === 0) return;
      last.forEach(({ toastId }) => toast.dismiss(toastId));
      onDismiss(last.map((entry) => entry.item)).catch(() => {});
    };
  }, [onDismiss]);
  const items = offered.filter((s) => !refused.has(s.question));
  // Nothing to offer is not worth a line; a read that failed is, once, when there is nothing else to look at.
  if (items.length === 0) {
    return failed && known === 0 ? <p className="as-ctl-text">{t("quality.tests.suggestionsFailed")}</p> : null;
  }

  const item = (s: Suggestion): KeepItem => ({ question: s.question, expected_url: s.expected.url, origin: s.origin });
  const keep = async (s: Suggestion) => {
    setBusy(s.question);
    const ok = await onKeep([item(s)]);
    setBusy(null);
    if (ok) drop(s.question);
  };
  const offerAgain = (question: string) => setRefused((prev) => new Set([...prev].filter((q) => q !== question)));
  const dismiss = (s: Suggestion) => {
    const send = async () => {
      const entry = waiting.current.get(s.question);
      if (!entry) return;
      waiting.current.delete(s.question);
      try {
        await onDismiss([entry.item]);
      } catch (err) {
        offerAgain(s.question);
        toast.error(errorText(err, t("quality.tests.saveFailed")));
      }
    };
    setRefused((prev) => new Set(prev).add(s.question));
    const toastId = toast(t("quality.tests.dismissed"), {
      duration: UNDO_MS,
      action: {
        label: t("assistant.faq.undo"),
        onClick: () => {
          if (waiting.current.delete(s.question)) offerAgain(s.question);
        },
      },
      onAutoClose: () => void send(),
      onDismiss: () => void send(),
    });
    waiting.current.set(s.question, { item: item(s), toastId });
  };
  const cut = items.length > SUGGESTIONS_PREVIEW + 1 ? SUGGESTIONS_PREVIEW : items.length;
  const shown = all ? items : items.slice(0, cut);

  return (
    <div className="as-ctl-sub" data-testid="prova-checks-suggestions">
      <div className="as-ctl-head">
        <h3 className="ark-lbl">{t("quality.tests.suggestionsTitle")}</h3>
        <HelpTooltip text={t("quality.tests.suggestionsHint")} label={t("quality.tests.suggestionsTitle")} />
      </div>
      <ul className="as-ctl-rows">
        {shown.map((s) => (
          <li key={s.question} className="as-ctl-row">
            <span className="as-ctl-row-text">
              <b>{s.question}</b>
              <small>
                <span><span className="as-faint">{t("quality.tests.expected")}:</span> <PageLink page={s.expected} /></span>
                <span className="as-faint">{originText(t, s)}</span>
              </small>
            </span>
            <span className="as-ctl-row-actions">
              <IconButton icon={busy === s.question ? Loader2 : Plus} size="sm" className={cn(busy === s.question && "as-ctl-spin")}
                label={interpolate(t("quality.tests.select"), { q: s.question })} disabled={busy !== null || room === 0} onClick={() => void keep(s)} />
              <IconButton icon={X} size="sm" label={interpolate(t("quality.tests.dismiss"), { q: s.question })} onClick={() => dismiss(s)} />
            </span>
          </li>
        ))}
      </ul>
      {items.length > cut && <More total={items.length} open={all} onToggle={() => setAll((v) => !v)} t={t} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Pagine e fonti                                                     */
/* ------------------------------------------------------------------ */

/** A line that opens in place on the pages it counts; what the list means is behind its "?". */
function Fold({ label, help, count, tone, testId, children }: {
  label: string; help: string; count: number; tone?: "warn" | "red"; testId: string; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="as-ctl-fold" data-open={open || undefined} data-testid={testId}>
      {/* The whole line opens it with the pointer; the label is the button, for the keyboard. */}
      <div
        className="as-ctl-fold-head as-ctl-fold-line"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) setOpen((v) => !v);
        }}
      >
        <button type="button" className="as-ctl-fold-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          {label}
        </button>
        <HelpTooltip text={help} label={label} />
        <span className="as-spacer" />
        <Tag tone={tone ?? "warn"}>{formatNumber(count)}</Tag>
        <ChevronDown aria-hidden="true" />
      </div>
      {open && <div id={id} className="as-ctl-fold-body">{children}</div>}
    </li>
  );
}

/** A line whose remedy is somewhere else. */
function LinkLine({ label, action, onClick, disabled, testId }: { label: string; action: string; onClick: () => void; disabled?: boolean; testId: string }) {
  return (
    <li className="as-ctl-fold" data-testid={testId}>
      <div className="as-ctl-fold-head">
        <span>{label}</span>
        <button type="button" className="as-ctl-inline" disabled={disabled} onClick={onClick}>
          {action}
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

function PagesGroup({ index, sources, days, onReviewed, t }: {
  index: IndexHealth; sources: StaleSource[]; days: number; onReviewed: (source: StaleSource) => Promise<void>; t: T;
}) {
  const navigate = useNavigate();
  const { settings } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const changed = changedText(t, index);
  const status = index.syncing ? t("quality.index.syncing")
    : index.never_synced ? t("quality.index.neverSynced")
    : index.last_sync_at ? interpolate(t("quality.index.lastSync"), { when: formatRelativeTime(index.last_sync_at) }) : "";
  const calm = !indexHasProblems(index) && sources.length === 0 && !index.never_synced && !index.syncing;
  const name = assistantName(settings, t("assistant.common.fallbackName"));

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
    <section className="as-ctl-group" aria-labelledby="as-ctl-pages" data-testid="prova-checks-pages">
      <div className="as-ctl-head">
        <h2 id="as-ctl-pages" className="ark-lbl">{t("quality.index.title")}</h2>
        <span className="as-spacer" />
        {status && <span className="as-ctl-meta">{status}</span>}
      </div>
      {index.last_sync_failed && (
        <p className="as-ctl-line as-ctl-warn"><AlertTriangle aria-hidden="true" /><span>{t("quality.index.lastFailed")}</span></p>
      )}
      {calm ? (
        <p className="as-ctl-line as-ctl-ok">
          <CheckCircle2 aria-hidden="true" />
          <span>{interpolate(t(index.indexed === 1 ? "quality.index.allGoodOne" : "quality.index.allGood"), { n: formatNumber(index.indexed) })}</span>
        </p>
      ) : !index.never_synced && (
        <p className="as-ctl-text">{interpolate(t(index.indexed === 1 ? "quality.index.readOne" : "quality.index.read"), { n: formatNumber(index.indexed) })}</p>
      )}

      {!calm && (changed || index.failed > 0 || index.empty > 0 || index.skipped > 0 || sources.length > 0) && (
        <ul className="as-ctl-folds">
          {changed && (
            <LinkLine testId="prova-checks-changed" label={changed} action={t("quality.index.syncNow")} disabled={index.syncing}
              onClick={() => navigate("assistente/contenuti", { intent: "sync" })} />
          )}
          {index.failed > 0 && (
            <Fold testId="prova-checks-failed" label={t("quality.index.failedTitle")} help={t("quality.index.failedHint")} count={index.failed} tone="red">
              <ul className="as-ctl-items">
                {index.failed_pages.map((page, i) => (
                  <li key={`${page.url}-${i}`}>
                    {page.url ? <PageLink page={{ url: page.url, title: "" }} /> : <span className="as-faint">{t("quality.index.unknownPage")}</span>}
                    <small>{t(`quality.index.reasons.${page.reason}`)}</small>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          {index.empty > 0 && (
            <Fold testId="prova-checks-empty-pages" label={t("quality.index.emptyTitle")} help={t("quality.index.emptyHint")} count={index.empty}>
              <ul className="as-ctl-items">
                {index.empty_pages.map((page, i) => (
                  <li key={`${page.url}-${i}`}><PageLink page={page} /></li>
                ))}
              </ul>
            </Fold>
          )}
          {index.skipped > 0 && (
            <LinkLine testId="prova-checks-skipped" action={t("quality.index.skippedCta")} onClick={() => navigate("impostazioni/piano")}
              label={interpolate(t(index.skipped === 1 ? "quality.index.skippedOne" : "quality.index.skipped"), {
                n: formatNumber(index.skipped), quota: formatNumber(index.page_quota ?? index.indexed),
              })} />
          )}
          {sources.length > 0 && (
            <Fold testId="prova-checks-stale" label={t("quality.stale.title")} help={interpolate(t("quality.stale.hint"), { name, days })} count={sources.length}>
              <ul className="as-ctl-items">
                {sources.map((source) => (
                  <li key={source.url} className="as-ctl-source">
                    <span className="as-ctl-row-text">
                      <b><PageLink page={source} /></b>
                      <small>
                        <span>{staleText(t, source)}, {staleUse(t, source)}</span>
                        <HelpTooltip text={t(source.kind === "gone" ? "quality.stale.goneHelp" : "quality.stale.oldHelp")} label={pageName(source)} />
                      </small>
                    </span>
                    <Button variant="secondary" size="sm" className="as-btn-sm" disabled={busy === source.url} onClick={() => void review(source)}>
                      {busy === source.url ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" />}
                      {t("quality.stale.reviewed")}
                    </Button>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Add a question / change its page                                   */
/* ------------------------------------------------------------------ */

export function TestQuestionDialog({ tests, change, initial, onClose, onSave }: {
  tests: TestsBlock; change?: TestQuestion;
  /** From an answer in the chat: what was asked and the page the answer drew on most. */
  initial?: { question: string; page: PageRef | null };
  onClose: () => void;
  onSave: (question: string, page: PageRef) => Promise<boolean>;
}) {
  const { t } = useApp();
  const [question, setQuestion] = useState(change?.question ?? initial?.question.slice(0, MAX_QUESTION_CHARS) ?? "");
  const [page, setPage] = useState<PageRef | null>(initial?.page ?? null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const questionId = useId();
  const submitRef = useRef<HTMLButtonElement>(null);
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
      <DialogContent
        className="sm:max-w-lg"
        data-testid="quality-dialog"
        onOpenAutoFocus={(e) => {
          // A question taken from the chat is ready to keep: focused, the field would open with its text selected.
          if (!initial) return;
          e.preventDefault();
          submitRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(change ? "quality.add.changeTitle" : "quality.add.title")}</DialogTitle>
        </DialogHeader>
        <form className="aq-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {change ? (
            <div className="aq-field">
              <p className="aq-form-question">{change.question}</p>
              <p className="aq-form-current">{interpolate(t("quality.add.currentPage"), { page: pageName(change.expected) })}</p>
            </div>
          ) : (
            <div className="aq-field">
              <label htmlFor={questionId}>{t("quality.add.questionLabel")}</label>
              <input
                id={questionId}
                className="aq-input"
                value={question}
                maxLength={MAX_QUESTION_CHARS}
                autoFocus={!initial}
                placeholder={t("quality.add.questionPlaceholder")}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </div>
          )}
          <PagePicker value={page} onChange={setPage} t={t} />
          {tried && problem && <p className="aq-form-error" role="alert">{t(problem)}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
            <Button ref={submitRef} type="submit" disabled={saving}>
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
  /** Counts the presses on "Riprova": each one reads the pages again. */
  const [attempt, setAttempt] = useState(0);
  const timer = useRef<number | null>(null);
  const field = useRef<HTMLDivElement>(null);

  // Choosing a page, or asking for another, takes the pressed button away: the focus goes to what replaced it.
  const before = useRef(value);
  useEffect(() => {
    if (before.current === value) return;
    before.current = value;
    field.current?.querySelector<HTMLElement>(value ? "button" : "input")?.focus();
  }, [value]);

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
  }, [query, value, attempt]);

  if (value) {
    return (
      <div className="aq-field" ref={field}>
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
    <div className="aq-field" ref={field}>
      <span className="aq-field-label">{t("quality.add.pageLabel")}</span>
      <SearchField value={query} onChange={setQuery} placeholder={t("quality.add.pagePlaceholder")} label={t("quality.add.pageLabel")} />
      <div className="aq-pages">
        <div className="aq-pages-list scrollbar-none" role="group" aria-label={t("quality.add.pageLabel")}>
          {state === "failed" ? (
            <div className="aq-pages-note" role="alert">
              <p>{t("quality.add.pagesFailed")}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setAttempt((n) => n + 1);
                  // The button goes with the failure: the focus waits in the search.
                  field.current?.querySelector("input")?.focus();
                }}
              >
                {t("quality.retry")}
              </Button>
            </div>
          ) : state === "loading" && pages.length === 0 ? (
            <p className="aq-pages-note" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t("quality.add.pagesLoading")}
            </p>
          ) : state === "ready" && pages.length === 0 ? (
            <p className="aq-pages-note">{t("quality.add.noPages")}</p>
          ) : (
            pages.map((page) => (
              <button key={page.url} type="button" className="aq-page-option ark-focus" onClick={() => onChange(page)}>
                <b>{pageName(page)}</b>
                <small>{shortUrl(page.url)}</small>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
