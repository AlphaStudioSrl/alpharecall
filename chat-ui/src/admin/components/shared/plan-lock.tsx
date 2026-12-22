/**
 * The one block for a feature the site's plan does not include (owner's pick 16, docs/FLOW-FIXES.md):
 * one line saying what the plan adds, and a button that names the plan and opens Impostazioni > Piano
 * with that plan selected (`?plan=<tier>`, read by upgrade-page.tsx). Never a price or a saving.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2, Lock } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { useNavigate } from "@/admin/lib/nav-context";
import { errorText } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { cn } from "@/admin/lib/utils";
import "./plan-lock.css";

/** The paid tiers a feature can need: Base (pro), Performance (business), Business (enterprise). */
export type LockPlan = "pro" | "business" | "enterprise";
const LOCK_PLANS: readonly string[] = ["pro", "business", "enterprise"];

export function PlanLock({ plan, text, testId, refresh = false, className }: {
  plan: LockPlan;
  /** What the plan adds, one line ("Con Business ..."): the planLock.* strings. */
  text: string;
  testId?: string;
  /** "Hai già cambiato piano? Aggiorna": reads the plan again (helpdesk, Team di supporto). */
  refresh?: boolean;
  className?: string;
}) {
  const { t, refreshLicenseTier } = useApp();
  const navigate = useNavigate();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <div className={cn("ark-lock", className)} data-testid={testId} data-plan={plan}>
      <span className="ark-lock-body">
        <Lock className="ark-lock-icon" aria-hidden="true" />
        <p className="ark-lock-text">{text}</p>
      </span>
      <span className="ark-lock-actions">
        {refresh && refreshLicenseTier && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                const tier = await refreshLicenseTier({ throwOnError: true });
                // With the plan it needs, the lock goes away by itself; otherwise the click needs an answer.
                if (LOCK_PLANS.indexOf(tier) < LOCK_PLANS.indexOf(plan)) toast.info(t("plans.notChangedYet"));
              } catch (error) {
                toast.error(errorText(error, t("plans.checkFailed")));
              } finally {
                setRefreshing(false);
              }
            }}
          >
            {refreshing && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
            {t("planLock.refresh")}
          </Button>
        )}
        <Button type="button" size="sm" onClick={() => navigate("impostazioni/piano", { params: { plan } })}>
          {interpolate(t("plans.switchTo"), { plan: t(`plans.${plan}`) })}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}
