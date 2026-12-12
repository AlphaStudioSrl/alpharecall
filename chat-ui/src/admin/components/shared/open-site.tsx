/**
 * The button of an empty screen that teaches: it opens the owner's own site,
 * where the first chat is written. Opening it is also the first step "Guarda
 * la chat sul tuo sito" (Oggi). Nothing is drawn when the address is unknown.
 */
import { ExternalLink } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useApp } from "@/admin/app-context";
import { getConfig } from "@/admin/lib/config";

export function OpenSiteButton({ label, variant = "default" }: { label?: string; variant?: "default" | "secondary" }) {
  const { t, markFirstStep } = useApp();
  const siteUrl = getConfig()?.siteUrl;
  if (!siteUrl) return null;
  return (
    <Button asChild variant={variant}>
      <a href={siteUrl} target="_blank" rel="noopener noreferrer" onClick={() => markFirstStep?.("site")}>
        {label ?? t("firstSteps.openSiteChat")}
        <ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
    </Button>
  );
}
