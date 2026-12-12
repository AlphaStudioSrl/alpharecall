import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { DrawnCheck } from "@/lib/card-motion";

/**
 * The header every card shares (owner pick 2026-12-11, "Intestazione comune"): the action's icon, the title,
 * an optional line under it, and the card's state on the right ("3 liberi", "Confermato"). A state that says
 * something is finished takes `tone="done"` and gets a check.
 */
export function CardHead({ icon: Icon, mark, title, sub, status, tone, titleId, titleProps, subProps, role, children }: {
  icon?: LucideIcon;
  /** A card's own leading mark (a thumb, a drawn check) instead of an icon. */
  mark?: React.ReactNode;
  title?: React.ReactNode;
  sub?: React.ReactNode;
  status?: React.ReactNode;
  tone?: "done";
  titleId?: string;
  titleProps?: React.HTMLAttributes<HTMLHeadingElement>;
  subProps?: React.HTMLAttributes<HTMLParagraphElement> & { style?: React.CSSProperties };
  role?: "status";
  /** Extra controls at the end of the row (a text button). */
  children?: React.ReactNode;
}) {
  const { className: titleClass, ...titleRest } = titleProps || {};
  const { className: subClass, ...subRest } = subProps || {};
  return (
    <div className="ar-card-head" role={role}>
      {mark ?? (Icon ? <Icon aria-hidden="true" focusable="false" className="ar-card-icon" /> : null)}
      <div className="ar-card-heading">
        {title ? <h3 id={titleId} className={`ar-card-title${titleClass ? ` ${titleClass}` : ""}`} {...titleRest}>{title}</h3> : null}
        {sub ? <p className={`ar-card-sub${subClass ? ` ${subClass}` : ""}`} {...subRest}>{sub}</p> : null}
      </div>
      {status ? (
        <span className="ar-card-status" data-tone={tone}>
          {tone === "done" ? <DrawnCheck /> : null}
          {status}
        </span>
      ) : null}
      {children}
    </div>
  );
}
