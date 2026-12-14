// A relative link is resolved against this placeholder: one that lands on another
// origin ("//host", "/\host", which browsers read as "//host") is not relative.
const RELATIVE_BASE = "https://relative.invalid/a/b";

export function sanitizeHref(href?: string): string | undefined {
  if (!href) return undefined;
  const candidate = href.trim();
  if (!candidate) return undefined;

  if (
    candidate.startsWith("/") ||
    candidate.startsWith("./") ||
    candidate.startsWith("../") ||
    candidate.startsWith("?") ||
    candidate.startsWith("#")
  ) {
    if (candidate.startsWith("//")) return undefined;
    // A backslash is a slash to the browser's URL parser (S085).
    if (candidate.includes("\\")) return undefined;
    // eslint-disable-next-line no-control-regex -- intentionally matching control characters
    if (/[\u0000-\u001F\u007F]/.test(candidate)) return undefined;
    try {
      if (new URL(candidate, RELATIVE_BASE).origin !== new URL(RELATIVE_BASE).origin) return undefined;
    } catch {
      return undefined;
    }
    return candidate;
  }

  // "\\host" and other backslash forms are not URLs we write.
  if (candidate.includes("\\")) return undefined;
  try {
    const url = new URL(candidate);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return url.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}
