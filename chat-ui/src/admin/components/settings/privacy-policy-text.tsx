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
  company: "[NOME AZIENDA]",
  days: "[NUMERO]",
  email: "[EMAIL]",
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

/**
 * The owner's text of 2026-12-21 (kanban "Testo privacy da dare ai clienti (aggiornato)": the rating, the order and its
 * one-time code, the EU servers, "insieme ai dati collegati"; the owner picked keeping the spam check, the safety check
 * and the browser line below over the card's wording), built on the text of 2026-12-16, with the two facts the owner
 * asked to correct: the browser keeps a pointer to the conversation and an anonymous code, not a copy of the
 * messages (src/lib/storage-expiry.ts: the messages are read again from the server; also the name and consent
 * choices the visitor gives), and the safety check (Llama Guard on DeepInfra, a second guard as fallback) and the
 * site search (Nebius embeddings, each question raced on Prime Intellect: EMBEDDING_HEDGE_MS on prod) are named.
 * Each paragraph after the title opens with its bold lead-in (POLICY_LEADS).
 */
export const POLICY_LEADS = [
  "Quali dati trattiamo.",
  "Perché.",
  "Chi tratta i dati.",
  "Per quanto tempo.",
  "Memoria nel browser.",
  "Attenzione.",
  "I tuoi diritti.",
] as const;

/** A name that ends a sentence: "S.r.l." keeps its own dot. */
const sentenceEnd = (name: string) => (name.endsWith(".") ? name : name + ".");

/** The privacy-policy section: its title, then one string per paragraph. */
export function privacyPolicyParagraphs(facts: PolicyFacts): string[] {
  const { company, email, days } = filled(facts);
  return [
    POLICY_TITLE,
    "Sul nostro sito è presente un assistente virtuale basato su intelligenza artificiale, che risponde automaticamente alle domande dei visitatori. In alcuni casi un membro del nostro staff può intervenire nella conversazione.",
    "Quali dati trattiamo. I messaggi che scrivi in chat e i dati che scegli di inserire (ad esempio nome, email o telefono), l'eventuale voto sulla conversazione e dati tecnici come indirizzo IP, browser e pagina di provenienza. Se chiedi informazioni su un ordine, trattiamo anche i dati dell'ordine e l'email che usi per la verifica con un codice monouso. Se sul sito hai un carrello, con ogni messaggio leggiamo anche i prodotti che contiene, per poterti rispondere.",
    "Perché. Per rispondere alle tue domande e fornirti assistenza (base giuridica: esecuzione di misure precontrattuali o contrattuali richieste da te, art. 6.1.b GDPR, e nostro legittimo interesse a fornire assistenza, art. 6.1.f GDPR). I messaggi sono anche controllati automaticamente da un modello che gira sui server di Alpha Recall, per fermare lo spam: una conversazione ritenuta spam non riceve risposta dall'assistente ed è conservata come le altre. Per riconoscere lo stesso messaggio inviato a molti siti si confronta un'impronta cifrata del testo, mai il testo stesso (nostro legittimo interesse alla sicurezza del servizio, art. 6.1.f GDPR).",
    "Chi tratta i dati. Il titolare del trattamento è " + sentenceEnd(company) + " Il servizio di chat è fornito da ALPHA STUDIO S.R.L.S. (Alpha Recall), che agisce come nostro responsabile del trattamento e conserva le conversazioni su server nell'Unione Europea. Per generare le risposte, i messaggi vengono inviati a fornitori di modelli di intelligenza artificiale con sede negli Stati Uniti: Anthropic e, come riserva, OpenAI tramite OpenRouter. Il controllo di sicurezza dei messaggi è svolto da DeepInfra (Stati Uniti) e, come riserva, da altri fornitori, sempre tramite OpenRouter. Per trovare nel sito le informazioni utili alla risposta, le domande vengono elaborate anche da Nebius (Unione Europea) e da Prime Intellect (Stati Uniti, tramite OpenRouter). Questi fornitori non usano i messaggi per addestrare i propri modelli. I trasferimenti fuori dall'Unione Europea avvengono con le garanzie previste dal GDPR (clausole contrattuali tipo della Commissione europea).",
    "Per quanto tempo. Le conversazioni sono conservate per " + days + " e poi cancellate automaticamente, insieme ai dati collegati.",
    "Memoria nel browser. Per mantenere la conversazione se cambi pagina, la chat salva nel tuo browser un riferimento alla conversazione, un codice anonimo e, se li inserisci, il tuo nome e le tue scelte sul consenso. Puoi cancellarli in qualsiasi momento svuotando i dati del sito dal browser.",
    "Attenzione. Ti chiediamo di non inserire in chat dati sensibili, come informazioni sulla salute.",
    "I tuoi diritti. Puoi chiedere accesso, rettifica, cancellazione, limitazione e portabilità dei dati, e opporti al trattamento, scrivendo a " + email + ". Hai diritto di proporre reclamo al Garante per la protezione dei dati personali.",
  ];
}

