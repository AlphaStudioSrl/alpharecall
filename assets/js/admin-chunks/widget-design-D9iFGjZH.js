import{s as e}from"./bundle-mjs-B6G7IO4A.js";import{i as t}from"./react-CgoaXVwa.js";var n=e(t(),1),r=2e3,i=.8;function a(e,t=r){return e>=Math.ceil(t*i)}function o(e,t,n,i,a=r){let o=Math.max(0,Math.min(i,e.length)-Math.min(n,e.length));return e.length-o+t.length>a}function s(e){return Array.from(e).length}function c(e,t){let n=Array.from(e);if(n.length<=t)return e;let r=n.slice(0,t-1).join(``),i=r.search(/\s\S*$/);return`${(i>t*.6?r.slice(0,i):r).trimEnd()}…`}function l(e,t,n){return typeof e==`string`?e.replace(`{name}`,t).replace(/\s+/g,` `).trim():t?n.welcomeIntro.replace(`{name}`,t):n.greeting}var u=`Come possiamo aiutarti?`,d=/^(?:ciao|salve|buongiorno|benvenut[oaie]|hello|hi|welcome)\s*[!,.]\s*/i;function f(e,t,n){let r=l(e.welcomeIntro,t,n)||void 0,i=e.welcomeMessage||void 0,a=e.widgetTitle||n.welcomeHelp,o=a!==n.welcomeHelp&&a!==u;if(!e.welcomeGenerated||!i||o)return{intro:r,title:a,subtitle:i};let s=r?i.replace(d,``):i;return{intro:r,subtitle:s?s.charAt(0).toUpperCase()+s.slice(1):i}}function p(e,t=r){let[i,s]=(0,n.useState)(!1),c=e.length>=t;return(0,n.useEffect)(()=>{c||s(!1)},[c]),{max:t,count:e.length,showCount:a(e.length,t),cut:i&&c,onPaste(e){let n=e.currentTarget,r=e.clipboardData?.getData(`text`)??``;r&&o(n.value,r,n.selectionStart??n.value.length,n.selectionEnd??n.value.length,t)&&s(!0)}}}var m={stepOf:(e,t)=>`Passo ${e} di ${t}`,step:e=>`Passo ${e}`,back:`Indietro`,done:`Fatto`,chooseOption:`Scegli un'opzione`,subtotal:`Subtotale`,discount:`Sconto`,shipping:`Spedizione`,free:`Gratis`,tax:`IVA`,total:`Totale`,orderSummary:`Riepilogo ordine`,orderSummaryError:`Non riusciamo a mostrare il riepilogo dell'ordine.`,noItems:`Niente da mostrare`,scrollLeft:`Scorri a sinistra`,scrollRight:`Scorri a destra`,viewItem:e=>`Apri ${e}`,map:`Mappa`,mapLoading:`Carico la mappa...`,mapUnavailable:`Mappa non disponibile`,marker:(e,t)=>`Punto in ${e}, ${t}`,cluster:e=>`${e} luoghi in quest'area`,sortedBy:(e,t)=>`Ordinato per ${e}, ${t?`crescente`:`decrescente`}`,ascending:`crescente`,descending:`decrescente`,tableCards:`Tabella dati`,summaryInfo:`Riepilogo`,additionalData:`Altri dettagli`,row:(e,t)=>`Riga ${e}: ${t}`,expandDetails:`Tocca per i dettagli`,opensNewTab:`si apre in una nuova scheda`,percent:e=>`${e} per cento`,messageSent:`Messaggio inviato`,sentAt:e=>`Inviato alle ${e}`,sendingIn:e=>`Invio tra ${e}s`,showLess:`Mostra meno`,readAll:`Leggi tutto`,cancel:`Annulla`,send:`Invia`,confirm:`Conferma`,register:`Iscriviti`,registerFor:e=>`Vorrei iscrivermi a ${e}`,searchFor:e=>`Cerco ${e}`,checkoutWith:e=>`Procedi con il checkout rapido con questi dati:\n- ${e}`,products:`Prodotti`,product:`Prodotto`,productResults:`Prodotti trovati`,productResultsHint:`Dai un'occhiata ai risultati o cerca qualcos'altro.`,refineSearch:`Cerca qualcos'altro`,searchAnother:`Cerca un altro prodotto`,search:`Cerca`,quickCheckout:`Checkout rapido`,quickCheckoutHint:`Mancano solo i dati del tuo ordine.`,formField:e=>`Campo ${e}`,continue:`Continua`,buy:`Acquista`,view:`Vedi`,addToCart:`Aggiungi al carrello`,addItemToCart:e=>`Aggiungi ${e} al carrello`,addedToCart:`Aggiunto al carrello!`,decreaseQty:`Diminuisci quantità`,increaseQty:`Aumenta quantità`,requestFrom:(e,t)=>`Richiesta da ${e} (${t}).`,visitor:`un visitatore`,subjectFrom:(e,t)=>`${e} da ${t}`,foundProducts:`Ecco cosa ho trovato.`,savedContact:`Fatto, ho salvato i tuoi contatti.`,updatedAppointment:`Fatto, ho aggiornato il tuo appuntamento.`,escalated:`Ho passato la tua richiesta al team.`,copyCode:`Copia codice`,copyFailed:`Copia non riuscita`,emptyMessage:`Messaggio vuoto`,emptyResponse:`Nessuna risposta`,image:e=>`Immagine ${e}`,cancelled:`Interrotta`,sourcesCount:e=>e===1?`1 fonte`:`${e} fonti`,sourcesTitle:`Da dove viene la risposta`,documentSource:`Documento caricato`,suggestions:`Domande suggerite`,messageTruncated:e=>`Il testo è stato accorciato a ${e} caratteri.`,cardUnavailable:`Questo contenuto non si può mostrare. Chiedimelo di nuovo in chat.`,directions:`Indicazioni`,call:`Chiama`,openNow:`Aperto ora`,closedNow:`Chiuso ora`,closesAt:e=>`chiude alle ${e}`,opensAt:e=>`apre alle ${e}`,opensDayAt:(e,t)=>`apre ${e} alle ${t}`,closed:`Chiuso`,tomorrow:`domani`,today:`Oggi`,hours:`Orari`,days:[`Lun`,`Mar`,`Mer`,`Gio`,`Ven`,`Sab`,`Dom`],daysLong:[`lunedì`,`martedì`,`mercoledì`,`giovedì`,`venerdì`,`sabato`,`domenica`],weekHours:`Orari della settimana`,caseLink:{invalid:`Questo link non è valido. Puoi scriverci qui: ti rispondiamo in chat.`,expired:`Questo link è scaduto. Puoi scriverci qui: ti rispondiamo in chat.`,used:`Questo link è già stato usato. Puoi scriverci qui: ti rispondiamo in chat.`,failed:`Non riusciamo ad aprire la conversazione. Riprova tra poco dal link nell'e-mail.`}},h={stepOf:(e,t)=>`Step ${e} of ${t}`,step:e=>`Step ${e}`,back:`Back`,done:`Done`,chooseOption:`Pick an option`,subtotal:`Subtotal`,discount:`Discount`,shipping:`Shipping`,free:`Free`,tax:`Tax`,total:`Total`,orderSummary:`Order summary`,orderSummaryError:`We couldn't show this order summary.`,noItems:`Nothing to show yet`,scrollLeft:`Scroll left`,scrollRight:`Scroll right`,viewItem:e=>`Open ${e}`,map:`Map`,mapLoading:`Loading the map...`,mapUnavailable:`Map unavailable`,marker:(e,t)=>`Pin at ${e}, ${t}`,cluster:e=>`${e} places in this area`,sortedBy:(e,t)=>`Sorted by ${e}, ${t?`ascending`:`descending`}`,ascending:`ascending`,descending:`descending`,tableCards:`Data table`,summaryInfo:`Summary`,additionalData:`More details`,row:(e,t)=>`Row ${e}: ${t}`,expandDetails:`Tap for details`,opensNewTab:`opens in a new tab`,percent:e=>`${e} percent`,messageSent:`Message sent`,sentAt:e=>`Sent at ${e}`,sendingIn:e=>`Sending in ${e}s`,showLess:`Show less`,readAll:`Read more`,cancel:`Cancel`,send:`Send`,confirm:`Confirm`,register:`Sign up`,registerFor:e=>`I'd like to sign up for ${e}`,searchFor:e=>`I'm looking for ${e}`,checkoutWith:e=>`Let's do a quick checkout with these details:\n- ${e}`,products:`Products`,product:`Product`,productResults:`Products found`,productResultsHint:`Have a look, or search for something else.`,refineSearch:`Search for something else`,searchAnother:`Search for another product`,search:`Search`,quickCheckout:`Quick checkout`,quickCheckoutHint:`Just add your order details.`,formField:e=>`Field ${e}`,continue:`Continue`,buy:`Buy`,view:`View`,addToCart:`Add to cart`,addItemToCart:e=>`Add ${e} to cart`,addedToCart:`Added to cart!`,decreaseQty:`Decrease quantity`,increaseQty:`Increase quantity`,requestFrom:(e,t)=>`Request from ${e} (${t}).`,visitor:`a visitor`,subjectFrom:(e,t)=>`${e} from ${t}`,foundProducts:`Here's what I found.`,savedContact:`Done, I've saved your contact details.`,updatedAppointment:`Done, I've updated your appointment.`,escalated:`I've passed your request on to the team.`,copyCode:`Copy code`,copyFailed:`Couldn't copy`,emptyMessage:`Empty message`,emptyResponse:`No response`,image:e=>`Image ${e}`,cancelled:`Stopped`,sourcesCount:e=>e===1?`1 source`:`${e} sources`,sourcesTitle:`Where this answer comes from`,documentSource:`Uploaded document`,suggestions:`Suggested questions`,messageTruncated:e=>`The text was shortened to ${e} characters.`,cardUnavailable:`This content cannot be shown. Ask me again in the chat.`,directions:`Directions`,call:`Call`,openNow:`Open now`,closedNow:`Closed now`,closesAt:e=>`closes at ${e}`,opensAt:e=>`opens at ${e}`,opensDayAt:(e,t)=>`opens ${e} at ${t}`,closed:`Closed`,tomorrow:`tomorrow`,today:`Today`,hours:`Opening hours`,days:[`Mon`,`Tue`,`Wed`,`Thu`,`Fri`,`Sat`,`Sun`],daysLong:[`Monday`,`Tuesday`,`Wednesday`,`Thursday`,`Friday`,`Saturday`,`Sunday`],weekHours:`Opening hours this week`,caseLink:{invalid:`This link is not valid. You can write to us here: we reply in the chat.`,expired:`This link has expired. You can write to us here: we reply in the chat.`,used:`This link has already been used. You can write to us here: we reply in the chat.`,failed:`We cannot open the conversation. Try the link in the e-mail again in a moment.`}};function g(e){let t=typeof window<`u`?window.AlphaRecallChat?.language:null;return String(e||t||(typeof document<`u`?document.documentElement.lang:`it`)||`it`).startsWith(`it`)?m:h}var _=`/* Concierge widget design. Shared by the public widget (.ar-chat-shell) and the
   dashboard preview (.lp-root, which prefixes these rules with the admin root).

   Borderless: surfaces separate by soft fills (panel, fill, fill-2), never by
   strokes. Icons sit bare on their surface; only initials/photo avatars and
   real buttons carry a fill. One tenant color (--ar-brand) for user bubbles,
   primary buttons and the assistant's initial. */

/* ── Tokens ─────────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) {
  --ar-panel: #ffffff;
  --ar-canvas: #eeeeeb;
  --ar-fill: #f4f4f2;
  --ar-fill-2: #eaeae7;
  --ar-ink: #111312;
  --ar-ink-2: #5b605d;
  /* Tertiary text: darker than the mockup so 12px lines keep 4.5:1, even
     on fill-2 (the focused composer). */
  --ar-ink-3: #656a67;
  --ar-live: #2fa36b;
  --ar-ok: #2f6b55;
  --ar-red: #a3322b;
  --ar-red-soft: #fbeae8;
  --ar-sh-float: 0 12px 32px -10px rgb(17 19 18 / 22%), 0 2px 6px rgb(17 19 18 / 5%);
  --ar-scrim: rgb(17 19 18 / 28%);
  --ar-brand: var(--ar-tenant, hsl(var(--primary)));
  --ar-brand-ink: var(--ar-on-tenant, hsl(var(--primary-foreground)));
  --ar-brand-soft: color-mix(in srgb, var(--ar-brand) 11%, var(--ar-panel));
  /* Solid tenant fills (user bubble, send, primary buttons): a shade that carries
     white text when the brand allows it (widget-root-theme.ts, solidColors). */
  --ar-me: var(--ar-solid, var(--ar-brand));
  --ar-me-ink: var(--ar-on-solid, var(--ar-brand-ink));
  --ar-send: var(--ar-send-solid, var(--accent-color, var(--ar-brand)));
  --ar-send-ink: var(--ar-on-send-solid, var(--ar-on-accent, var(--ar-brand-ink)));
  /* Messenger surfaces: the assistant's bubble and the suggested replies. */
  --ar-them: #f0f0ee;
  /* Suggested replies: a neutral fill from the ink, never the brand, never a stroke
     (owner, 2026-12-09). */
  --ar-reply: color-mix(in srgb, var(--ar-ink) 6%, transparent);
  --ar-reply-hover: color-mix(in srgb, var(--ar-ink) 10%, transparent);

  /* shadcn/tool-ui compatibility: the same palette in HSL channels. */
  --background: 0 0% 100%;
  --foreground: 150 6% 7%;
  --card: 0 0% 100%;
  --card-foreground: 150 6% 7%;
  --popover: 0 0% 100%;
  --popover-foreground: 150 6% 7%;
  --muted: 60 8% 95%;
  --secondary: 60 8% 95%;
  --secondary-foreground: 150 6% 7%;
  --border: 60 7% 91%;
  --input: 60 7% 91%;
  --destructive: 4 58% 40%;
  --ar-control: 60 8% 95%;
  --ar-control-hover: 60 7% 91%;
  --ar-selected: 0 0% 100%;
  --ar-control-text: 150 6% 7%;
  --ar-placeholder: 140 3% 40%; /* 4.5:1 on the focused field fill */
  --ar-focus: 0 0% 37%;
  --ar-check: 140 3% 43%;
  --color-background: var(--ar-panel);
  --color-muted-foreground: var(--ar-ink-3);
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] {
  --ar-panel: #151716;
  --ar-canvas: #0b0c0c;
  --ar-fill: #1c1f1e;
  --ar-fill-2: #262a29;
  --ar-ink: #edeeec;
  --ar-ink-2: #a2a7a4;
  --ar-ink-3: #939895;
  --ar-ok: #6cc2a0;
  --ar-red: #f0a29c;
  --ar-red-soft: #2c1917;
  --ar-sh-float: 0 16px 40px -12px rgb(0 0 0 / 70%), 0 2px 6px rgb(0 0 0 / 40%);
  --ar-scrim: rgb(0 0 0 / 55%);
  --ar-them: #232726;
  --background: 150 5% 9%;
  --foreground: 90 6% 93%;
  --card: 150 5% 9%;
  --card-foreground: 90 6% 93%;
  --popover: 150 5% 9%;
  --popover-foreground: 90 6% 93%;
  --muted: 160 5% 12%;
  --secondary: 160 5% 12%;
  --secondary-foreground: 90 6% 93%;
  --border: 165 5% 16%;
  --input: 165 5% 16%;
  --destructive: 4 75% 78%;
  --ar-control: 160 5% 12%;
  --ar-control-hover: 165 5% 16%;
  --ar-selected: 165 5% 20%;
  --ar-control-text: 90 6% 93%;
  --ar-placeholder: 144 3% 62%;
  --ar-focus: 0 0% 75%;
  --ar-check: 144 2% 55%;
}
:is(.ar-chat-shell, .lp-root)[data-theme] {
  --ring: var(--ar-focus);
  --muted-foreground: 144 3% 37%;
  --ar-font-head: "Lexend Variable", "Lexend", "Manrope Variable", ui-sans-serif, system-ui, sans-serif;
  font-family: "Manrope Variable", "Manrope", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: calc(16px * var(--ar-font-scale, 1));
  color: var(--ar-ink);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

:is(.ar-chat-shell, .lp-root) :is(h1, h2, h3, h4) {
  font-family: var(--ar-font-head);
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] { --muted-foreground: 144 3% 65%; }

/* ── Panel ──────────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel {
  background: var(--ar-panel);
  color: var(--ar-ink);
  line-height: 1.5;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style] {
  border: 0;
  box-shadow: var(--ar-sh-float);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] {
  box-shadow: 0 0 48px -12px rgb(17 19 18 / 22%);
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-chat-panel[data-widget-style="sidepanel"] {
  box-shadow: 0 0 48px -8px rgb(0 0 0 / 70%);
}
/* The docked panel is a desktop messenger: the conversation lies on a soft
   canvas between a white title bar and a white composer, and the assistant's
   bubbles and cards turn white on it. The surfaces swap inside the thread, so
   every card keeps its own contrast without a rule of its own. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] { background: #f3f3f0; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-chat-panel[data-widget-style="sidepanel"] { background: #0f1110; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-chat-body {
  --ar-panel: #f3f3f0;
  --ar-fill: #ffffff;
  --ar-fill-2: #e9e9e5;
  --ar-them: #ffffff;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-chat-panel[data-widget-style="sidepanel"] .ar-chat-body {
  --ar-panel: #0f1110;
  --ar-fill: #1d201f;
  --ar-fill-2: #282c2b;
  --ar-them: #1f2322;
}
/* Sheets keep the panel's own surfaces: they rise above the canvas. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-sheet-layer { --ar-panel: #ffffff; --ar-fill: #f4f4f2; --ar-fill-2: #eaeae7; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-chat-panel[data-widget-style="sidepanel"] .ar-sheet-layer { --ar-panel: #151716; --ar-fill: #1c1f1e; --ar-fill-2: #262a29; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-composer-field:has(textarea:focus) { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-thread { background: transparent; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-composer-area { max-width: none; padding: 10px 20px 16px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-chat-header { padding: calc(16px + env(safe-area-inset-top)) 14px 16px 22px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="sidepanel"] .ar-thread-viewport { padding: 8px 24px 20px; }
/* Not positioned: sheets (consent, W2's booking/flow) resolve against the
   panel, so their scrim covers the header and footer too. */
:is(.ar-chat-shell, .lp-root) .ar-chat-body {
  position: static;
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-views { display: flex; flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden; }
:is(.ar-chat-shell, .lp-root) .ar-view { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden; }
:is(.ar-chat-shell, .lp-root) .ar-view[hidden] { display: none !important; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-host { position: absolute; inset: 0; pointer-events: none; z-index: 30; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-host > * { pointer-events: auto; }

/* ── Avatars (initials or photo keep their fill; icons never get one) ──── */
:is(.ar-chat-shell, .lp-root) .ar-avatar {
  display: grid;
  place-items: center;
  flex: none;
  border-radius: 50%;
  font-weight: 600;
  line-height: 1;
  object-fit: cover;
  overflow: hidden;
}
:is(.ar-chat-shell, .lp-root) .ar-avatar--initial { background: var(--ar-brand); color: var(--ar-brand-ink); }
:is(.ar-chat-shell, .lp-root) .ar-avatar--image { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-avatar--sm { width: 26px; height: 26px; font-size: 10.5px; }
:is(.ar-chat-shell, .lp-root) .ar-avatar--md { width: 36px; height: 36px; font-size: 13px; }
:is(.ar-chat-shell, .lp-root) .ar-avatar--lg { width: 52px; height: 52px; font-size: 18px; }

/* ── Header ─────────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-chat-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-height: 0;
  padding: calc(14px + env(safe-area-inset-top)) 12px 14px 18px;
  background: var(--ar-panel);
  color: var(--ar-ink);
  border: 0;
  flex-shrink: 0;
  backdrop-filter: none;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-identity { position: relative; display: flex; align-items: center; gap: 10px; flex: 1 1 0; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-chat-avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: 0;
  flex: none;
  object-fit: cover;
}
:is(.ar-chat-shell, .lp-root) img.ar-chat-avatar { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-chat-avatar--initial {
  display: grid;
  place-items: center;
  background: var(--ar-brand);
  color: var(--ar-brand-ink);
  font-size: 13px;
  font-weight: 600;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header-name {
  font-size: calc(15.5px * var(--ar-font-scale, 1));
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ar-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 1px;
  min-width: 0;
  font-size: calc(12.5px * var(--ar-font-scale, 1));
  line-height: 1.35;
  color: var(--ar-ink-3);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header-status-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Opening hours (the header has its note then) and "the team is replying": on a narrow panel they take a
   second line, never an ellipsis over what they are there to say. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-human] .ar-chat-header-status-text,
:is(.ar-chat-shell, .lp-root) .ar-chat-header:has(> .ar-header-note) .ar-chat-header-status-text { overflow: visible; white-space: normal; text-wrap: balance; }
:is(.ar-chat-shell, .lp-root) .ar-status-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ar-live);
  box-shadow: none;
  animation: none;
}
/* In the header the online dot sits on the avatar's corner, as in a messenger,
   so the status line is only words. The cut-out is the header's own color. */
:is(.ar-chat-shell, .lp-root) .ar-chat-identity .ar-status-dot {
  position: absolute;
  left: 27px;
  top: 50%;
  width: 12px;
  height: 12px;
  margin-top: 6px;
  border: 2px solid var(--ar-panel);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header-actions { display: flex; align-items: center; gap: 2px; margin-left: auto; flex-shrink: 0; }
/* Bare icons, as in a messenger's title bar: a fill shows only under the pointer. */
:is(.ar-chat-shell, .lp-root) .ar-chat-header-btn {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ar-ink-2);
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header-btn:hover { background: var(--ar-fill-2); color: var(--ar-ink); transform: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header-btn svg { width: 20px; height: 20px; stroke-width: 1.8; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header-btn[disabled] { opacity: 0.5; cursor: not-allowed; }

/* "brand" header style: the header carries the tenant color. */
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-header {
  background: linear-gradient(135deg, var(--ar-grad-start, var(--ar-brand)) 0%, var(--ar-grad-end, var(--ar-brand)) 100%);
  color: var(--ar-on-brand, var(--ar-brand-ink));
  padding-bottom: 14px;
}
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] :is(.ar-chat-header-name, .ar-chat-header-status) { color: var(--ar-on-brand, var(--ar-brand-ink)); }
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-identity .ar-status-dot { border-color: var(--ar-grad-start, var(--ar-brand)); }
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-header-btn {
  background: transparent;
  color: var(--ar-on-brand, #fff);
}
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-header-btn:hover { background: color-mix(in srgb, var(--ar-on-brand, #fff) 16%, transparent); }
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-avatar--initial {
  background: color-mix(in srgb, var(--ar-on-brand, #fff) 18%, transparent);
  color: var(--ar-on-brand, #fff);
}

/* What the header adds (config.headerInfo, components/chat/header-info.tsx). */
:is(.ar-chat-shell, .lp-root) .ar-header-note {
  display: none;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  padding-left: 4px;
  color: var(--ar-ink-2);
  font-size: calc(13px * var(--ar-font-scale, 1));
  font-weight: 500;
}
:is(.ar-chat-shell, .lp-root) .ar-header-note > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:is(.ar-chat-shell, .lp-root) .ar-header-note .ar-status-dot { width: 8px; height: 8px; }
:is(.ar-chat-shell, .lp-root) .ar-status-dot[data-closed] { background: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root)[data-header-style="brand"] .ar-chat-identity .ar-status-dot[data-closed] { background: color-mix(in srgb, var(--ar-on-brand, #fff) 55%, transparent); }
:is(.ar-chat-shell, .lp-root) a.ar-chat-header-btn { text-decoration: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header-btn--contact svg { width: 18px; height: 18px; }
/* "faq": the Chat | Domande switch stays in the chat view too. */
.ar-chat-shell .ar-chat-header[data-info="faq"][data-view="chat"] .ar-chat-tabs { display: inline-flex; }

/* Header menu */
:is(.ar-chat-shell, .lp-root) .ar-header-menu { position: relative; }
:is(.ar-chat-shell, .lp-root) .ar-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 40;
  min-width: 220px;
  padding: 6px;
  border-radius: 16px;
  background: var(--ar-panel);
  box-shadow: var(--ar-sh-float);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-menu { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(14px * var(--ar-font-scale, 1));
  text-align: left;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-menu-item svg { width: 16px; height: 16px; color: var(--ar-ink-3); flex: none; }
:is(.ar-chat-shell, .lp-root) .ar-menu-item span { flex: 1 1 auto; }
:is(.ar-chat-shell, .lp-root) .ar-menu-item svg.ar-menu-check { color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-menu-item:hover:not(:disabled),
:is(.ar-chat-shell, .lp-root) .ar-menu-item:focus-visible { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-menu-item:hover:not(:disabled) { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-menu-title { margin: 0; padding: 8px 10px 6px; color: var(--ar-ink-2); font-size: calc(13px * var(--ar-font-scale, 1)); line-height: 1.35; }
:is(#alpharecall-chat-root, .lp-root) button.ar-menu-item:disabled { background: transparent; color: var(--ar-ink-3); opacity: 0.6; }

/* Chat | Domande: a quiet segmented control */
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: 0;
  border-radius: 12px;
  background: var(--ar-fill);
  --ar-selected: 0 0% 100%;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-chat-tabs { --ar-selected: 165 5% 20%; }
/* The chat view shows who answers; the FAQ sits in the menu. The FAQ view
   swaps the identity for the centered Chat | Domande switch. */
.ar-chat-shell .ar-chat-header[data-view="chat"] .ar-chat-tabs { display: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header[data-view="faq"] { flex-wrap: nowrap; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header[data-view="faq"]::before { content: ""; flex: 1 1 0; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header[data-view="faq"] .ar-chat-tabs { flex: none; margin: 0; }
:is(.ar-chat-shell, .lp-root) .ar-chat-header[data-view="faq"] .ar-chat-header-actions { flex: 1 1 0; justify-content: flex-end; }
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 5px 14px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ar-ink-2);
  font: inherit;
  font-size: calc(13.5px * var(--ar-font-scale, 1));
  font-weight: 450;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs button:hover:not([aria-pressed="true"]) { color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs button[aria-pressed="true"] {
  font-weight: 500;
  box-shadow: 0 1px 2px rgb(0 0 0 / 8%) !important;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-tab-icon,
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs button svg { width: 14px; height: 14px; flex: none; opacity: 0.8; }
/* Selection also sets the weight (450 to 500). The label keeps a hidden copy at
   the selected weight, so each tab is always as wide as when it is selected and
   the centred switch never resizes or shifts on a tap. */
:is(.ar-chat-shell, .lp-root) .ar-chat-tab-label { display: inline-flex; flex-direction: column; align-items: center; }
:is(.ar-chat-shell, .lp-root) .ar-chat-tab-label[data-label]::after {
  content: attr(data-label);
  height: 0;
  overflow: hidden;
  visibility: hidden;
  font-weight: 500;
  user-select: none;
  pointer-events: none;
}

/* ── Thread ─────────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-thread { background: var(--ar-panel); }
/* Messenger layout: both sides speak in bubbles. Messages from one sender form
   a group (4px apart, the avatar only where the group starts); groups sit 16px
   apart. The first bubble of a group has its small corner toward the sender,
   the way a phone messenger draws its tail. */
:is(.ar-chat-shell, .lp-root) .ar-thread-viewport {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 8px 18px 18px;
  gap: 18px;
}
:is(.ar-chat-shell, .lp-root) .ar-thread-stack {
  display: flex;
  flex-direction: column;
  gap: 24px;
  width: 100%;
  max-width: 44rem;
  margin: auto auto 0;
  padding-top: 12px;
}
:is(.ar-chat-shell, .lp-root) .ar-thread-viewport[data-empty] .ar-thread-stack { gap: 22px; }
:is(.ar-chat-shell, .lp-root) .ar-turn { display: flex; flex-direction: column; gap: 6px; width: 100%; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-turn[data-group="next"] { margin-top: -18px; }
:is(.ar-chat-shell, .lp-root) .ar-turn--user { align-items: flex-end; }
:is(.ar-chat-shell, .lp-root) .ar-turn-user-body { display: flex; flex-direction: column; align-items: flex-end; max-width: 80%; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-bubble-user {
  display: block;
  max-width: 100%;
  padding: 11px 16px;
  border-radius: 22px;
  background: var(--ar-me);
  color: var(--ar-me-ink);
  font-size: calc(15px * var(--ar-font-scale, 1));
  font-weight: 400;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
:is(.ar-chat-shell, .lp-root) .ar-turn--user:not([data-group="next"]) .ar-bubble-user { border-top-right-radius: 6px; }
:is(.ar-chat-shell, .lp-root) .ar-bubble-user :is(p, a) { color: inherit; margin: 0; padding: 0; }

/* The assistant: a 28px avatar column, then its bubbles, cards and the quiet
   action row, all on one left edge. */
:is(.ar-chat-shell, .lp-root) .ar-turn--ai {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  column-gap: 10px;
  align-items: start;
}
:is(.ar-chat-shell, .lp-root) .ar-turn-avatar { display: block; width: 28px; height: 28px; }
:is(.ar-chat-shell, .lp-root) .ar-turn-avatar .ar-avatar { width: 28px; height: 28px; font-size: 11px; }
:is(.ar-chat-shell, .lp-root) .ar-answer { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; max-width: 100%; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text {
  display: block;
  max-width: min(100%, 34rem);
  padding: 12px 16px;
  border-radius: 22px;
  background: var(--ar-them);
  color: var(--ar-ink);
  font-size: calc(15px * var(--ar-font-scale, 1));
  font-weight: 400;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
:is(.ar-chat-shell, .lp-root) .ar-turn--ai:not([data-group="next"]) .ar-answer > .ar-answer-text:first-of-type { border-top-left-radius: 6px; }
/* Cards are bubbles of the same group: full width of the column, same corner language. */
:is(.ar-chat-shell, .lp-root) .ar-answer > :is(.ar-tool-slot, .ar-msg-actions, .ar-message-attachments) { align-self: stretch; }
:is(.ar-chat-shell, .lp-root) .ar-answer > .ar-tool-slot:not(:empty) { margin-top: 2px; }
:is(.ar-chat-shell, .lp-root) .ar-answer-narrative { white-space: pre-wrap; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text :is(p, li) { margin: 0; padding: 0; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text [data-slot="message-content-text"] > * > * + *,
:is(.ar-chat-shell, .lp-root) .ar-answer-text [data-slot="message-content-text"] > * + * { margin-top: 12px; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text :is(strong, b) { font-weight: 600; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text :is(ul, ol) { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
:is(.ar-chat-shell, .lp-root) .ar-answer-text a { color: var(--ar-ink); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in srgb, var(--ar-ink) 35%, transparent); }
:is(.ar-chat-shell, .lp-root) .ar-cancelled { display: block; margin-top: 4px; font-size: 12px; color: var(--ar-ink-3); }

/* A person from the team: their name, then a bubble like the assistant's. */
:is(.ar-chat-shell, .lp-root) .ar-turn--human { align-items: flex-start; gap: 4px; }
:is(.ar-chat-shell, .lp-root) .ar-turn--human .ar-message-identity { padding-left: 4px; }
:is(.ar-chat-shell, .lp-root) .ar-bubble-human {
  max-width: 85%;
  padding: 12px 16px;
  border-radius: 6px 22px 22px 22px;
  background: var(--ar-them);
}
:is(.ar-chat-shell, .lp-root) .ar-bubble-human .ar-answer-text { padding: 0; border-radius: 0; background: transparent; }
/* The one time mark: centred above the first message, like a messenger's day line. */
:is(.ar-chat-shell, .lp-root) .ar-thread-day {
  align-self: center;
  margin: 0;
  color: var(--ar-ink-3);
  font-size: calc(11.5px * var(--ar-font-scale, 1));
  font-weight: 500;
  letter-spacing: 0.01em;
  line-height: 1.4;
}
:is(.ar-chat-shell, .lp-root) .ar-message-identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--ar-ink-3);
  font-size: calc(12px * var(--ar-font-scale, 1));
  font-weight: 500;
}
:is(.ar-chat-shell, .lp-root) .ar-message-identity > span:last-child { min-width: 0; overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-message-avatar {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  width: auto;
  min-width: 16px;
  height: 16px;
  border: 0;
  border-radius: 0;
  background: none;
  color: var(--ar-ink-3);
}
:is(.ar-chat-shell, .lp-root) .ar-message-avatar svg { width: 15px; height: 15px; }
:is(.ar-chat-shell, .lp-root) .ar-msg-group { display: block; }

/* While the turn runs: one light line, no bubble ("Riga viva", owner pick 2026-12-11). The action's icon
   nods, the text shimmers; the line goes when the answer arrives. */
:is(.ar-chat-shell, .lp-root) .ar-working { display: flex; align-items: center; gap: 8px; min-height: 26px; padding: 2px 4px; color: var(--ar-ink-2); font-size: calc(14px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-working-icon { width: 16px; height: 16px; flex: none; color: var(--ar-brand); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-working-icon { color: color-mix(in srgb, var(--ar-brand) 55%, #fff); }
@media (prefers-reduced-motion: no-preference) {
  :is(.ar-chat-shell, .lp-root) .ar-working { animation: ar-working-in 0.28s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
  :is(.ar-chat-shell, .lp-root) .ar-working-icon { animation: ar-working-nod 1.2s ease-in-out infinite; }
}
@keyframes ar-working-in { from { opacity: 0; transform: translateY(4px); } }
@keyframes ar-working-nod { 0%, 100% { transform: none; } 30% { transform: translateY(-2px) rotate(-8deg); } 60% { transform: translateY(0) rotate(6deg); } }

/* After an action with no card: what was done, with a check that draws itself ("Riga con spunta"). */
:is(.ar-chat-shell, .lp-root) .ar-receipt { display: flex; align-items: center; gap: 8px; margin: 0; padding: 0 4px; color: var(--ar-ink-2); font-size: calc(13.5px * var(--ar-font-scale, 1)); line-height: 1.4; overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-receipt b { color: var(--ar-ink); font-weight: 500; }
:is(.ar-chat-shell, .lp-root) .ar-receipt-check { display: grid; place-items: center; width: 16px; height: 16px; flex: none; border-radius: 50%; background: var(--ar-brand); color: var(--ar-brand-ink, #fff); }
:is(.ar-chat-shell, .lp-root) .ar-receipt-check svg { width: 10px; height: 10px; stroke-width: 3.2; }
:is(.ar-chat-shell, .lp-root) .ar-working-text { --color-muted-foreground: var(--ar-ink-2); --color-background: var(--ar-panel); }

/* Sources, actions and follow-ups under an answer */
/* Sources: a count in the action row that opens a sheet with the list. */
/* A word in the action row, not a pill: it must not compete with the replies above the composer. */
:is(.ar-chat-shell, .lp-root) .ar-sources-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  margin-left: 2px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ar-ink-2);
  font: inherit;
  font-size: calc(12.5px * var(--ar-font-scale, 1));
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-sources-button:hover { background: var(--ar-fill); color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-sources-button svg { width: 15px; height: 15px; flex: none; stroke-width: 1.8; }
:is(.ar-chat-shell, .lp-root) .ar-sources-list { display: flex; flex-direction: column; margin: -4px 0 0; padding: 0; list-style: none; }
:is(.ar-chat-shell, .lp-root) .ar-source-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin: 0 -10px;
  padding: 9px 10px;
  border-radius: 12px;
  color: var(--ar-ink);
  text-decoration: none;
}
:is(.ar-chat-shell, .lp-root) a.ar-source-row:hover { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] a.ar-source-row:hover { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-source-row svg { width: 16px; height: 16px; flex: none; margin-top: 2px; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) .ar-source-row > span { display: flex; flex-direction: column; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-source-row b { font-weight: 500; font-size: calc(14px * var(--ar-font-scale, 1)); line-height: 1.35; overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-source-row small { color: var(--ar-ink-3); font-size: calc(12.5px * var(--ar-font-scale, 1)); line-height: 1.4; overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-msg-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0 2px; margin: 2px 0 0 6px; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) .ar-chat-action-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ar-ink-3);
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-action-icon:hover:not(:disabled) { background: var(--ar-fill); color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-chat-action-icon svg { width: 15px; height: 15px; stroke-width: 1.8; }
:is(#alpharecall-chat-root, .lp-root) button.ar-chat-action-icon:disabled { background: transparent; color: var(--ar-ink-3); opacity: 0.45; }

/* Suggested replies (starters and follow-ups) are what the visitor could say
   next, so they line up on the visitor's side, right-aligned. Words with a small
   reply mark and no fill or stroke (owner's pick, 2026-12-09); a fill shows only
   under the pointer. One tap sends them. */
:is(.ar-chat-shell, .lp-root) .ar-starter-chips { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; padding: 0; margin: 0; }
/* Follow-ups at the end of the thread, right after the last answer, scrolling with it (not
   pinned on the composer, where on a phone they rode up with the keyboard as a floating block).
   One per line and wrapping, so none is cut at the edge. While the visitor types they fade out
   in place (ChatFollowups sets data-hidden and an inline visibility: hidden, which the delay
   holds back until the fade ends) and fade back in. */
:is(.ar-chat-shell, .lp-root) .ar-followups { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; padding: 0 2px; margin: 0; transition: opacity 140ms ease, visibility 0s linear 0s; }
:is(.ar-chat-shell, .lp-root) .ar-thread-stack > .ar-followups { margin-top: -12px; }
:is(.ar-chat-shell, .lp-root) .ar-followups[data-hidden] { opacity: 0; transition: opacity 140ms ease, visibility 0s linear 140ms; }
:is(.ar-chat-shell, .lp-root) :is(.ar-followup, .ar-starter-chip) {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  max-width: calc(100% + 10px);
  min-height: 36px;
  margin-right: -10px;
  padding: 7px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(14px * var(--ar-font-scale, 1));
  font-weight: 500;
  line-height: 1.4;
  text-align: left;
  text-decoration: none;
  overflow-wrap: anywhere;
  cursor: pointer;
  transition: background-color 150ms ease;
}
:is(.ar-chat-shell, .lp-root) :is(.ar-followup, .ar-starter-chip)::before { content: "\\21B3"; flex: none; color: var(--ar-ink-3); font-weight: 400; }
:is(.ar-chat-shell, .lp-root) .ar-starter-chip { animation: none; }
:is(.ar-chat-shell, .lp-root) :is(.ar-followup, .ar-starter-chip):hover:not(:disabled) { background: var(--ar-reply); color: var(--ar-ink); text-decoration: none; transform: none; }
:is(.ar-chat-shell, .lp-root) :is(.ar-followup, .ar-starter-chip):active:not(:disabled) { background: var(--ar-reply-hover); transform: scale(0.98); }
/* The topic icons would turn a reply into a menu entry: a reply is words only. */
:is(.ar-chat-shell, .lp-root) :is(.ar-followup, .ar-starter-chip) svg { display: none; }
:is(#alpharecall-chat-root, .lp-root) button:is(.ar-followup, .ar-starter-chip):disabled { background: transparent; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root)[data-starter-layout="chips"] .ar-starter-chips { flex-direction: row; flex-wrap: wrap; justify-content: flex-end; column-gap: 12px; }

/* System lines (handoff, joins) sit centered as a quiet pill. */
:is(.ar-chat-shell, .lp-root) .ar-sys {
  align-self: center;
  margin: 8px auto 0;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--ar-fill);
  color: var(--ar-ink-2);
  font-size: calc(12.5px * var(--ar-font-scale, 1));
  text-align: center;
}

/* ── Welcome ────────────────────────────────────────────────────────────── */
/* An empty conversation opens on the contact, centred in the free space above
   the greeting (a messenger's new chat). The header's own name and photo step
   back meanwhile and return with the first message, so they never show twice. */
:is(.ar-chat-shell, .lp-root) .ar-thread-viewport[data-empty] .ar-thread-stack { flex: 1 0 auto; justify-content: center; margin-top: 0; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-profile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 0 8px 6px;
  text-align: center;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome-profile .ar-avatar { width: 76px; height: 76px; margin-bottom: 12px; font-size: 26px; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-profile-name {
  color: var(--ar-ink);
  font-size: calc(20px * var(--ar-font-scale, 1));
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome-profile-status {
  color: var(--ar-ink-3);
  font-size: calc(13px * var(--ar-font-scale, 1));
  line-height: 1.4;
  overflow-wrap: anywhere;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-header .ar-chat-identity { transition: opacity var(--ar-duration, 260ms) ease; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity { opacity: 0; }
/* No title bar on a new conversation: the header shows only its buttons, so it
   takes the panel's own surface instead of a band of colour with nothing in it
   (owner, 2026-12-09). The configured header style returns with the first message. */
@media (min-height: 561px) {
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    background: transparent;
    color: var(--ar-ink);
    pointer-events: none;
  }
  /* The buttons float over the welcome, which takes the whole height. */
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-header-actions { pointer-events: auto; }
  /* The contact card holds the name; the header's left keeps the business's own line (open now). */
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity { display: none; }
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-header-note { display: flex; }
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-tabs { pointer-events: auto; }
  :is(.ar-chat-shell, .lp-root) .ar-thread-viewport[data-empty]:has(.ar-welcome-profile) { padding-top: 56px; }
  /* The floating popup fits the welcome instead of holding the configured height
     open around it (owner: "still too empty"); it grows to that height, upwards
     from the launcher, with the first message. Phone and docked panels keep their frame. */
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style="popup"]:not([data-docked]):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) { height: auto !important; }
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-header-btn { color: var(--ar-ink-2); }
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-header-btn:hover { background: var(--ar-fill-2); color: var(--ar-ink); }
}
/* A short panel has no room for the card: the header keeps the identity. */
@media (max-height: 560px) {
  :is(.ar-chat-shell, .lp-root) .ar-welcome-profile { display: none; }
  :is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity { opacity: 1; }
}
/* A sheet over a new conversation (name and e-mail before the first message) hides the contact card, so the
   header says who is asking. It keeps the panel's surface, hence the ink colours in the brand style too. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity { display: flex; opacity: 1; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-header-note { display: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-header-name { color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-header-status { color: var(--ar-ink-2); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-avatar--initial { background: var(--ar-brand); color: var(--ar-brand-ink); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity .ar-status-dot { border-color: var(--ar-panel); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer):has(.ar-view--chat:not([hidden]) .ar-thread-viewport[data-empty] .ar-welcome-profile) .ar-chat-header[data-view="chat"] .ar-chat-identity .ar-status-dot[data-closed] { background: var(--ar-ink-3); }
/* The greeting is the assistant's first group of bubbles, under its avatar. */
:is(.ar-chat-shell, .lp-root) .ar-welcome { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 0; }
:is(.ar-chat-shell, .lp-root) .ar-welcome:has(> .ar-avatar) {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  column-gap: 10px;
  align-items: start;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome > .ar-avatar { width: 28px; height: 28px; font-size: 11px; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-bubbles { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; max-width: 100%; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-title {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  color: var(--ar-ink);
  font-size: calc(15px * var(--ar-font-scale, 1));
  font-weight: 400;
  letter-spacing: 0;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome-title > span,
:is(.ar-chat-shell, .lp-root) .ar-welcome-text {
  max-width: min(100%, 34rem);
  margin: 0;
  padding: 12px 16px;
  border-radius: 22px;
  background: var(--ar-them);
  color: var(--ar-ink);
  font-size: calc(15px * var(--ar-font-scale, 1));
  line-height: 1.55;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome-title > span:first-child { border-top-left-radius: 6px; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-title .ar-welcome-intro { font-weight: 400; }
:is(.ar-chat-shell, .lp-root) .ar-welcome-title .ar-welcome-clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
:is(.ar-chat-shell, .lp-root) .ar-welcome-text { color: var(--ar-ink); }

/* ── Composer ───────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-composer-area {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 46rem;
  margin: 0 auto;
  padding: 10px 16px 14px;
  flex-shrink: 0;
}
:is(.ar-chat-shell, .lp-root) .ar-composer-shell { width: 100%; min-width: 0; }
/* The counter near the message limit and the cut-paste notice (card fgcgu1tr9ee0): no height while empty. */
:is(.ar-chat-shell, .lp-root) .ar-composer-limit { display: flex; align-items: baseline; justify-content: flex-end; gap: 10px; padding: 0 14px; color: var(--ar-ink-3); font-size: calc(12px * var(--ar-font-scale, 1)); line-height: 1.4; }
:is(.ar-chat-shell, .lp-root) .ar-composer-limit:not(:empty) { padding-top: 6px; }
:is(.ar-chat-shell, .lp-root) .ar-composer-limit > span { flex: 1; min-width: 0; color: var(--ar-ink-2); }
:is(.ar-chat-shell, .lp-root) .ar-composer-limit > small { flex: none; font-size: inherit; font-variant-numeric: tabular-nums; }
:is(.ar-chat-shell, .lp-root) .ar-composer-limit > small[data-full] { color: var(--ar-red, #c0392b); }
/* A phone messenger's composer: attach sits bare on the left, the field is a
   pill that holds the send button. */
:is(.ar-chat-shell, .lp-root)[data-motion] .ar-chat-composer {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
:is(.ar-chat-shell, .lp-root) .ar-composer-field {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 4px 4px 16px;
  border-radius: 22px;
  background: var(--ar-fill);
  transition: background-color 150ms ease;
}
:is(.ar-chat-shell, .lp-root) .ar-composer-field:has(textarea:focus) { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-chat-composer textarea {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 36px;
  max-height: 160px;
  /* 1px more below than above (owner 2026-12-17, "in some inputs text is not aligned"): at 14.5px both engines
     round Manrope's ascent up and snap the baseline to the pixel grid, which drew the line 1px low in the pill
     (scripts/verify-input-align.mjs: 1.0px on a site, 1.1-1.7px in the editor's preview; 0 / -0.4 with this). */
  padding: 7px 0 9px;
  overflow-y: auto;
  /* A long draft scrolls: its lines fade over the padding at both ends, never cut in half by the pill. */
  -webkit-mask-image: linear-gradient(transparent, #000 9px, #000 calc(100% - 9px), transparent);
  mask-image: linear-gradient(transparent, #000 9px, #000 calc(100% - 9px), transparent);
  resize: none;
  font-family: inherit;
  font-size: calc(14.5px * var(--ar-font-scale, 1));
  line-height: 1.4;
}
/* Host themes often paint a white rectangle on textarea:focus. The composer
   owns the surface and focus indicator in both the widget and its preview. */
:is(.ar-chat-shell, .lp-root) .ar-chat-composer textarea,
:is(.ar-chat-shell, .lp-root) .ar-chat-composer textarea:focus {
  background: transparent !important;
  color: var(--ar-ink) !important;
  border: 0 !important;
  outline: none !important;
  box-shadow: none !important;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-composer textarea::placeholder { color: hsl(var(--ar-placeholder)); opacity: 1; }
:is(.ar-chat-shell, .lp-root) .ar-send {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--ar-send);
  color: var(--ar-send-ink);
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}
:is(.ar-chat-shell, .lp-root) .ar-send svg { width: 18px; height: 18px; stroke-width: 2; }
:is(.ar-chat-shell, .lp-root) .ar-send[data-state="stop"] svg { width: 12px; height: 12px; fill: currentColor; }
:is(#alpharecall-chat-root, .lp-root) button.ar-send:disabled,
:is(#alpharecall-chat-root, .lp-root) button.ar-send[data-state="idle"] {
  background: transparent;
  color: var(--ar-ink-3);
  cursor: default;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] button.ar-send[data-state="idle"] { background: transparent; }
/* The preview keeps its own composer markup: give its buttons the same shape. */
:is(.ar-chat-shell, .lp-root) .ar-chat-composer > button:not(.ar-send):not(.ar-attachment-add) { width: 36px; height: 36px; border-radius: 50%; }

/* Over the bottom of the thread, out of the composer area's flow: showing it
   must not take ~40px from the thread (the conversation jumped by that much). */
:is(.ar-chat-shell, .lp-root) .ar-jump-latest {
  position: absolute;
  bottom: 100%;
  left: 50%;
  z-index: 1;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 8px;
  padding: 6px 12px;
  white-space: nowrap;
  border: 0;
  border-radius: 999px;
  background: var(--ar-panel);
  color: var(--ar-ink-2);
  font: inherit;
  font-size: 12.5px;
  box-shadow: var(--ar-sh-float);
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-jump-latest svg { width: 14px; height: 14px; }
@keyframes ar-jump-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) {
  :is(.ar-chat-shell, .lp-root) .ar-jump-latest { animation: ar-jump-in 160ms ease-out; }
}

/* Connection problems: a calm inline line with a retry, never a modal. */
:is(.ar-chat-shell, .lp-root) .ar-alert {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--ar-red-soft);
  color: var(--ar-red);
  font-size: calc(13px * var(--ar-font-scale, 1));
  line-height: 1.4;
}
/* Not a failure of the chat (a case e-mail's link that no longer opens): the same line, without the red. */
:is(.ar-chat-shell, .lp-root) .ar-alert.ar-alert-note { background: var(--ar-fill); color: var(--ar-ink-2); }
:is(.ar-chat-shell, .lp-root) .ar-alert > svg { width: 15px; height: 15px; flex: none; }
:is(.ar-chat-shell, .lp-root) .ar-alert-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-alert-action {
  flex: none;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

/* ── Footer: AI disclosure, privacy, attribution ───────────────────────── */
/* One run of text (card lopf494hu1c4): the links follow the notice on its last line and only break
   before their dot, so the footer takes at most two lines; [data-tight] (set by LegalFooter when a third
   line would still be needed) shortens the credit to "Alpha Recall" and narrows the side padding. */
:is(.ar-chat-shell, .lp-root) .ar-chat-legal {
  display: block;
  padding: 0 16px calc(12px + env(safe-area-inset-bottom));
  margin-top: -2px;
  color: var(--ar-ink-3);
  font-size: calc(11px * var(--ar-font-scale, 1));
  line-height: 1.5;
  text-align: center;
  white-space: normal;
  flex-shrink: 0;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-legal > * + *::before { content: "·"; margin: 0 6px 0 3px; text-decoration: none; display: inline-block; }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal > a { white-space: nowrap; }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal[data-tight] { --ar-legal-inline: 10px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal[data-tight] .ar-chat-branding-prefix { display: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
/* 24px to tap (WCAG 2.5.8) on the 16.5px line, which keeps its height. */
:is(.ar-chat-shell, .lp-root) .ar-chat-legal > a { padding-block: 4px; margin-block: -4px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal a:hover { color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-chat-legal a.ar-chat-branding { text-decoration: none; }
/* The preview's standalone attribution line */
:is(.ar-chat-shell, .lp-root) div.ar-chat-branding { display: flex; justify-content: center; padding: 0 16px 12px; font-size: 11px; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) div.ar-chat-branding a { color: inherit; text-decoration: none; opacity: 1; }

/* ── Launcher and invite ───────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  height: 58px;
  min-width: 58px;
  max-width: calc(100vw - 32px);
  padding: 0 17px;
  border: 0;
  border-radius: 999px;
  background: var(--ar-launcher-brand, var(--ar-brand));
  color: var(--ar-launcher-ink, var(--ar-brand-ink));
  font-family: inherit;
  font-size: calc(15px * var(--ar-font-scale, 1));
  font-weight: 500;
  letter-spacing: -0.005em;
  white-space: nowrap;
  cursor: pointer;
  /* box-shadow is cleared on every button by the stroke contract; a filter
     shadow keeps the launcher lifted off the page. */
  filter: drop-shadow(0 10px 18px rgb(17 19 18 / 20%)) drop-shadow(0 2px 4px rgb(17 19 18 / 8%));
}
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher:active { transform: scale(0.97); }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher svg { width: 23px; height: 23px; flex: none; stroke-width: 1.8; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher .ar-launcher-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:is(.ar-chat-shell, .lp-root) .ar-launcher-face { display: block; flex: none; overflow: hidden; border-radius: 50%; pointer-events: none; }
:is(.ar-chat-shell, .lp-root) .ar-launcher-face > img { display: block; width: 100%; height: 100%; max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; object-fit: cover; object-position: center; }
/* The assistant always answers: a steady green dot, ringed in the page's colour so it reads on any photo. */
:is(.ar-chat-shell, .lp-root) .ar-launcher-dot { position: absolute; width: 15px; height: 15px; border-radius: 50%; background: var(--ar-live); border: 2.5px solid var(--ar-panel); pointer-events: none; }

/* Si apre: a circle that opens into its label once (data-peek, src/launcher) and on hover or focus. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="peek"] .ar-launcher-label {
  max-width: 0;
  opacity: 0;
  transition: max-width 420ms var(--ar-ease, ease), opacity 260ms ease, margin 420ms var(--ar-ease, ease);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="peek"]:is(:hover, :focus-visible, [data-peek="open"]) .ar-launcher-label {
  max-width: 220px;
  margin-left: 10px;
  opacity: 1;
}

/* Volto: the assistant's photo, nothing else. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"] { width: 60px; height: 60px; min-width: 60px; padding: 0; background: transparent; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"] .ar-launcher-face { width: 60px; height: 60px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"] > svg { width: 60px; height: 60px; padding: 18px; border-radius: 50%; background: var(--ar-launcher-brand, var(--ar-brand)); }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"] .ar-launcher-dot { right: 1px; bottom: 1px; }
/* The photo covers the button, so the shared focus tint behind it cannot be seen: a neutral veil over
   the photo and a slightly larger button instead, readable on a light and on a dark picture. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"]:focus-visible { transform: scale(1.08); }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face"]:focus-visible::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgb(128 132 130 / 45%);
  pointer-events: none;
}

/* Volto e frase: photo, who answers and how fast. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face-line"] { height: 60px; padding: 6px 22px 6px 6px; gap: 11px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face-line"] .ar-launcher-face { width: 48px; height: 48px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face-line"] > svg { width: 48px; height: 48px; padding: 13px; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="face-line"] .ar-launcher-dot { left: 42px; bottom: 5px; width: 13px; height: 13px; border-color: var(--ar-launcher-brand, var(--ar-brand)); }
:is(.ar-chat-shell, .lp-root) .ar-launcher-lines { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; text-align: left; line-height: 1.15; }
:is(.ar-chat-shell, .lp-root) .ar-launcher-lines .ar-launcher-label { max-width: 100%; font-weight: 600; }
:is(.ar-chat-shell, .lp-root) .ar-launcher-sub { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: calc(12.5px * var(--ar-font-scale, 1)); font-weight: 400; opacity: 0.84; }

/* Barra domanda: the chat's own composer, closed. It opens into the chat with the box in its place. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-style="ask-bar"] {
  justify-content: space-between;
  gap: 12px;
  width: 300px;
  height: 54px;
  padding: 0 7px 0 20px;
  background: var(--ar-panel);
  color: var(--ar-ink-3);
  font-weight: 400;
  outline: 1px solid color-mix(in srgb, var(--ar-ink) 9%, transparent);
  outline-offset: -1px;
}
:is(.ar-chat-shell, .lp-root) .ar-launcher-send { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 50%; background: var(--ar-launcher-brand, var(--ar-brand)); color: var(--ar-launcher-ink, var(--ar-brand-ink)); }
:is(.ar-chat-shell, .lp-root) .ar-launcher-send svg { width: 18px; height: 18px; stroke-width: 2; }
/* Clicked before the chat had loaded (src/launcher): it opens as soon as it arrives. */
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[aria-busy="true"] { cursor: progress; opacity: 0.88; }

:is(.ar-chat-shell, .lp-root) .ar-teaser {
  position: absolute;
  bottom: calc(100% + 14px);
  right: 0;
  width: 300px;
  max-width: calc(100vw - 32px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 22px;
  background: var(--ar-panel);
  color: var(--ar-ink);
  box-shadow: var(--ar-sh-float);
  font-size: calc(14px * var(--ar-font-scale, 1));
}
:is(.ar-chat-shell, .lp-root) .ar-teaser[data-position="left"] { right: auto; left: 0; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-teaser { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-teaser-row { display: flex; align-items: flex-start; gap: 10px; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-body {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-teaser-name { font-size: calc(13px * var(--ar-font-scale, 1)); font-weight: 500; line-height: 1.35; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-text { font-size: calc(14px * var(--ar-font-scale, 1)); line-height: 1.45; color: var(--ar-ink); overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-close {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  margin: -3px -3px 0 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ar-ink-3);
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-teaser-close:hover { color: var(--ar-ink); background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-teaser-close svg { width: 16px; height: 16px; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-replies { display: flex; flex-wrap: wrap; gap: 6px; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-reply {
  padding: 6px 11px;
  border: 0;
  border-radius: 999px;
  background: var(--ar-fill);
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(13px * var(--ar-font-scale, 1));
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-teaser-reply { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-teaser-reply:hover { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-teaser-reply:hover { background: color-mix(in srgb, var(--ar-ink) 10%, var(--ar-fill-2)); }

/* ── Cards in the thread (tool results) ───────────────────────────────────
   The card language for every tool: a soft fill, panel-colored controls
   inside, one primary action in the tenant color. */
:is(.ar-chat-shell, .lp-root) .ar-tool-slot { display: flex; flex-direction: column; gap: 10px; width: 100%; min-width: 0; font-size: calc(14px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-tool-slot:empty { display: none; }
:is(.ar-chat-shell, .lp-root) .ar-tool-fallback { margin: 0; color: var(--ar-ink-3); font-size: calc(13px * var(--ar-font-scale, 1)); line-height: 1.45; }
:is(.ar-chat-shell, .lp-root) .ar-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 14px;
  border: 0;
  border-radius: 22px;
  background: var(--ar-fill);
  color: var(--ar-ink);
  box-shadow: none;
  font-size: calc(14px * var(--ar-font-scale, 1));
  line-height: 1.45;
}
:is(.ar-chat-shell, .lp-root) .ar-card-head { display: flex; align-items: center; gap: 11px; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-card-icon { width: 20px; height: 20px; flex: none; color: var(--ar-brand); stroke-width: 1.7; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-card-icon { color: color-mix(in srgb, var(--ar-brand) 55%, #fff); }
:is(.ar-chat-shell, .lp-root) .ar-card-heading { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; line-height: 1.3; }
:is(.ar-chat-shell, .lp-root) .ar-card-title { margin: 0; font-size: calc(14.5px * var(--ar-font-scale, 1)); font-weight: 600; color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-card-sub { margin: 2px 0 0; font-size: calc(12.5px * var(--ar-font-scale, 1)); color: var(--ar-ink-2); line-height: 1.4; }
/* With a line under the title the leading icon (20px) sits on the title's line, not between the two. */
:is(.ar-chat-shell, .lp-root) .ar-card-head:has(> .ar-card-heading > .ar-card-title + .ar-card-sub) .ar-card-title { line-height: calc(20px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-card-head:has(> .ar-card-heading > .ar-card-title + .ar-card-sub) > :first-child:not(.ar-card-heading) { align-self: flex-start; margin-top: calc(10px * var(--ar-font-scale, 1) - 10px); }
/* The card's state, on the right of every header ("3 liberi", "Confermato"): a quiet pill on the panel
   colour; a finished state takes the brand colour and a check that draws itself. */
:is(.ar-chat-shell, .lp-root) .ar-card-status { flex: none; align-self: flex-start; display: inline-flex; align-items: center; gap: 5px; max-width: 46%; margin-left: auto; padding: 2px 10px; border-radius: 999px; background: var(--ar-panel); color: var(--ar-ink-2); font-size: calc(12.5px * var(--ar-font-scale, 1)); line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
:is(.ar-chat-shell, .lp-root) .ar-card-status[data-tone="done"] { color: var(--ar-brand); font-weight: 500; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-card-status[data-tone="done"] { color: color-mix(in srgb, var(--ar-brand) 55%, #fff); }
:is(.ar-chat-shell, .lp-root) .ar-card-status svg { width: 12px; height: 12px; flex: none; }
:is(.ar-chat-shell, .lp-root) .ar-card-link { align-self: flex-start; color: var(--ar-ink-2); font-size: calc(12.5px * var(--ar-font-scale, 1)); text-decoration: underline; text-underline-offset: 3px; }
:is(.ar-chat-shell, .lp-root) .ar-card-link:hover { color: var(--ar-ink); }

:is(.ar-chat-shell, .lp-root) .ar-btn-row { display: flex; gap: 8px; }
:is(.ar-chat-shell, .lp-root) .ar-btn-row > * { flex: 1 1 0; min-width: 0; }
:is(.ar-chat-shell, .lp-root) .ar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border: 0;
  border-radius: 15px;
  font: inherit;
  font-size: calc(14.5px * var(--ar-font-scale, 1));
  font-weight: 500;
  line-height: 1.2;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
  transition: filter 150ms ease, background-color 150ms ease;
}
:is(.ar-chat-shell, .lp-root) .ar-btn svg { width: 16px; height: 16px; flex: none; }
:is(.ar-chat-shell, .lp-root) .ar-btn--primary { background: var(--ar-me); color: var(--ar-me-ink); }
:is(.ar-chat-shell, .lp-root) .ar-btn--primary:hover:not(:disabled) { filter: brightness(1.06); }
:is(.ar-chat-shell, .lp-root) .ar-btn--secondary { background: var(--ar-panel); color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-btn--secondary:hover:not(:disabled) { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-btn--secondary { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-btn--lg { min-height: 48px; }
/* !important: ui-surfaces.css pins every disabled button to opacity 1. */
:is(#alpharecall-chat-root, .lp-root) button.ar-btn--primary:disabled { background: var(--ar-me); color: var(--ar-me-ink); opacity: 0.6 !important; cursor: wait; }
:is(#alpharecall-chat-root, .lp-root) button.ar-btn--secondary:disabled { background: var(--ar-panel); color: var(--ar-ink-3); }

/* Fields: the label sits inside the soft box, the value below it. */
:is(.ar-chat-shell, .lp-root) .ar-fields { display: grid; grid-template-columns: 1fr; gap: 6px; margin: 0; }
:is(.ar-chat-shell, .lp-root) .ar-field {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  margin: 0;
  padding: 8px 12px;
  border-radius: 14px;
  background: var(--ar-panel);
  color: var(--ar-ink-3);
  font-size: calc(12px * var(--ar-font-scale, 1));
  line-height: 1.35;
  cursor: text;
}
:is(.ar-chat-shell, .lp-root) .ar-field--static { cursor: default; }
:is(.ar-chat-shell, .lp-root) .ar-field-label { color: var(--ar-ink-3); font-size: calc(12px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-field-value { margin: 0; color: var(--ar-ink); font-size: calc(14px * var(--ar-font-scale, 1)); overflow-wrap: anywhere; }
:is(.ar-chat-shell, .lp-root) .ar-field:has(:focus) { background: var(--ar-fill-2); }
:is(#alpharecall-chat-root, .lp-root) .ar-field :is(input, textarea, select) {
  width: 100%;
  min-height: 24px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent !important;
  color: var(--ar-ink);
  font: inherit;
  font-size: max(16px, calc(14px * var(--ar-font-scale, 1)));
  line-height: 1.4;
}
/* Not on a phone (launcher/phone-query.ts PHONE_QUERY, negated): a narrow screen or a touch
   screen held sideways keeps 16px, under which iOS zooms the page on focus. */
@media (min-width: 769px) {
  @media not all and (pointer: coarse) and (max-height: 500px) {
    :is(#alpharecall-chat-root, .lp-root) .ar-field :is(input, textarea, select) { font-size: calc(14px * var(--ar-font-scale, 1)); }
  }
}
:is(.ar-chat-shell, .lp-root) .ar-field :is(input, textarea)::placeholder { color: hsl(var(--ar-placeholder)); }

:is(.ar-chat-shell, .lp-root) .ar-check {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--ar-fill);
  color: var(--ar-ink-2);
  font-size: calc(13px * var(--ar-font-scale, 1));
  line-height: 1.45;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-check input { width: 18px; height: 18px; margin: 1px 0 0; flex: none; accent-color: var(--ar-brand) !important; }
:is(.ar-chat-shell, .lp-root) .ar-check a { color: var(--ar-ink); text-decoration: underline; text-underline-offset: 2px; }
:is(.ar-chat-shell, .lp-root) .ar-prechat .ar-field:has([aria-invalid="true"]) .ar-field-label { color: var(--ar-red); }
:is(.ar-chat-shell, .lp-root) .ar-form-error { margin: 0; color: var(--ar-red); font-size: calc(13px * var(--ar-font-scale, 1)); line-height: 1.4; }

/* Consent card */
:is(.ar-chat-shell, .lp-root) .ar-consent-summary { display: flex; flex-direction: column; gap: 6px; }
:is(.ar-chat-shell, .lp-root) .ar-consent-summary-title { margin: 0; font-size: calc(12.5px * var(--ar-font-scale, 1)); font-weight: 500; color: var(--ar-ink-2); }
:is(.ar-chat-shell, .lp-root) .ar-consent-status { display: flex; flex-direction: column; gap: 10px; }
:is(.ar-chat-shell, .lp-root) .ar-consent-status-text { margin: 0; font-weight: 500; outline: none; }
:is(.ar-chat-shell, .lp-root) .ar-consent-status[data-state="error"] .ar-consent-status-text { color: var(--ar-red); }

/* ── Sheets over the conversation ──────────────────────────────────────── */
@keyframes ar-sheet-up { from { transform: translateY(24px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
@keyframes ar-scrim-in { from { opacity: 0; } to { opacity: 1; } }
:is(.ar-chat-shell, .lp-root) .ar-sheet-layer {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-end;
  padding: 8px;
  overflow: hidden;
}
:is(.ar-chat-shell, .lp-root) .ar-sheet-scrim { position: absolute; inset: 0; background: var(--ar-scrim); animation: ar-scrim-in var(--ar-duration) ease both; }
:is(.ar-chat-shell, .lp-root) .ar-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  --ar-sheet-gap: 14px;
  gap: var(--ar-sheet-gap);
  width: 100%;
  max-height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px 20px 20px;
  border-radius: 24px;
  background: var(--ar-panel);
  color: var(--ar-ink);
  box-shadow: var(--ar-sh-float);
  outline: none;
  animation: ar-sheet-up var(--ar-duration) var(--ar-ease) both;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-sheet { background: var(--ar-fill); }
/* A sheet over the empty thread would leave the welcome avatar peeking above
   its top edge; the welcome steps back while any sheet is open. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel:has(.ar-sheet-layer) .ar-thread-viewport[data-empty] :is(.ar-welcome, .ar-welcome-profile, .ar-starter-chips),
:is(.ar-chat-shell, .lp-root) .ar-chat-views[inert] .ar-thread-viewport[data-empty] :is(.ar-welcome, .ar-welcome-profile, .ar-starter-chips) {
  visibility: hidden;
}
:is(.ar-chat-shell, .lp-root) .ar-sheet-handle { width: 36px; height: 4px; flex: none; align-self: center; border-radius: 4px; background: var(--ar-fill-2); }
/* Sticky, so it stays in its corner while a long sheet scrolls. It is the sheet's second child, after the handle
   (4px, under 10px of padding): the margins put it --ar-close-inset from the corner and take its own height back,
   so what follows starts where it would without it. */
:is(.ar-chat-shell, .lp-root) .ar-sheet-close {
  --ar-close-size: 34px;
  --ar-close-inset: 12px;
  position: sticky;
  top: var(--ar-close-inset);
  z-index: 2;
  display: grid;
  flex: none;
  align-self: flex-end;
  place-items: center;
  width: var(--ar-close-size);
  height: var(--ar-close-size);
  margin: calc(var(--ar-close-inset) - 14px - var(--ar-sheet-gap)) calc(var(--ar-close-inset) - 20px) calc(14px - var(--ar-close-inset) - var(--ar-close-size)) 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--ar-fill);
  color: var(--ar-ink-2);
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-sheet-close { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-sheet-close:hover { color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-sheet-close svg { width: 18px; height: 18px; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-icon { width: 22px; height: 22px; color: var(--ar-brand); stroke-width: 1.7; }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-sheet-icon { color: color-mix(in srgb, var(--ar-brand) 55%, #fff); }
:is(.ar-chat-shell, .lp-root) .ar-sheet-head { display: flex; flex-direction: column; gap: 6px; padding-right: 36px; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-title { margin: 0; font-size: calc(18px * var(--ar-font-scale, 1)); font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-text { margin: 0; color: var(--ar-ink-2); font-size: calc(13.5px * var(--ar-font-scale, 1)); line-height: 1.5; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-form { display: flex; flex-direction: column; gap: 8px; }
:is(.ar-chat-shell, .lp-root) .ar-sheet-form .ar-btn { margin-top: 6px; }
/* Inside a sheet the fields sit on the fill, not the panel. */
:is(.ar-chat-shell, .lp-root) .ar-sheet .ar-field { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-sheet :is(.ar-field, .ar-check) { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-sheet .ar-field:has(:focus) { background: var(--ar-fill-2); }

/* ── FAQ tab ────────────────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-faq { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; }
:is(.ar-chat-shell, .lp-root) .ar-faq-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 8px 18px 12px; }
:is(.ar-chat-shell, .lp-root) .ar-faq-search {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 8px 0 14px;
  border-radius: 14px;
  background: var(--ar-fill);
  color: var(--ar-ink-3);
}
:is(.ar-chat-shell, .lp-root) .ar-faq-search:has(input:focus) { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-faq-search > svg { width: 16px; height: 16px; flex: none; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-search input {
  flex: 1 1 auto;
  min-width: 0;
  height: 42px;
  padding: 0;
  border: 0;
  background: transparent !important;
  color: var(--ar-ink);
  font: inherit;
  font-size: max(16px, calc(14.5px * var(--ar-font-scale, 1)));
  appearance: none;
}
@media (min-width: 769px) {
  @media not all and (pointer: coarse) and (max-height: 500px) {
    :is(#alpharecall-chat-root, .lp-root) .ar-faq-search input { font-size: calc(14.5px * var(--ar-font-scale, 1)); }
  }
}
:is(.ar-chat-shell, .lp-root) .ar-faq-search input::-webkit-search-cancel-button { display: none; }
:is(.ar-chat-shell, .lp-root) .ar-faq-clear { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ar-ink-3); cursor: pointer; }
:is(.ar-chat-shell, .lp-root) .ar-faq-clear svg { width: 14px; height: 14px; }
:is(.ar-chat-shell, .lp-root) .ar-faq-count { margin: -4px 4px 0; color: var(--ar-ink-3); font-size: calc(12.5px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-faq-group { display: flex; flex-direction: column; gap: 4px; }
:is(.ar-chat-shell, .lp-root) .ar-faq-group-title { margin: 0; padding: 0 4px; color: var(--ar-ink-3); font-size: calc(12px * var(--ar-font-scale, 1)); font-weight: 400; line-height: 1.5; }
:is(.ar-chat-shell, .lp-root) .ar-faq-list { display: flex; flex-direction: column; margin: 0; padding: 2px; list-style: none; border-radius: 16px; background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-faq-item { border-radius: 12px; }
:is(.ar-chat-shell, .lp-root) .ar-faq-item[data-open] { background: var(--ar-panel); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-faq-item[data-open] { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-faq-question {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(14px * var(--ar-font-scale, 1));
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-faq-question:hover { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-faq-item[data-open] .ar-faq-question { font-weight: 500; }
:is(.ar-chat-shell, .lp-root) .ar-faq-item[data-open] .ar-faq-question:hover { background: transparent; }
:is(.ar-chat-shell, .lp-root) .ar-faq-question svg { width: 16px; height: 16px; flex: none; color: var(--ar-ink-3); transition: transform 180ms ease; }
:is(.ar-chat-shell, .lp-root) .ar-faq-question[aria-expanded="true"] svg { transform: rotate(180deg); }
:is(.ar-chat-shell, .lp-root) .ar-faq-answer { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 0 12px 12px; animation: ar-message-enter var(--ar-duration) var(--ar-ease) both; }
/* Markdown, like the FAQ card in the thread (.ar-faqc-a); pre-wrap keeps the line breaks the owner typed. */
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text { min-width: 0; max-width: 100%; color: var(--ar-ink-2); font-size: calc(13.5px * var(--ar-font-scale, 1)); line-height: 1.6; overflow-wrap: anywhere; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text :is(p, ul, ol) { margin: 0; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text p { white-space: pre-wrap; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text :is(p, ul, ol) + :is(p, ul, ol) { margin-top: 6px; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text :is(ul, ol) { padding-left: 18px; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text a { color: var(--ar-ink); text-decoration: underline; text-underline-offset: 3px; }
:is(#alpharecall-chat-root, .lp-root) .ar-faq-answer-text :is(strong, [data-streamdown="strong"]) { color: var(--ar-ink); font-weight: 600; }
:is(.ar-chat-shell, .lp-root) .ar-faq-ask {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 0;
  border-radius: 10px;
  background: var(--ar-fill);
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(13px * var(--ar-font-scale, 1));
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-faq-ask { background: var(--ar-fill); }
:is(.ar-chat-shell, .lp-root) .ar-faq-ask:disabled { opacity: 0.5; cursor: default; }
:is(.ar-chat-shell, .lp-root) .ar-faq-ask svg { width: 14px; height: 14px; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) .ar-faq-footer { padding: 10px 14px calc(14px + env(safe-area-inset-bottom)); flex-shrink: 0; }
:is(.ar-chat-shell, .lp-root) .ar-faq-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 15px;
  background: var(--ar-fill);
  color: var(--ar-ink);
  font: inherit;
  font-size: calc(14.5px * var(--ar-font-scale, 1));
  font-weight: 500;
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-faq-cta:hover { background: var(--ar-fill-2); }
:is(.ar-chat-shell, .lp-root) .ar-faq-cta svg { width: 16px; height: 16px; }
:is(.ar-chat-shell, .lp-root) .ar-faq--empty { align-items: center; justify-content: center; gap: 6px; padding: 24px; text-align: center; }
:is(.ar-chat-shell, .lp-root) .ar-faq-empty-icon { width: 26px; height: 26px; margin-bottom: 6px; color: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) .ar-faq-empty-title { margin: 0; font-size: 15px; font-weight: 500; }
:is(.ar-chat-shell, .lp-root) .ar-faq-empty-text { margin: 0; color: var(--ar-ink-2); font-size: 13.5px; }
/* When the panel is in FAQ mode the AI footer has nothing to disclose. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-view="faq"] .ar-chat-legal { display: none; }
.ar-faq-scroll {
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, currentColor 25%, transparent) transparent;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

/* ── Map and hours card ────────────────────────────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-map-card { padding: 8px; gap: 10px; }
:is(.ar-chat-shell, .lp-root) .ar-map {
  position: relative;
  height: 150px;
  width: 100%;
  overflow: hidden;
  border-radius: 16px;
  background: var(--ar-fill-2);
  isolation: isolate;
}
:is(.ar-chat-shell, .lp-root) .ar-map .leaflet-container { width: 100%; height: 100%; border-radius: inherit; font: inherit; }
:is(.ar-chat-shell, .lp-root) .ar-map-empty,
:is(.ar-chat-shell, .lp-root) .ar-map-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--ar-ink-3);
  font-size: 13px;
  pointer-events: none;
  background: var(--ar-fill-2);
}
:is(.ar-chat-shell, .lp-root) .ar-map-empty p { margin: 0; }
:is(.ar-chat-shell, .lp-root) .ar-map-status { margin: 0; padding: 0 6px; font-size: calc(13.5px * var(--ar-font-scale, 1)); line-height: 1.4; }
:is(.ar-chat-shell, .lp-root) .ar-map-status { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
:is(.ar-chat-shell, .lp-root) .ar-map-status b { font-weight: 500; }
:is(.ar-chat-shell, .lp-root) .ar-map-status span:last-child { color: var(--ar-ink-3); font-size: calc(13px * var(--ar-font-scale, 1)); }
:is(.ar-chat-shell, .lp-root) .ar-map-status[data-open="false"] .ar-status-dot { background: var(--ar-ink-3); }
:is(.ar-chat-shell, .lp-root) .ar-map-card .ar-btn--secondary { background: var(--ar-panel); }
:is(.ar-chat-shell, .lp-root)[data-theme="dark"] .ar-map-card .ar-btn--secondary { background: var(--ar-fill-2); }
/* Leaflet writes marker colors as SVG attributes, which cannot read CSS
   variables; a CSS fill can, and wins over the attribute. */
:is(.ar-chat-shell, .lp-root) .ar-map path.leaflet-interactive { fill: var(--ar-brand); fill-opacity: 1; stroke: var(--ar-panel); stroke-width: 3; }
:is(.ar-chat-shell, .lp-root) .ar-map-card .leaflet-tooltip { border: 0; font-weight: 500; }
:is(.ar-chat-shell, .lp-root) .ar-map .leaflet-control-attribution {
  padding: 1px 6px;
  border-radius: 8px 0 0 0;
  background: color-mix(in srgb, var(--ar-panel) 75%, transparent);
  color: var(--ar-ink-3);
  font-size: 9px;
  line-height: 1.4;
}
:is(.ar-chat-shell, .lp-root) .ar-map .leaflet-control-attribution a { color: inherit; }
:is(.ar-chat-shell, .lp-root) .ar-map .leaflet-control-attribution svg { display: none !important; }
:is(.ar-chat-shell, .lp-root) .ar-map-card .leaflet-tooltip::before { display: none; }

/* ── Attachments in the composer and the thread ────────────────────────── */
:is(.ar-chat-shell, .lp-root) .ar-attachment-add {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 2px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ar-ink-2);
  cursor: pointer;
}
:is(.ar-chat-shell, .lp-root) .ar-attachment-add:hover:not(:disabled) { background: var(--ar-fill); color: var(--ar-ink); }
:is(.ar-chat-shell, .lp-root) .ar-attachment-add svg { width: 20px; height: 20px; }
:is(#alpharecall-chat-root, .lp-root) button.ar-attachment-add:disabled { background: transparent; color: var(--ar-ink-3); opacity: 0.5; }
:is(.ar-chat-shell, .lp-root) :is(.ar-attachment-list li, .ar-message-attachments button) { background: var(--ar-fill); color: var(--ar-ink); border-radius: 12px; }
:is(.ar-chat-shell, .lp-root) .ar-turn--user .ar-message-attachments { justify-items: end; }

/* ── Phones ─────────────────────────────────────────────────────────────── */
/* The query is launcher/phone-query.ts PHONE_QUERY, written out (CSS cannot import it):
   narrow screens and a touch screen held sideways. phone-query-css.test.ts keeps them equal. */
.ar-chat-panel[inert] { visibility: hidden; }
@media (max-width: 768px), (pointer: coarse) and (max-height: 500px) {
  /* Anchored to both screen edges instead of a dvh height: while a mobile
     browser resizes its toolbars the panel keeps covering the backdrop.
     The on-screen keyboard does not shrink the layout viewport (iOS Safari, Chrome's
     resizes-visual): while the panel is open on a phone the app writes the visual
     viewport's offset (--ar-vv-top) and the height hidden below it (--ar-vv-bottom),
     so the header stays in view and the composer sits on the keyboard. Unset, both are 0. */
  .ar-chat-shell .ar-chat-panel:not([data-docked]) { inset: var(--ar-vv-top, 0px) 0 var(--ar-vv-bottom, 0px); height: auto !important; border: 0; border-radius: 0 !important; }
  .ar-chat-shell .ar-chat-header { padding-top: max(14px, env(safe-area-inset-top)); }
  .ar-chat-shell .ar-thread-viewport { padding: 6px 16px 10px; }
  .ar-chat-shell .ar-chat-composer textarea { font-size: max(16px, calc(14.5px * var(--ar-font-scale, 1))); }
  .ar-chat-shell .ar-chat-header-btn { width: 40px; height: 40px; }
  /* 40px to tap; the row keeps its visual rhythm with a negative margin. */
  .ar-chat-shell .ar-chat-action-icon { width: 40px; height: 40px; }
  .ar-chat-shell .ar-msg-actions { margin: -4px 0 -6px -2px; }
  .ar-chat-shell .ar-sources-button { height: 40px; padding: 0 10px; }
  .ar-chat-shell :is(.ar-followup, .ar-starter-chip) { min-height: 44px; }
  .ar-chat-shell .ar-send { width: 40px; height: 40px; }
  /* The invite's cross keeps its place: the 16px it grows by hang over the bubble's padding and the gap. */
  .ar-chat-shell .ar-teaser-close { width: 40px; height: 40px; margin: -11px -11px -8px -8px; }
  .ar-chat-shell .ar-teaser-reply { min-height: 40px; padding-inline: 14px; }
  .ar-chat-shell .ar-sheet-close { --ar-close-size: 40px; --ar-close-inset: 9px; }
  .ar-chat-shell .ar-composer-field { padding-left: 16px; border-radius: 24px; }
  body.admin-bar #alpharecall-chat-root .ar-chat-shell .ar-chat-panel:not([data-docked]) { top: max(46px, var(--ar-vv-top, 0px)) !important; height: auto !important; }
  /* "Schermo intero sul telefono" off (lib/phone-frame.ts, card 9khuv3tqzh3f): a sheet with the widget's
     corners over the dimmed backdrop, rising instead of sliding. It takes the whole height, typing or not
     (owner, card cax7mmar0cpr: the gap it used to keep above cost the thread too much room). */
  #alpharecall-chat-root .ar-chat-shell .ar-chat-panel[data-phone-fullscreen="false"]:not([data-docked]) {
    inset: calc(max(8px, env(safe-area-inset-top)) + var(--ar-vv-top, 0px)) 8px calc(8px + var(--ar-vv-bottom, 0px)) !important;
    width: auto !important;
    height: auto !important;
    border-radius: var(--ar-sheet-radius, 18px) !important;
  }
  /* Under the WordPress toolbar (46px on phones), which stays fixed above the page. */
  body.admin-bar #alpharecall-chat-root .ar-chat-shell .ar-chat-panel[data-phone-fullscreen="false"]:not([data-docked]) {
    top: max(54px, calc(8px + var(--ar-vv-top, 0px))) !important;
  }
  #alpharecall-chat-root .ar-chat-shell .ar-chat-panel[data-phone-fullscreen="false"][data-open="false"] { transform: translate3d(0, 24px, 0); }
  #alpharecall-chat-root .ar-chat-shell .ar-chat-panel[data-phone-fullscreen="false"][data-open="true"] { transform: none; }
  #alpharecall-chat-root .ar-chat-shell .ar-chat-panel[data-phone-fullscreen="false"] .ar-chat-header { padding-top: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  :is(.ar-chat-shell, .lp-root) *, :is(.ar-chat-shell, .lp-root) *::before, :is(.ar-chat-shell, .lp-root) *::after {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}

.lp-root[data-preview-device="mobile"] .ar-thread-viewport { padding: 6px 16px 10px; }
.lp-root[data-preview-device="mobile"] .ar-chat-header { padding-top: 14px; }
.lp-root[data-preview-device="mobile"] .ar-chat-composer textarea { font-size: max(16px, calc(14.5px * var(--ar-font-scale, 1))); }

/* Selected generated choices communicate with surface and weight, never an
   accent stroke. Tab fills stay configurable (activeTabBackgroundColor). */
:is(.ar-chat-shell, .lp-root) :is(button[aria-pressed="true"], button[aria-selected="true"]) {
  border: 0;
  background-color: hsl(var(--ar-selected));
  color: hsl(var(--ar-control-text));
  font-weight: 600;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-tabs button[aria-pressed="true"] {
  background-color: var(--ar-active-tab-bg, hsl(var(--ar-selected)));
  color: var(--ar-active-tab-fg, hsl(var(--ar-control-text)));
  font-weight: 500;
}
/* Scrolling inside the widget never reaches the host page. Without this the
   page behind scrolled once the thread hit its end, mobile browsers resized
   their toolbars and the dark backdrop showed through under the panel
   (card cka59w1n7q18). The panel is a scroll container (overflow hidden), so
   containment there also covers the header and the composer. */
:is(.ar-chat-shell, .lp-root) .ar-chat-panel,
:is(.ar-chat-shell, .lp-root) .ar-thread-viewport {
  overscroll-behavior: contain;
}
/* Taps register at once and a quick second tap on a chip or send never zooms the
   page, also on hosts without a width=device-width viewport; no grey tap flash. */
:is(.ar-chat-shell, .lp-root) :is(button, a, [role="button"], label, summary) {
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

/* In a page slot (lib/dock-slot.ts) the panel is part of the page: it does not
   animate, and the wheel goes on scrolling the page once the thread has no more
   to show, otherwise a visitor scrolling past the hero gets stuck on it. */
.ar-chat-shell .ar-chat-panel[data-docked] { transition: none !important; transform: none !important; opacity: 1; pointer-events: auto; visibility: visible; }
.ar-chat-shell .ar-chat-panel[data-docked],
.ar-chat-shell .ar-chat-panel[data-docked] .ar-thread-viewport { overscroll-behavior: auto; }

/* ── Motion: one language for the live widget and its interactive preview ── */
:is(.ar-chat-shell, .lp-root) {
  --ar-duration: 260ms;
  --ar-travel: 6px;
  --ar-ease: cubic-bezier(0.22, 1, 0.36, 1);
}
:is(.ar-chat-shell, .lp-root)[data-motion="expressive"] { --ar-travel: 14px; --ar-ease: cubic-bezier(0.16, 1, 0.3, 1); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-widget-style] {
  transition: transform var(--ar-duration) var(--ar-ease), opacity var(--ar-duration) ease,
    visibility 0s linear var(--ar-duration);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-open="true"] { transition-delay: 0s; visibility: visible; }
:is(.ar-chat-shell, .lp-root)[data-motion="subtle"] .ar-chat-panel[data-widget-style="popup"][data-open="false"] { transform: translateY(8px) scale(0.985); }
:is(.ar-chat-shell, .lp-root) .ar-chat-panel[data-open="true"] .ar-chat-animate { animation: none; }
@keyframes ar-message-enter {
  from { opacity: 0; transform: translateY(var(--ar-travel)); }
  to { opacity: 1; transform: translateY(0); }
}
:is(.ar-chat-shell, .lp-root) .ar-message-enter,
:is(.ar-chat-shell, .lp-root) .ar-faq-fade-in {
  animation: ar-message-enter var(--ar-duration) var(--ar-ease) both;
}
:is(.ar-chat-shell, .lp-root)[data-animate-messages="false"] .ar-message-enter { animation: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher {
  isolation: isolate;
  transition: filter 160ms ease, transform 160ms ease;
  animation-iteration-count: 1;
  animation-duration: calc(var(--ar-duration) * 4);
  animation-timing-function: var(--ar-ease);
}
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher:hover {
  filter: drop-shadow(0 12px 22px rgb(17 19 18 / 24%)) drop-shadow(0 2px 4px rgb(17 19 18 / 8%)) brightness(1.04);
  animation-play-state: paused;
}
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher::before {
  content: "";
  position: absolute;
  inset: -5px;
  border: 2px solid var(--ar-brand);
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
}
@keyframes ar-launcher-pulse {
  0%, 100% { opacity: 0; transform: scale(1); }
  25% { opacity: 0.25; }
  85% { opacity: 0; transform: scale(1.18); }
}
@keyframes ar-launcher-bounce { 0%, 100% { transform: translateY(0); } 28% { transform: translateY(-6px); } 52% { transform: translateY(0); } 68% { transform: translateY(-2px); } }
@keyframes ar-launcher-wiggle { 0%, 100% { transform: rotate(0); } 24% { transform: rotate(-6deg); } 42% { transform: rotate(5deg); } 58% { transform: rotate(-2deg); } }
@keyframes ar-launcher-breathe { 0%, 100% { transform: scale(1); } 45% { transform: scale(1.045); } }
@keyframes ar-launcher-rubber { 0%, 100% { transform: scale(1); } 25% { transform: scale(1.06, 0.95); } 46% { transform: scale(0.98, 1.025); } }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="pulse"] { animation: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="pulse"]::before { animation: ar-launcher-pulse calc(var(--ar-duration) * 4) ease-out; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="bounce"] { animation-name: ar-launcher-bounce; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="wiggle"] { animation-name: ar-launcher-wiggle; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="breathe"] { animation-name: ar-launcher-breathe; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="rubberBand"] { animation-name: ar-launcher-rubber; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher[data-animation="none"] { animation: none; }
:is(.ar-chat-shell, .lp-root) .ar-chat-launcher:hover::before { animation-play-state: paused; }
:is(.ar-chat-shell, .lp-root) .ar-teaser-bubble { animation: ar-message-enter var(--ar-duration) var(--ar-ease) both; }
:is(.ar-chat-shell, .lp-root) .ar-chat-overlay { transition-duration: var(--ar-duration); }
:is(.ar-chat-shell, .lp-root)[data-motion="none"] *,
:is(.ar-chat-shell, .lp-root)[data-motion="none"] *::before,
:is(.ar-chat-shell, .lp-root)[data-motion="none"] *::after {
  animation: none !important;
  transition: none !important;
  scroll-behavior: auto !important;
}
:is(.ar-chat-shell, .lp-root)[data-motion="none"] .ar-aicon * {
  transform: none !important;
  opacity: 1 !important;
  stroke-dasharray: none !important;
  stroke-dashoffset: 0 !important;
}
@media (prefers-reduced-motion: reduce) {
  :is(.ar-chat-shell, .lp-root) .ar-aicon * {
    transform: none !important;
    opacity: 1 !important;
    stroke-dasharray: none !important;
    stroke-dashoffset: 0 !important;
  }
}
`;export{s as a,c as i,g as n,f as o,p as r,_ as t};