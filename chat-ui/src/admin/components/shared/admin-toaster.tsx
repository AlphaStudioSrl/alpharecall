/**
 * The admin's toasts, for the plugin entry and the dev harness alike.
 *
 * They sit at the top centre, under the WordPress admin bar (32px). At the
 * bottom right they covered the buttons that had just been pressed: "Segna
 * come fatta" and "Rispondi via email" in the Richieste sheet, the Inbox
 * composer's send button. On a phone they sit at the very top, over the admin
 * bar, so they stay above the bottom sheet's top bar (status, menu, close).
 */
import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { getStoredLang } from "@/admin/lib/i18n";
import { readTheme, THEME_ROOT_ID, type Theme } from "@/admin/hooks/use-theme";

/**
 * The dashboard's own theme (owner, 2026-12-11: the toasts were always dark green, theme="dark" with richColors,
 * on a light dashboard too). Read from #alpharecall-admin-app's data-theme, and followed when the toggle changes it.
 */
function useDashboardTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    const root = document.getElementById(THEME_ROOT_ID);
    if (!root) return;
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    setTheme(readTheme());
    return () => observer.disconnect();
  }, []);
  return theme;
}

/** The dashboard's card surface and text, with no outline: a toast looks like the rest of the admin. */
const TOAST_CLASS = "!bg-card !text-foreground !border-0";
/** Its text size and the shadow of every floating surface (sonner's own is lost on a dark page). */
const TOAST_STYLE = { fontSize: "var(--ar-fs-md)", boxShadow: "var(--ar-sh-float)" };

export function AdminToaster({ className = TOAST_CLASS }: { className?: string }) {
  const theme = useDashboardTheme();
  return (
    <Toaster
      position="top-center"
      offset={{ top: 48 }}
      mobileOffset={{ top: 8 }}
      // sonner appends the shortcut (" alt+T") itself.
      containerAriaLabel={getStoredLang() === "en" ? "Notifications, open with" : "Notifiche, apri con"}
      // Errors keep a red icon (richColors used to paint the whole toast); the rest stays the dashboard's own colours.
      toastOptions={{ className, style: TOAST_STYLE, classNames: { error: "[&_[data-icon]]:!text-destructive" } }}
      // sonner sets a system font on its list, which stopped the dashboard's from being inherited.
      style={{ fontFamily: "var(--ar-font)" }}
      theme={theme}
    />
  );
}
