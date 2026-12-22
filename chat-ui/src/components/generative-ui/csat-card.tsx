import * as React from "react";
import { ArrowUp } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { DrawnCheck } from "@/lib/card-motion";
import { dismissCsat, sendCsat, type VisitorCsat } from "@/lib/csat";

/**
 * The one question after a resolved case: a vote from 1 to 5, then an optional comment. The
 * vote is saved as soon as it is tapped; the comment follows if the visitor writes one.
 * "Non ora" puts the question away for good in this browser.
 */
export function CsatCard({ csat }: { csat: VisitorCsat }) {
  const copy = cardCopy();
  const titleId = React.useId();
  const [busy, setBusy] = React.useState<number | "comment" | null>(null);
  const [error, setError] = React.useState(false);
  const [changing, setChanging] = React.useState(false);
  const [comment, setComment] = React.useState(csat.comment);
  const [commentSent, setCommentSent] = React.useState(csat.comment.trim() !== "");
  const voted = csat.score !== null && !changing;

  // A vote and "Cambia" take away the button that was pressed: the focus goes to what replaced it
  // (the thank-you, or the score given). Never for a change the visitor did not make here.
  const thanksRef = React.useRef<HTMLHeadingElement>(null);
  const givenRef = React.useRef<HTMLButtonElement>(null);
  const moveFocus = React.useRef(false);
  React.useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    // preventScroll: in a page slot the panel is part of the page, which must not move.
    (voted ? thanksRef : givenRef).current?.focus({ preventScroll: true });
  }, [voted]);

  const vote = async (score: number) => {
    if (busy !== null) return;
    setBusy(score);
    setError(false);
    moveFocus.current = true; // before the answer: the thank-you shows as soon as the vote is stored
    const result = await sendCsat({ score });
    setBusy(null);
    if (result.ok) {
      setChanging(false);
    } else {
      moveFocus.current = false;
      setError(true);
    }
  };

  const sendComment = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = comment.trim();
    if (!text || busy !== null) return;
    setBusy("comment");
    setError(false);
    const result = await sendCsat({ comment: text });
    setBusy(null);
    if (result.ok) setCommentSent(true);
    else setError(true);
  };

  return (
    <section className="ar-card ar-csat-card ar-m-card" aria-labelledby={titleId} data-testid="csat-card" data-state={voted ? "voted" : "ask"}>
      {voted ? (
        <>
          <div className="ar-csat-done" role="status">
            <span className="ar-csat-check" aria-hidden="true"><DrawnCheck /></span>
            <div className="ar-card-heading">
              <h3 id={titleId} ref={thanksRef} tabIndex={-1} className="ar-card-title">{copy.csatThanks}</h3>
              <p className="ar-card-sub">
                {copy.csatVoted(csat.score ?? 0)}{" "}
                <button type="button" className="ar-text-btn" onClick={() => { moveFocus.current = true; setChanging(true); }}>{copy.csatChange}</button>
              </p>
            </div>
          </div>
          {commentSent ? (
            <p className="ar-csat-comment ar-m-fade">{comment.trim()}</p>
          ) : (
            <form className="ar-fb-input ar-csat-why" onSubmit={sendComment}>
              <input value={comment} placeholder={copy.csatCommentPlaceholder} aria-label={copy.csatCommentLabel} maxLength={2000}
                onChange={(event) => { setComment(event.target.value); setError(false); }} />
              <button type="submit" className="ar-fb-send" data-ready={comment.trim() ? "true" : "false"} aria-label={copy.csatCommentSend}
                disabled={!comment.trim() || busy !== null} aria-busy={busy === "comment" || undefined}>
                <ArrowUp aria-hidden="true" />
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <h3 id={titleId} className="ar-card-title ar-csat-question">{csat.question}</h3>
          <div className="ar-csat-scale" role="group" aria-labelledby={titleId}>
            {[1, 2, 3, 4, 5].map((score) => (
              <button key={score} ref={csat.score === score ? givenRef : undefined} type="button" className="ar-csat-vote" aria-label={copy.csatVoteLabel(score)}
                aria-pressed={csat.score === score} disabled={busy !== null} aria-busy={busy === score || undefined}
                onClick={() => void vote(score)}>
                {score}
              </button>
            ))}
          </div>
          <div className="ar-csat-ends" aria-hidden="true">
            <span>{copy.csatLow}</span>
            <span>{copy.csatHigh}</span>
          </div>
          {csat.score === null ? (
            <button type="button" className="ar-text-btn ar-csat-later" onClick={() => dismissCsat(csat.id)}>{copy.csatNotNow}</button>
          ) : null}
        </>
      )}
      {error ? <p className="ar-note ar-note--start ar-m-fade" role="alert" data-error="true">{copy.csatError}</p> : null}
    </section>
  );
}
