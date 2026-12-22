/** Timing helpers without React: the launcher (src/launcher) runs them before the app loads. */

export function motionDuration(speed?: string) {
  return speed === "snappy" ? 180 : speed === "relaxed" ? 360 : 260;
}

// Count only visible time before an unsolicited greeting is eligible to appear.
export function scheduleVisibleTimeout(callback: () => void, delay: number) {
  let remaining = delay;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      remaining = Math.max(0, remaining - (Date.now() - started));
      timer = undefined;
    }
    if (document.visibilityState !== "hidden") {
      started = Date.now();
      timer = setTimeout(() => {
        document.removeEventListener("visibilitychange", update);
        callback();
      }, remaining);
    }
  };
  update();
  document.addEventListener("visibilitychange", update);
  return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
}

/** Hear a media query change; gives back the way to stop. Safari before 14 has only addListener / removeListener. */
export function onMediaChange(media: Partial<MediaQueryList>, fn: () => void): () => void {
  if (media.addEventListener) {
    media.addEventListener("change", fn);
    return () => media.removeEventListener?.("change", fn);
  }
  media.addListener?.(fn);
  return () => media.removeListener?.(fn);
}

export type LauncherMotionSettings = {
  motionStyle?: string;
  launcherRepeat?: string;
  launcherInterval?: number;
};

/**
 * The launcher's gesture before the app has loaded: the same schedule as
 * useLauncherMotion (one 1.8 s gesture, again every interval when asked;
 * nothing under reduced motion or in a hidden tab), written to the button's
 * data-animation. `played()` tells the app to skip its own first gesture.
 */
export function startLauncherMotion(button: HTMLElement, animation: string, settings: LauncherMotionSettings) {
  const { motionStyle = "subtle", launcherRepeat = "once", launcherInterval = 15 } = settings;
  // A page (or a test) may stub matchMedia to give back nothing: read it as "no preference", never throw.
  const media: Partial<MediaQueryList> = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let played = false;
  const set = (value: string) => button.setAttribute("data-animation", value);
  const stop = () => { clearTimeout(timer); set("none"); };
  const run = () => {
    clearTimeout(timer);
    if (animation === "none" || motionStyle === "none" || media.matches || document.visibilityState === "hidden") { set("none"); return; }
    if (played && launcherRepeat === "once") { set("none"); return; }
    played = true;
    set(animation);
    timer = setTimeout(() => {
      set("none");
      if (launcherRepeat === "interval") timer = setTimeout(run, Math.max(8, Math.min(60, launcherInterval)) * 1000);
    }, 1800);
  };
  const visibility = () => (document.visibilityState === "hidden" ? stop() : run());
  run();
  const unlisten = onMediaChange(media, run);
  document.addEventListener("visibilitychange", visibility);
  return {
    played: () => played,
    dispose: () => { clearTimeout(timer); unlisten(); document.removeEventListener("visibilitychange", visibility); },
  };
}
