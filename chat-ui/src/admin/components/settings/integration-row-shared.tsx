import { useEffect, useState } from "react";
import { ApiRequestError } from "@/admin/lib/rate-limit";
import { Button } from "@/components/ui/button";
import { Loader2 } from "@/components/icons";

// The native select of the other integration screens (google-calendar-setup.tsx).
export const SELECT_CLASS =
  "flex min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

/** What the API said went wrong, in its own (Italian) words; else the screen's sentence. */
export function reason(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.status >= 400 && error.status < 600 && error.message) return error.message;
  return fallback;
}

/** While the provider's consent page is open in another tab: read the state again every few seconds. */
export function usePoll(active: boolean, read: () => void, everyMs = 3000) {
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(read, everyMs);
    return () => window.clearInterval(timer);
    // `read` is the caller's stable loader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, everyMs]);
}

/** Test and disconnect, the last line of a connected integration. Disconnecting asks first. */
export function ConnectionActions({
  labels,
  busy,
  onTest,
  onDisconnect,
}: {
  labels: { test: string; disconnect: string; confirm: string; cancel: string };
  busy: "test" | "disconnect" | null;
  onTest: () => void;
  onDisconnect: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div className="grid gap-3">
        <p className="text-sm">{labels.confirm}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy !== null} onClick={() => setAsking(false)}>{labels.cancel}</Button>
          <Button variant="destructive" disabled={busy !== null} onClick={onDisconnect}>
            {busy === "disconnect" && <Loader2 className="size-4 animate-spin" />}
            {labels.disconnect}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap justify-between gap-2">
      <Button variant="ghost" disabled={busy !== null} onClick={() => setAsking(true)}>{labels.disconnect}</Button>
      <Button variant="secondary" disabled={busy !== null} onClick={onTest}>
        {busy === "test" && <Loader2 className="size-4 animate-spin" />}
        {labels.test}
      </Button>
    </div>
  );
}
