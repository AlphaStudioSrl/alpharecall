/**
 * The Ctrl K palette, loaded when it is first wanted.
 *
 * The palette brings the Radix dialog, the whole nav tree and the record
 * search; nothing of it shows until Ctrl/Cmd K or the top bar's search pill.
 * Until then only this listener is mounted. The first request mounts the
 * palette's chunk and opens it once it is there; the palette is also mounted
 * when the browser is idle a few seconds after load, so the first Ctrl K
 * normally finds it ready.
 */
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { isPaletteShortcut, openCommandPalette, OPEN_PALETTE_EVENT } from "./frame-events";

const CommandPalette = lazy(async () => ({
  default: (await import("@/admin/components/command-palette/command-palette")).CommandPalette,
}));

/** Mount at idle this long after the frame, if nobody asked before. */
const IDLE_MOUNT_MS = 2500;

type PaletteRequest = { opener: HTMLElement | null };

/** A palette chunk that does not arrive leaves the shortcut dead, not the app. */
class PaletteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Rendered after the palette in the same Suspense boundary, so its effect runs
 * once the palette's own listeners are registered: from then on the palette
 * handles the shortcut, and a request made while its chunk was loading opens it.
 */
function PaletteReady({ takeRequest, onReady }: { takeRequest: () => PaletteRequest | null; onReady: () => void }) {
  useEffect(() => {
    onReady();
    const request = takeRequest();
    if (request) openCommandPalette(request.opener ?? undefined);
  }, [takeRequest, onReady]);
  return null;
}

export function PaletteLauncher() {
  const [mounted, setMounted] = useState(false);
  // Listening ends when the palette listens itself, not when its chunk was asked for.
  const [ready, setReady] = useState(false);
  // A request made before the palette was there, replayed once it is.
  const requestRef = useRef<PaletteRequest | null>(null);
  const mountedRef = useRef(false);

  const takeRequest = useCallback(() => {
    const request = requestRef.current;
    requestRef.current = null;
    return request;
  }, []);
  const onReady = useCallback(() => setReady(true), []);

  useEffect(() => {
    if (ready) return;
    const want = (opener: HTMLElement | null) => {
      requestRef.current = { opener };
      mountedRef.current = true;
      setMounted(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      // Same capture-phase claim as the palette: WordPress's own palette
      // (a bubble listener on document) must not open as well.
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement;
      want(active instanceof HTMLElement ? active : null);
    };
    const onOpen = (event: Event) => {
      want((event as CustomEvent<{ opener?: HTMLElement }>).detail?.opener ?? null);
    };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);

    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    const mountIdle = () => {
      if (mountedRef.current) return;
      mountedRef.current = true;
      setMounted(true);
    };
    const timer = window.setTimeout(() => {
      if (idle) idle(mountIdle, { timeout: 2000 });
      else mountIdle();
    }, IDLE_MOUNT_MS);

    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
      window.clearTimeout(timer);
    };
  }, [ready]);

  if (!mounted) return null;
  return (
    <PaletteBoundary>
      <Suspense fallback={null}>
        <CommandPalette />
        <PaletteReady takeRequest={takeRequest} onReady={onReady} />
      </Suspense>
    </PaletteBoundary>
  );
}
