import * as React from "react";
import { ArrowUp, Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { ChatSheet } from "@/components/chat/sheet";
import { cardCopy } from "@/lib/card-copy";
import { useAutoHeight, useSharedLayout } from "@/lib/card-motion";
import { folderKey } from "@/lib/storage-expiry";
import { CardHead } from "./card-head";

const askedKey = () => folderKey("alpharecall_feedback_sent");

/** Feedback is asked once per browser session. */
export function feedbackAlreadySent() {
  try {
    return window.sessionStorage.getItem(askedKey()) === "1";
  } catch {
    return false;
  }
}

function rememberFeedbackSent() {
  try {
    window.sessionStorage.setItem(askedKey(), "1");
  } catch {
    // Private mode: asking twice is the lesser evil.
  }
}

export type VisitorFeedback = { rating: number | null; comment: string; idempotencyKey: string };
/**
 * Stores the feedback directly (app.tsx owns the visitor token and signature).
 * "missing" means the backend has no such route (404/405, an older install):
 * the sheet then falls back to the chat message.
 */
export type FeedbackSendResult = "ok" | "missing" | "error";
export type FeedbackSender = (feedback: VisitorFeedback) => Promise<FeedbackSendResult>;

let feedbackSender: FeedbackSender | null = null;

export function registerFeedbackSender(next: FeedbackSender | null) {
  feedbackSender = next;
  return () => {
    if (feedbackSender === next) feedbackSender = null;
  };
}

const newKey = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
};

type Vote = "up" | "down";
/** The store keeps a 1-5 rating: a yes is a 5, a no a 1. */
const RATING: Record<Vote, number> = { up: 5, down: 1 };

/** The thumb that travels from the answer the visitor tapped into the next step. */
function Thumb({ vote, morph }: { vote: Vote; morph?: string }) {
  const ref = useSharedLayout<HTMLSpanElement>(morph);
  return (
    <span ref={ref} className="ar-fb-thumb" data-vote={vote} aria-hidden="true">
      {vote === "up" ? <ThumbsUp /> : <ThumbsDown />}
    </span>
  );
}

/**
 * End of chat feedback (picker B, "Utile? Sì o no"): the shortest question,
 * two big answers, then one line for why with an arrow like the composer. The
 * sentence is required (the store and the feedback tool both want a comment),
 * so the arrow waits for it. With a registered sender the feedback is stored
 * directly; otherwise it goes out as a chat message for the feedback tool.
 */
