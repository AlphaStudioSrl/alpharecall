import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from "react";
import { getConfig, localizedId, type AdminSettings, type LicenseTier } from "./lib/config";
import { apiFetch } from "./lib/api";
import { useTheme, type Theme } from "./hooks/use-theme";
import { useLang } from "./hooks/use-lang";
import { syncWpSidebarLang, type SupportedLang, type TFunction } from "./lib/i18n";
import { readFirstSteps, type FirstStepKey, type FirstStepsState } from "./components/dashboard/first-steps-model";

interface AppContextValue {
  // Settings
  settings: AdminSettings;
  updateSettings: (patch: Partial<AdminSettings>) => void;
  // Theme
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  // Language
  lang: SupportedLang;
  setLang: (l: SupportedLang) => void;
  toggleLang: () => void;
  t: TFunction;
  // Onboarding
  onboardingStep: number;
  setOnboardingStep: (step: number) => void;
  onboardingCompleted: boolean;
  setOnboardingCompleted: (v: boolean) => void;
  // First steps (the rows on Oggi): what the owner has done, and whether the list is hidden
  firstSteps: FirstStepsState;
  markFirstStep: (step: FirstStepKey) => void;
  setFirstStepsHidden: (hidden: boolean) => void;
  // License
  licenseTier: LicenseTier;
  /** Reads the plan again. A failed read gives the plan already known, or throws with `throwOnError`. */
  refreshLicenseTier: (options?: { throwOnError?: boolean }) => Promise<LicenseTier>;
  // Upgrade URL
  upgradeUrl: string;
  pluginVersion: string;
  // Role-based access
  userRole: "admin" | "support";
  isAdmin: boolean;
  isWpAdmin: boolean;
  /** public_name: what a reply without a profile is signed with ("" = unsigned, shown as "Team"). */
  currentUser: { id: number; name: string; public_name?: string; email: string; avatar_url: string };
  linkedProfileId: number;
  setLinkedProfileId: (id: number) => void;
  // Granular RBAC
  role: "owner" | "admin" | "agent" | "viewer";
  permissions: string[];
  can: (permission: string) => boolean;
}

/** Everything but the settings object, which changes on every keystroke of an editor. */
export type AppStaticValue = Omit<AppContextValue, "settings">;

/*
 * Two contexts. The settings object is replaced on every keystroke or slider
 * move of Personalizzazione and Impostazioni (use-settings updates it before
 * the debounced save); in one context with the rest, that re-rendered the
 * app's root and with it every page and card. The static part (language,
 * theme, role, onboarding, first steps, plan) changes rarely; the shell's root
 * components read only that (useAppStatic), so a settings change re-renders
 * just the components that call useApp().
 */
const AppStaticContext = createContext<AppStaticValue | null>(null);
const AppSettingsContext = createContext<AdminSettings | null>(null);

const LICENSE_CHECK_KEY = "ar-license-checked";
const LICENSE_CHECK_MS = 10 * 60_000;

const licenseCheckKey = () => `${LICENSE_CHECK_KEY}:${getConfig()?.settings?.tenant_id ?? ""}`;

/** True when this tab checked the plan successfully in the last few minutes. */
function licenseCheckedRecently(): boolean {
  try {
    return Date.now() - (Number(sessionStorage.getItem(licenseCheckKey())) || 0) < LICENSE_CHECK_MS;
  } catch {
    // No storage: check every time, as before.
    return false;
  }
}

function noteLicenseChecked(): void {
  try {
    sessionStorage.setItem(licenseCheckKey(), String(Date.now()));
  } catch {
    // No storage: the next load checks again.
  }
}

/** The whole app context, settings included. Re-renders when the settings change. */
export function useApp(): AppContextValue {
  const ctx = useContext(AppStaticContext);
  const settings = useContext(AppSettingsContext);
  if (!ctx || !settings) throw new Error("useApp must be used within AppProvider");
  return useMemo(() => ({ ...ctx, settings }), [ctx, settings]);
}

