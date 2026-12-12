/**
 * Join the REST base WordPress prints (rest_url("alpharecall/v1")) with a
 * route path that may carry its own query string.
 *
 * With pretty permalinks the base is ".../wp-json/alpharecall/v1" and the path
 * is simply appended. With plain permalinks (the WordPress default on a fresh
 * install) it is ".../index.php?rest_route=/alpharecall/v1": the route then
 * lives inside the query, so the path's "?" must become "&", otherwise
 * WordPress reads "/feedback?limit=200" as the route name and answers
 * rest_no_route.
 */
export function restEndpoint(base: string, path: string): string {
  const root = String(base || "").replace(/\/$/, "");
  if (!root.includes("?")) return `${root}${path}`;
  const mark = path.indexOf("?");
  if (mark < 0) return `${root}${path}`;
  return `${root}${path.slice(0, mark)}&${path.slice(mark + 1)}`;
}

/**
 * A route path carrying the page's language, read from the stream address
 * WordPress printed for this page ("...&lang=en" on a Polylang site, see
 * class-ar-languages.php). The path is unchanged on a one-language site.
 */
export function pageLanguagePath(path: string, streamUrl: string): string {
  let lang = "";
  try {
    lang = new URL(String(streamUrl || ""), "https://x.invalid").searchParams.get("lang") || "";
  } catch {
    return path;
  }
  if (!/^[a-z0-9_-]{2,12}$/i.test(lang)) return path;
  return `${path}${path.includes("?") ? "&" : "?"}lang=${lang.toLowerCase()}`;
}
