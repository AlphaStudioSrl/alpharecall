import { Languages } from "lucide-react";
import { useApp } from "@/admin/app-context";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { interpolate, plural } from "@/admin/lib/i18n";
import type { IndexedDocument } from "@/admin/hooks/use-documents";

/**
 * A site in more than one language (Polylang): GET /knowledge/stats carries
 * `languages` only for such a site, and each synced page its `meta.language`.
 * A site with one language has neither, and nothing of this file is drawn.
 */
export interface LanguagesSummary {
  default: string;
  languages: { code: string; pages: number; untranslated: number; default: boolean }[];
}

/** "inglese" / "English" for "en", in the dashboard's language; the code itself when the browser knows no name. */
export function languageName(code: string, uiLang = "it"): string {
  try {
    const name = new Intl.DisplayNames([uiLang], { type: "language" }).of(code);
    if (name && name.toLowerCase() !== code.toLowerCase()) return name;
  } catch {
    // an odd code, or a browser without Intl.DisplayNames: the code is still true
  }
  return code.toUpperCase();
}

/** The language a synced page is in, when its site has more than one. */
export function docLanguage(doc: IndexedDocument): string | null {
  const lang = doc.meta?.language?.lang;
  return typeof lang === "string" && lang ? lang : null;
}

export function LanguageSummary({ summary }: { summary?: LanguagesSummary | null }) {
  const { t, lang } = useApp();
  const rows = summary?.languages?.filter((row) => row && typeof row.code === "string") ?? [];
  if (!summary || rows.length < 2) return null;
  const main = languageName(summary.default, lang);
  return (
    <div className="as-suggest as-languages" data-testid="content-languages">
      <div className="as-suggest-head">
        <Languages aria-hidden="true" />
        <LabelWithHelp help={interpolate(t("assistant.contenuti.languagesHint"), { main })} label={t("assistant.contenuti.languagesTitle")}>
          <h3 className="text-[length:var(--ar-fs-sm)] font-medium">{t("assistant.contenuti.languagesTitle")}</h3>
        </LabelWithHelp>
      </div>
      <ul className="flex flex-col gap-1.5 text-[length:var(--ar-fs-sm)]">
        {rows.map((row) => (
          <li key={row.code} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-medium capitalize">{languageName(row.code, lang)}</span>
            {row.default ? <span className="as-muted">{t("assistant.contenuti.languageMain")}</span> : null}
            <span className="as-num as-muted">
              {plural(t, "assistant.contenuti.languagePagesOne", "assistant.contenuti.languagePagesMany", row.pages)}
            </span>
            {!row.default && row.untranslated > 0 ? (
              <span className="as-muted">
                {plural(t, "assistant.contenuti.languageMissingOne", "assistant.contenuti.languageMissingMany", row.untranslated, { main })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
