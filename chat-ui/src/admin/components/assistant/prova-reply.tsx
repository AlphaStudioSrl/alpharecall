import type { ComponentProps } from "react";
import { SafeMarkdown } from "@/components/safe-markdown";
import { markdownComponents } from "@/components/tambo/markdown-components";
import { isFigure, textOf } from "./prova-components";

/**
 * The answer's markdown renderer (streamdown, highlight.js, DOMPurify: about
 * 500 KB). Prova loads it lazily, when the first answer arrives or the first
 * question is typed, so the empty test chat opens without it.
 */

/** The answer's markdown as the chat draws it, with figures kept whole in tables. */
export const provaMarkdownComponents = {
  ...markdownComponents,
  th: ({ children, style }: ComponentProps<"th">) => (
    <th className="border border-border bg-muted px-4 py-2 font-semibold" style={style} data-figure={isFigure(textOf(children)) ? "" : undefined}>
      {children}
    </th>
  ),
  td: ({ children, style }: ComponentProps<"td">) => (
    <td className="border border-border px-4 py-2" style={style} data-figure={isFigure(textOf(children)) ? "" : undefined}>
      {children}
    </td>
  ),
};

export default function ProvaReplyText({ text }: { text: string }) {
  return <SafeMarkdown components={provaMarkdownComponents}>{text}</SafeMarkdown>;
}
