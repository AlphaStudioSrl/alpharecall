import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { getConfig } from "@/admin/lib/config";
import { Button } from "@/components/ui/button";
import { Check, Copy } from "@/components/icons";
import { Group, Row } from "@/admin/components/shared/kit";
import { interpolate } from "@/admin/lib/i18n";

/*
 * The ready-made text a customer adds to their own privacy policy and cookie policy
 * (kanban "mettere a disposizione la privacy policy già pronta"). The wording is the
 * owner's, kept verbatim and in Italian whatever the dashboard language: it is the
 * text of an Italian site's legal page. Only the three facts the plugin can know are
 * filled in (company, retention days, contact e-mail); an unknown one stays as its
 * visible [placeholder] for the customer to replace.
 */

export const POLICY_PLACEHOLDERS = {
  company: "[Nome dell'azienda]",
  days: "[numero]",
  email: "[email dell'azienda]",
} as const;

export interface PolicyFacts {
  company?: string;
  /** Days the conversations are kept (also the browser copy's lifetime, src/lib/storage-expiry.ts). */
  days?: number | null;
  email?: string;
}

function filled(facts: PolicyFacts) {
  const company = (facts.company || "").trim() || POLICY_PLACEHOLDERS.company;
  const email = (facts.email || "").trim() || POLICY_PLACEHOLDERS.email;
  const n = Number(facts.days);
  const days = Number.isInteger(n) && n > 0 ? (n === 1 ? "1 giorno" : `${n} giorni`) : `${POLICY_PLACEHOLDERS.days} giorni`;
  return { company, email, days };
}

export const POLICY_TITLE = "Assistente virtuale (chat)";

/** The privacy-policy section: its title, then one string per paragraph. */
export function privacyPolicyParagraphs(facts: PolicyFacts): string[] {
  const { company, email, days } = filled(facts);
  return [
    POLICY_TITLE,
    "Su questo sito è presente un assistente virtuale basato su intelligenza artificiale, fornito dal servizio Alpha Recall di ALPHA STUDIO S.R.L.S. (www.alpharecall.com). Di norma le risposte sono generate automaticamente; in alcuni casi un operatore di " + company + " può leggere la conversazione e intervenire.",
    "Dati trattati: i messaggi che scrivi nella chat e gli eventuali dati personali che decidi di inserirvi (ad esempio nome, email o telefono), un identificativo anonimo della conversazione e dati tecnici come indirizzo IP, browser e pagina di provenienza.",
    "Finalità e base giuridica: rispondere alle tue domande, fornirti le informazioni richieste e permetterci di seguire le conversazioni per migliorare l'assistenza, sulla base della tua richiesta e del nostro legittimo interesse a offrire un servizio di assistenza sul sito.",
    "Chi tratta i dati: " + company + " è titolare del trattamento. ALPHA STUDIO S.R.L.S. tratta i dati per nostro conto come responsabile del trattamento, su server situati nell'Unione Europea. Per generare le risposte i messaggi sono elaborati da fornitori di modelli di intelligenza artificiale, anche con sede negli Stati Uniti, tramite il servizio OpenRouter, con garanzie adeguate e senza che i dati siano conservati o usati per addestrare i loro modelli.",
    "Conservazione: le conversazioni sono conservate sui server per " + days + " e poi cancellate automaticamente.",
    "Memorizzazione sul dispositivo: per mostrarti la conversazione anche se cambi pagina o torni sul sito, l'assistente salva nella memoria locale del tuo browser (localStorage) una copia dei messaggi e un identificativo anonimo. Si tratta di uno strumento tecnico necessario al funzionamento della chat, che non richiede il tuo consenso e non è usato per pubblicità o profilazione. I dati vengono cancellati dopo " + days + ". Puoi eliminarli in qualsiasi momento ricominciando la conversazione dalla chat o cancellando i dati di navigazione del browser. Questo non elimina la conversazione conservata sui server, che viene cancellata automaticamente alla scadenza indicata: per chiederne la cancellazione anticipata puoi scrivere a " + email + ".",
    "Attenzione: le risposte sono generate automaticamente e potrebbero contenere errori. Ti invitiamo a non inserire nella chat dati sensibili, come informazioni sulla salute.",
    "I tuoi diritti: puoi chiedere l'accesso ai tuoi dati, la loro rettifica o cancellazione, la limitazione del trattamento e opporti al trattamento scrivendo a " + email + ". Hai inoltre diritto di proporre reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it).",
  ];
}

/** The whole section as plain text, paragraphs separated by a blank line (pastes as paragraphs). */
export function privacyPolicyText(facts: PolicyFacts): string {
  return privacyPolicyParagraphs(facts).join("\n\n");
}

/** The line for the customer's cookie policy. */
export function cookiePolicyLine(facts: PolicyFacts): string {
  const { days } = filled(facts);
  return "Assistente virtuale Alpha Recall – localStorage (copia della conversazione e identificativo anonimo) – strumento tecnico necessario – durata: " + days;
}