/** The app context without the settings: does not re-render on a settings edit. */
export function useAppStatic(): AppStaticValue {
  const ctx = useContext(AppStaticContext);
  if (!ctx) throw new Error("useAppStatic must be used within AppProvider");
  return ctx;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  // getConfig gives the localized values their PHP types back ("3" → 3, "1" → true).
  const config = getConfig();
  const adminConfig = (config || {}) as any;
  const userRole = (adminConfig.userRole || "admin") as "admin" | "support";
  const isAdmin = userRole === "admin";
  const isWpAdmin = adminConfig.isWpAdmin === true;
  // The localized config is one object for the page's life: these are stable.
  const currentUser = useMemo(
    () => adminConfig.currentUser || { id: 0, name: "", email: "", avatar_url: "" },
    [adminConfig.currentUser]
  );
  const [linkedProfileId, setLinkedProfileIdState] = useState<number>(() => localizedId(adminConfig.linkedProfileId));
  const setLinkedProfileId = useCallback((id: number) => setLinkedProfileIdState(localizedId(id)), []);

  // Granular RBAC — role and permissions come from PHP localized config.
  // Fall back to deriving from userRole so existing sessions remain fully functional.
  const role = (adminConfig.role ||
    (isAdmin ? "admin" : "viewer")) as "owner" | "admin" | "agent" | "viewer";
  const configPermissions: string[] | undefined = adminConfig.permissions;
  const permissions = useMemo<string[]>(() => configPermissions || [], [configPermissions]);
  const can = useCallback((permission: string) => permissions.includes(permission), [permissions]);

  const [settings, setSettings] = useState<AdminSettings>(
    config.settings || ({} as AdminSettings)
  );
  const [onboardingStep, setOnboardingStep] = useState(
    config.settings?.onboarding_step ?? 0
  );
  const [onboardingCompleted, setOnboardingCompleted] = useState(
    config.settings?.onboarding_completed ?? false
  );
  const [firstSteps, setFirstSteps] = useState<FirstStepsState>(() =>
    readFirstSteps(config.settings?.first_steps)
  );
  // Ref mirrors state so a mark and a hide never race each other.
  const firstStepsRef = useRef<FirstStepsState>(firstSteps);

  // The server stamps the time and never unsets a step, so only what changed
  // is sent. Best effort: a failed save still ticks the row for this session.
  // POST /settings is for administrators, and so is the list.
  const saveFirstSteps = useCallback((next: FirstStepsState, body: Record<string, unknown>) => {
    firstStepsRef.current = next;
    setFirstSteps(next);
    if (!isAdmin) return;
    apiFetch("/settings", {
      method: "POST",
      body: JSON.stringify({ first_steps: body }),
    }).catch(() => {});
  }, [isAdmin]);

  const markFirstStep = useCallback((step: FirstStepKey) => {
    const current = firstStepsRef.current;
    if (!isAdmin || current.done[step]) return;
    saveFirstSteps(
      { ...current, done: { ...current.done, [step]: Math.floor(Date.now() / 1000) } },
      { done: [step] }
    );
  }, [isAdmin, saveFirstSteps]);

  const setFirstStepsHidden = useCallback((hidden: boolean) => {
    const current = firstStepsRef.current;
    if (current.hidden === hidden) return;
    saveFirstSteps({ ...current, hidden }, { hidden });
  }, [saveFirstSteps]);

  const { theme, setTheme, toggleTheme } = useTheme();
  const { lang, setLang, toggleLang, t } = useLang();
  const [licenseTier, setLicenseTier] = useState<LicenseTier>(
    config.licenseTier || "free"
  );

  const updateSettings = useCallback(
    (patch: Partial<AdminSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  // /license/refresh is admin-only (require_admin): a support user's call
  // only ever came back 403. They keep the tier PHP localized.
  const refreshLicenseTier = useCallback(async (options?: { throwOnError?: boolean }): Promise<LicenseTier> => {
    if (!isAdmin) return licenseTier;
    try {
      const res = await apiFetch<{ tier: LicenseTier }>("/license/refresh", {
        method: "POST",
      });
      if (res.tier) {
        setLicenseTier(res.tier);
        return res.tier;
      }
    } catch (error) {
      if (options?.throwOnError) throw error;
    }
    return licenseTier;
  }, [licenseTier, isAdmin]);

  // Sync WordPress sidebar labels whenever language changes
  useEffect(() => {
    syncWpSidebarLang(t);
  }, [lang, t]);

  // Auto-refresh tier on mount to catch stale transient cache. Once per tab
  // every few minutes: each full page load used to send it (a WordPress boot
  // plus a call to the API), and checkout and the plan page refresh it
  // themselves when the tier can actually have changed.
  const didRefreshTier = useRef(false);
  useEffect(() => {
    if (didRefreshTier.current) return;
    didRefreshTier.current = true;
    if (!isAdmin || licenseCheckedRecently()) return;
    void apiFetch<{ tier: LicenseTier }>("/license/refresh", { method: "POST" })
      .then((res) => {
        if (res?.tier) setLicenseTier(res.tier);
        noteLicenseChecked();
      })
      .catch(() => {
        // Not recorded: the next page load asks again.
      });
  }, [isAdmin]);

  const upgradeUrl = config.upgradeUrl || "https://alpharecall.com/pricing/";
  const pluginVersion = config.pluginVersion;
  const value = useMemo<AppStaticValue>(
    () => ({
      updateSettings,
      theme,
      setTheme,
      toggleTheme,
      lang,
      setLang,
      toggleLang,
      t,
      onboardingStep,
      setOnboardingStep,
      onboardingCompleted,
      setOnboardingCompleted,
      firstSteps,
      markFirstStep,
      setFirstStepsHidden,
      licenseTier,
      refreshLicenseTier,
      upgradeUrl,
      pluginVersion,
      userRole,
      isAdmin,
      isWpAdmin,
      currentUser,
      linkedProfileId,
      setLinkedProfileId,
      role,
      permissions,
      can,
    }),
    [
      updateSettings, theme, setTheme, toggleTheme, lang, setLang, toggleLang, t,
      onboardingStep, onboardingCompleted, firstSteps, markFirstStep,
      setFirstStepsHidden, licenseTier, refreshLicenseTier, upgradeUrl, pluginVersion,
      userRole, isAdmin, isWpAdmin, currentUser, linkedProfileId, setLinkedProfileId,
      role, permissions, can,
    ]
  );

  return (
    <AppStaticContext.Provider value={value}>
      <AppSettingsContext.Provider value={settings}>{children}</AppSettingsContext.Provider>
    </AppStaticContext.Provider>
  );
}
