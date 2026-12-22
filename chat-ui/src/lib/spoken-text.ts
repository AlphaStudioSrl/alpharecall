/**
 * An answer's text without its Markdown marks, for a screen reader's live region: a link reads as its
 * words, never as its address, and a table row as its cells.
 */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/^\s*```.*$/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[\s|:]*-{3,}[\s|:-]*$/gm, "")
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, "")
    .replace(/\*{1,3}|__|~~|`/g, "")
    .replace(/[ \t]*\|[ \t]*/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}