export function FeedbackSheet({ open, onClose, onSubmit }: {
  open: boolean;
  onClose: () => void;
  /** Fallback: receives the visitor's feedback as one chat message for the feedback tool. */
  onSubmit: (message: string, rating: number, comment: string) => void | Promise<unknown>;
}) {
  const copy = cardCopy();
  const [vote, setVote] = React.useState<Vote | null>(null);
  const [comment, setComment] = React.useState("");
  const [state, setState] = React.useState<"idle" | "sending" | "saved" | "error">("idle");
  // One key per feedback: a retry after a lost response cannot store it twice.
  const key = React.useRef(newKey());
  const titleId = React.useId();
  const morph = `fb-thumb-${titleId}`;
  const [outer, inner] = useAutoHeight<HTMLDivElement>();
  const ready = comment.trim().length >= 3;
  const field = React.useRef<HTMLInputElement>(null);
  const firstVote = React.useRef<HTMLButtonElement>(null);
  const thanks = React.useRef<HTMLHeadingElement>(null);
  const step = !vote ? "ask" : state === "saved" ? "done" : "why";
  const shownStep = React.useRef(step);

  // A new step takes away the control that had the focus: without a new place for it Tab leaves the sheet and
  // Escape no longer closes it. The "why" step's field focuses itself, and the sheet does it on opening.
  React.useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    (step === "ask" ? firstVote.current : step === "done" ? thanks.current : null)?.focus({ preventScroll: true });
  }, [step]);

  React.useEffect(() => {
    if (!open) setState((s) => (s === "error" ? "idle" : s));
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!vote || !ready || state === "sending") return;
    const text = comment.trim();
    const rating = RATING[vote];
    // The arrow is disabled while sending and would drop the focus out of the sheet.
    field.current?.focus({ preventScroll: true });
    setState("sending");
    const result: FeedbackSendResult = feedbackSender
      ? await feedbackSender({ rating, comment: text, idempotencyKey: key.current }).catch((): FeedbackSendResult => "error")
      : "missing";
    if (result === "error") {
      setState("error");
      return;
    }
    if (result === "ok") {
      rememberFeedbackSent();
      setState("saved");
      return;
    }
    try {
      await onSubmit(copy.feedbackMessage(rating, text), rating, text);
      rememberFeedbackSent();
      setVote(null);
      setComment("");
      onClose();
    } finally {
      setState("idle");
    }
  };

  let body: React.ReactNode;
  if (state === "saved" && vote) {
    body = (
      <div className="ar-fb-done" role="status" key="done">
        <Thumb vote={vote} morph={`${morph}-${vote}`} />
        <div className="ar-card-heading">
          <h2 ref={thanks} id={titleId} tabIndex={-1} className="ar-sheet-title">{copy.feedbackThanks}</h2>
          <p className="ar-sheet-text ar-m-in" style={{ "--i": 4 } as React.CSSProperties}>{comment.trim()}</p>
        </div>
      </div>
    );
  } else if (!vote) {
    body = (
      <div className="ar-fb-ask" key="ask">
        <h2 id={titleId} className="ar-sheet-title">{copy.feedbackTitle}</h2>
        <div className="ar-fb-votes" data-stagger>
          {(["up", "down"] as Vote[]).map((v) => (
            <button key={v} ref={v === "up" ? firstVote : undefined} type="button" className="ar-fb-vote" onClick={() => setVote(v)}>
              <Thumb vote={v} morph={`${morph}-${v}`} />
              {v === "up" ? copy.feedbackYes : copy.feedbackNo}
            </button>
          ))}
        </div>
      </div>
    );
  } else {
    body = (
      <form className="ar-fb-why" onSubmit={submit} key="why">
        <p className="ar-fb-kicker">
          <Thumb vote={vote} morph={`${morph}-${vote}`} />
          <span>{vote === "up" ? copy.feedbackWasUseful : copy.feedbackWasNotUseful}</span>
          <button type="button" className="ar-text-btn" onClick={() => { setVote(null); setState("idle"); }}>{copy.feedbackChange}</button>
        </p>
        <h2 id={titleId} className="ar-sheet-title ar-m-fade" key={vote}>{vote === "up" ? copy.feedbackAskGood : copy.feedbackAskBad}</h2>
        <div className="ar-fb-input">
          <input ref={field} value={comment} placeholder={copy.feedbackPlaceholder} aria-label={copy.feedbackComment} autoFocus
            maxLength={2000} required aria-required="true"
            onChange={(e) => { setComment(e.target.value); if (state === "error") setState("idle"); }} />
          <button type="submit" className="ar-fb-send" data-ready={ready ? "true" : "false"} aria-label={copy.feedbackSend}
            disabled={!ready || state === "sending"} aria-busy={state === "sending" || undefined}>
            {state === "sending" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
          </button>
        </div>
        {state === "error" ? <p className="ar-note ar-note--start ar-m-fade" role="alert" data-error="true">{copy.feedbackError}</p> : null}
      </form>
    );
  }

  return (
    <ChatSheet open={open} onClose={onClose} labelledBy={titleId} closeLabel={copy.close} className="ar-feedback-sheet">
      <div ref={outer} className="ar-fb-box ar-m-card">
        <div ref={inner} className="ar-fb-inner">{body}</div>
      </div>
      {state === "saved" ? <button type="button" className="ar-btn ar-btn--secondary ar-btn--lg" onClick={onClose}>{copy.close}</button> : null}
    </ChatSheet>
  );
}

/** Receipt in the thread after the feedback tool saved the visitor's feedback. */
export function FeedbackReceipt({ component }: {
  component: { title?: string; description?: string; lines?: Array<{ label?: string; value?: unknown }> };
}) {
  const copy = cardCopy();
  const ratingLine = component.lines?.find((l) => /^(rating|valutazione)$/i.test(String(l?.label || "")));
  const rating = Math.max(0, Math.min(5, Math.round(Number(ratingLine?.value) || 0)));
  // A clear vote shows its thumb; a middle or missing one shows none rather than a guess.
  const vote: Vote | null = rating >= 4 ? "up" : rating > 0 && rating <= 2 ? "down" : null;
  return (
    <section className="ar-card ar-feedback-card ar-m-card" role="status">
      <CardHead mark={vote ? <Thumb vote={vote} /> : undefined} title={copy.feedbackThanks}
        sub={component.description && !/grazie|thank/i.test(String(component.description)) ? String(component.description) : null} />
    </section>
  );
}
