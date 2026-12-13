import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { Button } from "@/components/ui/button";
import { PageHead, Group, Row } from "@/admin/components/shared/kit";
import "./impostazioni.css";

/**
 * Avanzate: the guide on Oggi and the initial setup. Where a handoff is sent moved to
 * Impostazioni > Team (owner pick 9). Layout B; the destructive action sits on a red-soft fill.
 */
export function AdvancedSection({ footer }: { footer?: ReactNode }) {
  const { t, setOnboardingStep, setOnboardingCompleted, setFirstStepsHidden } = useApp();
  const [restarting, setRestarting] = useState(false);

  const restartOnboarding = async () => {
    setRestarting(true);
    try {
      await apiFetch("/settings", {
        method: "POST",
        body: JSON.stringify({ onboarding_step: 1, onboarding_completed: false }),
      });
      setOnboardingStep(1);
      setOnboardingCompleted(false);
      toast.success(t("advanced.onboardingRestarted"));
    } catch {
      toast.error(t("toast.settingsFailed"));
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div className="ars-page ark-split">
      <PageHead title={t("nav.leaves.impostazioni.avanzate")} help={t("advancedPage.subtitle")} />

      <Group label={t("advancedPage.guidesGroup")}>
        <Row label={t("firstSteps.title")} help={t("firstSteps.showHelp")}>
          <Button
            variant="secondary"
            onClick={() => {
              // The list on Oggi comes back with what is still to do.
              setFirstStepsHidden(false);
              toast.success(t("firstSteps.shownAgain"));
            }}
          >
            {t("firstSteps.showButton")}
          </Button>
        </Row>
      </Group>

      <Group label={t("advancedPage.dangerGroup")} className="ars-danger">
        <Row label={t("advanced.restartOnboarding")} help={t("advancedPage.restartDesc")}>
          <Button variant="secondary" disabled={restarting} onClick={() => void restartOnboarding()}>
            {restarting ? t("common.saving") : t("advancedPage.restart")}
          </Button>
        </Row>
      </Group>

      {footer}
    </div>
  );
}
