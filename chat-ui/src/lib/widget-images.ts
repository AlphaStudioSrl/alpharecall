import { createContext } from "react";
import type { WidgetTheme } from "@/lib/widget-image-urls";

export { avatarImageUrl, launcherImageUrl, type LauncherImageMode, type WidgetTheme } from "@/lib/widget-image-urls";

/** The theme the widget is showing ("Scuro", or "Automatico" resolved on the host page). */
export const WidgetThemeContext = createContext<WidgetTheme>("light");
