/**
 * Personalizzazione > Aspetto > Finestra > "Schermo intero sul telefono" (card 9khuv3tqzh3f).
 * On (the default, and what every widget did before the setting existed) the open chat covers a
 * phone's whole screen. Off, it opens as a sheet that leaves the top of the page in view, with
 * the widget's corner radius. Docked panels (page slots) keep their slot either way.
 * chat_config.phoneFullscreen, saved by class-ar-settings.php::sanitize_widget_appearance.
 */
export function phoneOpensFullscreen(config: { phoneFullscreen?: unknown } | null | undefined): boolean {
  const value = config?.phoneFullscreen;
  return !(value === false || value === 0 || value === "0" || value === "false");
}
