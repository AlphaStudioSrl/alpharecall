import type { ReactNode } from "react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HelpTooltip } from "./help-tooltip";

/**
 * A dialog's title with what the dialog is for behind a "?" (declutter, owner 2026-12-17): nothing is drawn
 * under the title, and the text stays the dialog's accessible description.
 */
export function DialogHeadingWithHelp({ title, help, label }: {
  title: ReactNode;
  help: ReactNode;
  /** The title's words, when `title` is not a plain string (the "?" button's name). */
  label?: string;
}) {
  return (
    <DialogHeader>
      {/* The line, not the title, keeps clear of the close button: the "?" stays right after the words. */}
      <span className="ark-help-line pr-6">
        <DialogTitle className="px-0">{title}</DialogTitle>
        <HelpTooltip text={help} label={label ?? (typeof title === "string" ? title : undefined)} />
      </span>
      <DialogDescription className="sr-only">{help}</DialogDescription>
    </DialogHeader>
  );
}
