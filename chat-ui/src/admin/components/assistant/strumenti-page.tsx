import { useApp } from "@/admin/app-context";
import { PageHead } from "@/admin/components/shared/kit";
import { named } from "@/admin/lib/i18n";
import { ToolSettingsSection } from "@/admin/components/settings/tool-settings-section";
import { assistantName } from "./shared";

/**
 * Addestramento > Strumenti: what the assistant can do for visitors, grouped by
 * what the visitor gets. Its name, role and way of talking are in
 * Personalizzazione > Assistente; Google Calendar is in Integrazioni e canali.
 */
export function StrumentiPage() {
  const { t, settings } = useApp();
  const name = assistantName(settings, "");
  return (
    <div className="as-page">
      <PageHead
        title={t("nav.leaves.assistente.strumenti")}
        help={named(t, "nav.leaves.assistente.strumentiDescription", name)}
      />
      <ToolSettingsSection />
    </div>
  );
}
