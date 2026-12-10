/**
 * The API's answer when this browser's visitor token names no visitor any more
 * (the site owner deleted the visitor, an erasure request): a 403 the plugin
 * passes on with code "visitor_unknown" (REST JSON body, chat stream SSE frame).
 * The widget then forgets the token and its threads and starts a new visitor.
 * A ban never carries this code, so it stays a dead end.
 */
export const VISITOR_UNKNOWN = "visitor_unknown";

/** A 403 whose JSON body carries code visitor_unknown. Reads a clone: the response stays unread. */
export async function isVisitorUnknown(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body = await response.clone().json();
    return !!body && typeof body === "object" && (body as { code?: unknown }).code === VISITOR_UNKNOWN;
  } catch {
    return false;
  }
}