/**
 * What the plugin knows: the company name given at signup (ragione sociale), else the
 * business name of the business info, else the WordPress site title; the e-mail of the
 * business info.
 */
export function policyFactsFromSettings(
  settings: { business_profile?: Record<string, unknown>; tenant_settings?: Record<string, unknown> },
  days: number | null,
  config: { billingCompanyName?: string; siteName?: string } | null = null,
): PolicyFacts {
  const profile = settings.business_profile || {};
  const tenant = settings.tenant_settings || {};
  const company = [config?.billingCompanyName, profile.name, profile.business_name, config?.siteName]
    .map((value) => String(value ?? "").trim())
    .find(Boolean) || "";
  return { company, days, email: String(tenant.business_email ?? "").trim() };
}

/** navigator.clipboard where allowed (https, localhost), else the old selection copy. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the selection copy */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** A paragraph with its [placeholders] marked, so the parts to replace stand out. */
function Marked({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((part, i) => (/^\[[^\]]+\]$/.test(part) ? <mark key={i} className="ars-policy-gap">{part}</mark> : part))}
    </>
  );
}

function CopyButton({ text, label, doneLabel, id }: { text: string; label: string; doneLabel: string; id: string }) {
  const { t } = useApp();
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onCopy = async () => {
    if (await copyText(text)) {
      setDone(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(false), 2000);
    } else {
      toast.error(t("privacyPage.policyText.copyFailed"));
    }
  };
  return (
    <Button size="sm" variant="secondary" id={id} onClick={() => void onCopy()} aria-live="polite">
      {done ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {done ? doneLabel : label}
    </Button>
  );
}

/**
 * Impostazioni > Privacy: "Testo per la tua privacy policy", after the retention settings. The
 * group says what is left to fill in; each text is a row with its copy button, and is read only
 * when opened (owner: long text only on the item that is open).
 */
export function PrivacyPolicyTextGroup({ days }: { days: number | null }) {
  const { t, settings } = useApp();
  const [open, setOpen] = useState<"text" | "line" | null>(null);
  const config = (() => { try { return getConfig() || null; } catch { return null; } })();
  const facts = policyFactsFromSettings(settings as never, days, config);
  const paragraphs = privacyPolicyParagraphs(facts);
  const line = cookiePolicyLine(facts);
  const gaps = [...new Set(privacyPolicyText(facts).match(/\[[^\]]+\]/g) ?? [])];
  const toggle = (which: "text" | "line") => setOpen((current) => (current === which ? null : which));
  return (
    <Group
      label={t("privacyPage.policyText.group")}
      help={t("privacyPage.policyText.note")}
      state={gaps.length ? interpolate(t("privacyPage.policyText.stateGaps"), { gaps: gaps.join(", ") }) : t("privacyPage.policyText.stateReady")}
    >
        <Row label={<span id="ar-policy-text-label">{t("privacyPage.policyText.textLabel")}</span>}>
          <span className="ars-ctl">
            <Button size="sm" variant="ghost" aria-expanded={open === "text"} aria-controls="ar-policy-text" onClick={() => toggle("text")}>
              {open === "text" ? t("privacyPage.policyText.hide") : t("privacyPage.policyText.show")}
            </Button>
            <CopyButton
              id="ar-copy-policy-text"
              text={privacyPolicyText(facts)}
              label={t("privacyPage.policyText.copyText")}
              doneLabel={t("privacyPage.policyText.copied")}
            />
          </span>
        </Row>
        {open === "text" && (
          <div className="ars-policy">
            <div id="ar-policy-text" className="ars-policy-text" role="region" aria-labelledby="ar-policy-text-label" tabIndex={0} lang="it">
              <h3>{paragraphs[0]}</h3>
              {paragraphs.slice(1).map((p, i) => <p key={i}><Marked text={p} /></p>)}
            </div>
          </div>
        )}
        <Row label={<span id="ar-policy-cookie-label">{t("privacyPage.policyText.cookieLabel")}</span>}>
          <span className="ars-ctl">
            <Button size="sm" variant="ghost" aria-expanded={open === "line"} aria-controls="ar-policy-line" onClick={() => toggle("line")}>
              {open === "line" ? t("privacyPage.policyText.hide") : t("privacyPage.policyText.show")}
            </Button>
            <CopyButton
              id="ar-copy-cookie-line"
              text={line}
              label={t("privacyPage.policyText.copyLine")}
              doneLabel={t("privacyPage.policyText.copied")}
            />
          </span>
        </Row>
        {open === "line" && (
          <div className="ars-policy">
            <div id="ar-policy-line" className="ars-policy-text ars-policy-line" role="region" aria-labelledby="ar-policy-cookie-label" lang="it">
              <p><Marked text={line} /></p>
            </div>
          </div>
        )}
    </Group>
  );
}
