import { useEffect, useRef, useState } from "react";
import { onMediaChange } from "@/widget-timing";

export { motionDuration, scheduleVisibleTimeout } from "@/widget-timing";

export type MotionSettings = {
  motionStyle?: string;
  motionSpeed?: string;
  animateMessages?: boolean;
  launcherRepeat?: string;
  launcherInterval?: number;
};

// The shared scheduler leaves a quiet interval between brief launcher gestures.
// Hidden tabs and reduced motion stop the timer, including inside the preview.
// `played`: the page's launcher (src/launcher) already made the first gesture
// before the app took over, so the first one is skipped ("interval" waits one
// interval instead) rather than repeated the moment the app mounts.
export function useLauncherMotion(animation: string, enabled: boolean, settings: MotionSettings, replay = 0, played = false) {
  const consumed = useRef(false);
  const skipFirst = useRef(played);
  const [cycle, setCycle] = useState(0);
  const [active, setActive] = useState(false);
  const { motionStyle = "subtle", launcherRepeat = "once", launcherInterval = 15 } = settings;
  useEffect(() => { consumed.current = false; }, [animation, motionStyle, launcherRepeat, replay]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); setActive(false); };
    const run = () => {
      clearTimeout(timer);
      if (!enabled || animation === "none" || motionStyle === "none" || media.matches || document.visibilityState === "hidden") {
        setActive(false);
        return;
      }
      if (consumed.current && launcherRepeat === "once") { setActive(false); return; }
      consumed.current = true;
      if (skipFirst.current) {
        skipFirst.current = false;
        setActive(false);
        if (launcherRepeat === "interval") timer = setTimeout(run, Math.max(8, Math.min(60, launcherInterval)) * 1000);
        return;
      }
      setCycle((n) => n + 1);
      setActive(true);
      timer = setTimeout(() => {
        setActive(false);
        if (launcherRepeat === "interval") timer = setTimeout(run, Math.max(8, Math.min(60, launcherInterval)) * 1000);
      }, 1800);
    };
    const visibility = () => document.visibilityState === "hidden" ? stop() : run();
    run();
    const unlisten = onMediaChange(media, run);
    document.addEventListener("visibilitychange", visibility);
    return () => { clearTimeout(timer); unlisten(); document.removeEventListener("visibilitychange", visibility); };
  }, [animation, enabled, motionStyle, launcherRepeat, launcherInterval, replay]);
  return { animation: active ? animation : "none", cycle };
}
