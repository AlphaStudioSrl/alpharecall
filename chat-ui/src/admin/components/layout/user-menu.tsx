import { Languages, LifeBuoy, Moon, Sun } from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/admin/app-context";
import { initials } from "@/admin/components/shared/kit";
import { OPEN_SUPPORT_EVENT } from "./frame-events";

/**
 * The signed-in user's initials, opening the account menu: theme, interface
 * language and, for administrators only (S076), the AlphaRecall support chat
 * (what the old header showed as separate buttons).
 */
export function UserMenu() {
  const { t, theme, toggleTheme, toggleLang, currentUser, isAdmin } = useApp();
  const name = currentUser?.name || currentUser?.email || "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ar-me" aria-label={t("nav.shell.account")} title={name || t("nav.shell.account")}>
          {initials(name || "?")}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="ar-menu w-60">
        {name && (
          <>
            <DropdownMenuLabel className="ar-menu-who">
              <b>{currentUser.name || currentUser.email}</b>
              {currentUser.name && currentUser.email && <small>{currentUser.email}</small>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={toggleTheme}>
          {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {theme === "dark" ? t("nav.shell.themeLight") : t("nav.shell.themeDark")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={toggleLang}>
          <Languages aria-hidden="true" />
          {/* The row switches at once: it names the action, as the theme row above does (it read "Lingua  Italiano",
              a value with no chevron, visual sweep 2026-12-17). Ctrl K uses the same words. */}
          {t("nav.palette.a.language")}
        </DropdownMenuItem>
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event(OPEN_SUPPORT_EVENT))}>
              <LifeBuoy aria-hidden="true" />
              {t("nav.shell.support")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