/** A paragraph split into its bold lead-in (if any) and the rest. */
export function splitLead(paragraph: string): { lead: string; rest: string } {
  const lead = POLICY_LEADS.find((item) => paragraph.startsWith(item + " "));
  return lead ? { lead, rest: paragraph.slice(lead.length + 1) } : { lead: "", rest: paragraph };
}

/** The whole section as plain text, paragraphs separated by a blank line (pastes as paragraphs). */
export function privacyPolicyText(facts: PolicyFacts): string {
  return privacyPolicyParagraphs(facts).join("\n\n");
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The same section as HTML (title in bold, lead-ins in bold), so a paste into the block editor keeps the look. */
export function privacyPolicyHtml(facts: PolicyFacts): string {
  const [title, ...rest] = privacyPolicyParagraphs(facts);
  const body = rest.map((p) => {
    const { lead, rest: text } = splitLead(p);
    return "<p>" + (lead ? "<strong>" + escapeHtml(lead) + "</strong> " : "") + escapeHtml(text) + "</p>";
  });
  return ["<p><strong>" + escapeHtml(title) + "</strong></p>", ...body].join("\n");
}

/** The line for the customer's cookie policy. */
export function cookiePolicyLine(facts: PolicyFacts): string {
  const { days } = filled(facts);
  return "Assistente virtuale Alpha Recall – localStorage (riferimento alla conversazione, codice anonimo, nome e scelte sul consenso se inseriti) – strumento tecnico necessario – durata: " + days;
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
  const company = [config?.billingCompanyName, profile.name, config?.siteName]
    .map((value) => String(value ?? "").trim())
    .find(Boolean) || "";
  return { company, days, email: String(tenant.business_email ?? "").trim() };
}

/** navigator.clipboard where allowed (https, localhost), else the old selection copy. */
export async function copyText(text: string, html?: string): Promise<boolean> {
  try {
    // With the HTML beside the text, a paste into the block editor keeps the bold lead-ins.
    if (html && navigator.clipboard?.write && typeof ClipboardItem !== "undefined" && window.isSecureContext) {
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      })]);
      return true;
    }
  } catch {
    /* fall through to the plain text copy */
  }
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

/**
 * A copy button as wide as its widest label among `sizeAs` (every label the copy buttons of a group can show):
 * "Copia testo" and "Copia riga" are the same width, so the "Leggi" beside each lines up.
 */
function CopyButton({ text, html, label, doneLabel, id, sizeAs = [] }: { text: string; html?: string; label: string; doneLabel: string; id: string; sizeAs?: string[] }) {
  const { t } = useApp();
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onCopy = async () => {
    if (await copyText(text, html)) {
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
      <span className="ars-copy-label">
        <span>{done ? doneLabel : label}</span>
        {[label, doneLabel, ...sizeAs].map((size, i) => <span key={i} className="ars-copy-ghost" aria-hidden="true">{size}</span>)}
      </span>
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
  const copyLabels = [t("privacyPage.policyText.copyText"), t("privacyPage.policyText.copyLine")];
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
              html={privacyPolicyHtml(facts)}
              label={t("privacyPage.policyText.copyText")}
              doneLabel={t("privacyPage.policyText.copied")}
              sizeAs={copyLabels}
            />
          </span>
        </Row>
        {open === "text" && (
          <div className="ars-policy">
            <div id="ar-policy-text" className="ars-policy-text" role="region" aria-labelledby="ar-policy-text-label" tabIndex={0} lang="it">
              <h3>{paragraphs[0]}</h3>
              {paragraphs.slice(1).map((p, i) => {
                const { lead, rest } = splitLead(p);
                return <p key={i}>{lead && <><strong>{lead}</strong>{" "}</>}<Marked text={rest} /></p>;
              })}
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
              sizeAs={copyLabels}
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
