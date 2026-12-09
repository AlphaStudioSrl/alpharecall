import { LAUNCHER_ICONS, launcherParts, type LauncherIconName, type LauncherStyle } from "@/lib/launcher-style";

/** One of the launcher's icons, attribute for attribute as src/launcher/launcher.ts draws it. */
function LauncherSvg({ name }: { name: LauncherIconName }) {
  const icon = LAUNCHER_ICONS[name];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={icon.className} aria-hidden="true">
      {icon.paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** What sits inside .ar-chat-launcher for a shape: shared by the app and the editor preview. */
export function LauncherContent({ style, label, sub, faceUrl }: { style: LauncherStyle; label: string; sub: string; faceUrl: string | null }) {
  return (
    <>
      {launcherParts(style, !!faceUrl).map((part) => {
        switch (part) {
          case "icon": return <LauncherSvg key={part} name="message" />;
          case "face": return <span key={part} className="ar-launcher-face" aria-hidden="true"><img src={faceUrl!} alt="" /></span>;
          case "dot": return <span key={part} className="ar-launcher-dot" aria-hidden="true" />;
          case "label": return <span key={part} className="ar-launcher-label">{label}</span>;
          case "lines": return (
            <span key={part} className="ar-launcher-lines">
              <span className="ar-launcher-label">{label}</span>
              <span className="ar-launcher-sub">{sub}</span>
            </span>
          );
          case "send": return <span key={part} className="ar-launcher-send" aria-hidden="true"><LauncherSvg name="send" /></span>;
        }
        return null;
      })}
    </>
  );
}
