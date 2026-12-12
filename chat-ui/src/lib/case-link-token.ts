/**
 * The link in a case e-mail: <site>/?alpharecall_case=<token>. Read by the
 * page's launcher (it must load the app at once) and by the app (it exchanges
 * the token for the conversation, lib/case-link.ts). Kept apart from the
 * exchange so the launcher stays small.
 */
export const CASE_LINK_PARAM = "alpharecall_case";
/** The shape the proxy accepts (class-ar-rest.php visitor_case_link). */
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

/** The parameter's value when the page was opened from a case e-mail, well-formed or not; null without it. */
export function caseLinkParam(search: string = typeof window === "undefined" ? "" : window.location.search): string | null {
  if (!search.includes(CASE_LINK_PARAM)) return null;
  try {
    return new URLSearchParams(search).get(CASE_LINK_PARAM);
  } catch {
    return null;
  }
}

export const caseLinkTokenValid = (token: string): boolean => TOKEN.test(token);
