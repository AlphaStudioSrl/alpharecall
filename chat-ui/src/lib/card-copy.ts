// Copy for the Messenger cards in the thread (booking, request draft, guided
// questions, price list, hand-off, feedback, ratings). Same language pick as
// widgetCopy: Italian unless the tenant is configured for another language.
const IT = {
  // Booking
  bookingTitle: "Prenota un appuntamento",
  bookingFreeSlots: (n: number) => (n === 1 ? "1 orario libero" : `${n} orari liberi`),
  bookingMinutes: (min: number) => `${min} min`,
  bookingOpen: "Scegli giorno e ora",
  bookingDayFree: (day: string, n: number) => `${day} · ${n === 1 ? "1 orario libero" : `${n} orari liberi`}`,
  bookingPickTime: "Scegli un orario",
  bookingConfirm: (day: string, time: string) => `Conferma ${day} alle ${time}`,
  bookingRequested: (day: string, time: string) => `Hai scelto ${day} alle ${time}`,
  bookingRequestedSub: "Completiamo la prenotazione qui in chat",
  // "Ora dell'Europa centrale" (timeZoneLabel) reads "nel fuso dell'Europa centrale".
  bookingTimezone: (zone: string) => `Orari nel fuso ${zone.replace(/^ora:?\s+/i, "")}`,
  apptRequested: "Appuntamento richiesto",
  apptConfirmed: "Appuntamento confermato",
  apptAlready: "Appuntamento già richiesto",
  // The state on the right of a card's header (CardHead): short, the title says what the card is.
  statusFree: (n: number) => (n === 1 ? "1 libero" : `${n} liberi`),
  statusPast: "Orari passati",
  statusConfirmed: "Confermato",
  statusRequested: "Richiesto",
  statusAlreadyRequested: "Già richiesto",
  statusSent: "Inviata",
  statusAlreadySent: "Già inviata",
  statusDone: "Fatto",
  apptService: "Servizio",
  apptName: "Nome",
  apptDefault: "Appuntamento",
  apptAddToCalendar: "Aggiungi al calendario",
  apptAddToCalendarLabel: (when: string) => `Aggiungi al calendario l'appuntamento di ${when}`,
  apptAt: (day: string, time: string) => `${day} alle ${time}`,
  bookingDays: "Giorni",
  bookingPrevDays: "Giorni precedenti",
  bookingNextDays: "Giorni successivi",
  bookingMessage: (day: string, time: string) => `Vorrei prenotare ${day} alle ${time}`,
  bookingReasons: {
    busy: "Quell'orario è già occupato. Ecco i primi orari liberi:",
    outside_hours: "Quell'orario è fuori dagli orari di apertura. Ecco i primi orari liberi:",
    too_soon: "Quell'orario è troppo vicino per prenotare. Ecco i primi orari liberi:",
    needs_exact_time: "Scegli uno di questi orari liberi:",
  } as Record<string, string>,

  // Request draft (MessageDraft)
  draftLabel: "Richiesta da inviare",
  draftName: "Nome",
  draftEmail: "Email",
  draftPhone: "Telefono",
  draftSubject: "Oggetto",
  draftBody: "Richiesta",
  draftAdd: (label: string) => `Aggiungi ${label.toLowerCase()}`,
  draftDone: "Fatto",
  draftEditAll: "Modifica",
  draftAddShort: "Aggiungi",
  draftFrom: "Da",
  draftTo: "A",
  draftTel: "Tel.",
  draftSendShort: "Invia",
  draftReplyTo: (email: string) => `ti rispondono a ${email}`,
  draftSend: (to: string) => (to ? `Invia a ${to}` : "Invia richiesta"),
  draftConsent: "Inviando ci autorizzi a ricontattarti per questa richiesta",
  draftCancel: "Annulla",
  draftSendingIn: (s: number) => `Invio tra ${s}s`,
  draftUndo: "Annulla invio",
  draftSent: "Richiesta inviata",
  draftAlreadySent: "Richiesta già inviata",
  draftSentAt: (time: string) => `Inviata alle ${time}`,
  draftCancelled: "Richiesta non inviata",
  draftRestore: "Ripristina",
  draftReadAll: "Leggi tutto",
  draftShowLess: "Mostra meno",
  draftCorrection: (lines: string) => `Ho corretto i dati della richiesta, inviatela così:\n${lines}`,
  draftSubmitting: "Invio in corso…",
  draftRetry: "Riprova",
  draftSendError: "Non sono riuscito a inviare la richiesta. Controlla la connessione e riprova.",
  draftInvalid: "Qualche dato non è valido: controlla email e telefono e riprova.",
  draftNeeds: (labels: string[]) => `Aggiungi ${labels.join(" e ")} per inviare la richiesta.`,
  draftSessionExpired: "La sessione della chat è scaduta: ricarica la pagina e riprova.",
  draftReplaced: "Questa richiesta non è più valida: ne è stata preparata una più recente.",
  draftMissing: "Non trovo più questa richiesta: chiedi all'assistente di prepararla di nuovo.",

  // Guided questions (QuestionFlow)
  flowQuestionOf: (step: number, total: number) => `Domanda ${step} di ${total}`,
  flowQuestion: (step: number) => `Domanda ${step}`,
  flowNext: "Avanti",
  flowDone: "Invia risposta",
  flowBack: "Domanda precedente",
  flowOther: "Scrivilo qui",
  flowAnswered: "Hai risposto",
  flowMulti: "Puoi sceglierne più di una",

  // Price list and services
  pricesShowAll: (n: number) => `Vedi tutto (${n})`,
  pricesShowLess: "Mostra meno",
  tableLabel: "Tabella",
  carouselPage: (n: number, total: number) => `Pagina ${n} di ${total}`,
  carouselLabel: "Elenco scorrevole",
  carouselPrev: "Precedenti",
  carouselNext: "Successivi",
  open: "Vedi",
  carouselCount: (n: number, total: number) => `${n} di ${total}`,

  // Hand-off to a person
  handoffLine: (business: string) => (business ? `La chat passa al team di ${business}` : "La chat passa al team"),
  handoffArriving: "Arriva una persona del team",
  handoffAskEmail: "Preferisci la risposta via email?",
  handoffByEmail: "Ti rispondiamo via email",
  handoffCanClose: "puoi chiudere la chat",
  handoffEmail: "Il team ti risponde anche via email",
  handoffJoined: "Il team è in chat",
  handoffEmailLabel: "La tua email",
  handoffEmailInvalid: "Controlla l'indirizzo email",
  handoffDetailsLabel: "Info aggiuntive (facoltativo)",
  handoffSend: "Invia",
  handoffError: "Invio non riuscito. Riprova.",
  handoffNewChat: "Nuova chat",
  handoffEmailNote: "Se chiudi la chat, ti rispondiamo via email",

  // Feedback
  feedbackTitle: "Ti è stata utile questa chat?",
  feedbackYes: "Sì",
  feedbackNo: "No",
  feedbackWasUseful: "Ti è stata utile",
  feedbackWasNotUseful: "Non ti è stata utile",
  feedbackChange: "Cambia",
  feedbackAskGood: "Cosa ti è piaciuto di più?",
  feedbackAskBad: "Cosa possiamo migliorare?",
  feedbackComment: "Il tuo commento",
  feedbackPlaceholder: "Scrivi una frase",
  feedbackSend: "Invia",
  feedbackMessage: (rating: number, comment: string) =>
    rating > 0
      ? `Vorrei lasciare un feedback sulla chat: voto ${rating} su 5. ${comment}`
      : `Vorrei lasciare un feedback sulla chat: ${comment}`,
  feedbackThanks: "Grazie, l'abbiamo girato al team",
  feedbackError: "Feedback non inviato, riprova",

  // The satisfaction question after a resolved case
  csatVoteLabel: (score: number) => `Voto ${score} su 5`,
  csatLow: "Male",
  csatHigh: "Benissimo",
  csatNotNow: "Non ora",
  csatThanks: "Grazie della risposta",
  csatVoted: (score: number) => `Hai votato ${score} su 5.`,
  csatChange: "Cambia",
  csatCommentPlaceholder: "Vuoi aggiungere un commento?",
  csatCommentLabel: "Commento facoltativo",
  csatCommentSend: "Invia il commento",
  csatError: "Risposta non salvata, riprova",

  // Answer ratings (thumbs)
  rateUp: "Risposta utile",
  rateDown: "Risposta non utile",
  rateThanks: "Grazie, ne terremo conto",
  rateError: "Valutazione non salvata, riprova",

  // Business info
  infoCall: "Chiama",
  infoDirections: "Indicazioni",
  infoEmail: "Scrivi",
  infoDay: "Giorno",
  infoToday: "Oggi",
  infoPlace: "La nostra sede",

  // FAQ (faq_search)
  faqTitle: "Domande frequenti",
  faqCount: (n: number) => (n === 1 ? "1 risposta" : `${n} risposte`),

  // Events
  eventRegister: "Iscriviti",
  eventFull: "Al completo",
  eventsOn: (n: number) => (n === 1 ? "1 evento in programma" : `${n} eventi in programma`),
  eventSeatsLeft: (left: number) => (left === 1 ? "1 posto libero" : `${left} posti liberi`),
  eventSeatsOf: (left: number, max: number) => `${left === 1 ? "1 posto libero" : `${left} posti liberi`} su ${max}`,
  eventLess: "Una persona in meno",
  eventMore: "Una persona in più",
  eventPeople: (n: number) => (n === 1 ? "1 persona" : `${n} persone`),
  eventRegisterFor: (title: string, n: number) => (n > 1 ? `Vorrei iscrivermi a ${title} per ${n} persone` : `Vorrei iscrivermi a ${title}`),

  // Coupon
  couponValid: "Codice valido",
  couponInvalid: "Codice non valido",
  couponExpiredTitle: "Codice scaduto",
  couponOff: "di sconto",
  couponValidShort: "Valido",
  couponExpired: "Scaduto",
  couponUsedUp: "Esaurito",
  couponNotValid: "Non valido",
  couponCode: "Codice",
  couponCopy: "Copia",
  couponCopyCode: (code: string) => `Copia il codice ${code}`,
  couponCopied: "Copiato",
  couponGone: "Questo codice non si può più usare.",
  couponOther: "Prova un altro codice",
  couponOtherLabel: "Un altro codice",
  couponCheck: "Verifica",
  couponTry: (code: string) => `Prova con il codice ${code}`,
  chartNoValue: "nessun dato",
  statsPeriod: "Periodo",
  statsPeriodOf: (i: number, n: number) => `Periodo ${i} di ${n}`,
  statsAll: "Tutto il periodo",
  statsShare: (pct: string) => `${pct} del totale`,
  chartPoint: "Punto del grafico",
  orderMore: (n: number) => (n === 1 ? "e un altro articolo" : `e altri ${n} articoli`),
  orderTotal: "Totale",
  orderShow: "Vedi dettagli",
  orderHide: "Nascondi dettagli",
  orderShipment: "Spedizione",
  orderShipments: "Spedizioni",
  orderShipped: (day: string) => `Spedito il ${day}`,
  orderTrack: "Segui la spedizione",

  // Generic
  toolError: "Questo contenuto non si può mostrare. Chiedimelo di nuovo in chat.",
  close: "Chiudi",
  yes: "Sì",
  no: "No",
};

type CardCopy = typeof IT;

const EN: CardCopy = {
  bookingTitle: "Book an appointment",
  bookingFreeSlots: (n) => (n === 1 ? "1 free slot" : `${n} free slots`),
  bookingMinutes: (min) => `${min} min`,
  bookingOpen: "Pick a day and time",
  bookingDayFree: (day, n) => `${day} · ${n === 1 ? "1 free slot" : `${n} free slots`}`,
  bookingPickTime: "Pick a time",
  bookingConfirm: (day, time) => `Confirm ${day} at ${time}`,
  bookingRequested: (day, time) => `You picked ${day} at ${time}`,
  bookingRequestedSub: "We finish the booking here in the chat",
  bookingTimezone: (zone) => `Times in ${zone}`,
  apptRequested: "Appointment requested",
  apptConfirmed: "Appointment confirmed",
  apptAlready: "Appointment already requested",
  statusFree: (n) => `${n} free`,
  statusPast: "Past times",
  statusConfirmed: "Confirmed",
  statusRequested: "Requested",
  statusAlreadyRequested: "Already requested",
  statusSent: "Sent",
  statusAlreadySent: "Already sent",
  statusDone: "Done",
  apptService: "Service",
  apptName: "Name",
  apptDefault: "Appointment",
  apptAddToCalendar: "Add to calendar",
  apptAddToCalendarLabel: (when) => `Add the appointment on ${when} to your calendar`,
  apptAt: (day, time) => `${day} at ${time}`,
  bookingDays: "Days",
  bookingPrevDays: "Earlier days",
  bookingNextDays: "Later days",
  bookingMessage: (day, time) => `I'd like to book ${day} at ${time}`,
  bookingReasons: {
    busy: "That time is taken. Here are the first free times:",
    outside_hours: "That time is outside opening hours. Here are the first free times:",
    too_soon: "That time is too soon to book. Here are the first free times:",
    needs_exact_time: "Pick one of these free times:",
  },

  draftLabel: "Request to send",
  draftName: "Name",
  draftEmail: "Email",
  draftPhone: "Phone",
  draftSubject: "Subject",
  draftBody: "Request",
  draftAdd: (label) => `Add ${label.toLowerCase()}`,
  draftDone: "Done",
  draftEditAll: "Edit",
  draftAddShort: "Add",
  draftFrom: "From",
  draftTo: "To",
  draftTel: "Phone",
  draftSendShort: "Send",
  draftReplyTo: (email) => `they will reply to ${email}`,
  draftSend: (to) => (to ? `Send to ${to}` : "Send request"),
  draftConsent: "By sending you agree to be contacted about this request",
  draftCancel: "Cancel",
  draftSendingIn: (s) => `Sending in ${s}s`,
  draftUndo: "Undo",
  draftSent: "Request sent",
  draftAlreadySent: "Request already sent",
  draftSentAt: (time) => `Sent at ${time}`,
  draftCancelled: "Request not sent",
  draftRestore: "Restore",
  draftReadAll: "Read all",
  draftShowLess: "Show less",
  draftCorrection: (lines) => `I corrected the request details, please send it like this:\n${lines}`,
  draftSubmitting: "Sending…",
  draftRetry: "Try again",
  draftSendError: "I couldn't send the request. Check your connection and try again.",
  draftInvalid: "Some details aren't valid: check the email and phone and try again.",
  draftNeeds: (labels) => `Add ${labels.join(" and ")} to send the request.`,
  draftSessionExpired: "The chat session has expired: reload the page and try again.",
  draftReplaced: "This request is no longer valid: a newer one was prepared.",
  draftMissing: "I can't find this request anymore: ask the assistant to prepare it again.",

  flowQuestionOf: (step, total) => `Question ${step} of ${total}`,
  flowQuestion: (step) => `Question ${step}`,
  flowNext: "Next",
  flowDone: "Send answer",
  flowBack: "Previous question",
  flowOther: "Write it here",
  flowAnswered: "You answered",
  flowMulti: "You can pick more than one",

  pricesShowAll: (n) => `See all (${n})`,
  pricesShowLess: "Show less",
  tableLabel: "Table",
  carouselPage: (n, total) => `Page ${n} of ${total}`,
  carouselLabel: "Scrollable list",
  carouselPrev: "Previous",
  carouselNext: "Next",
  open: "View",
  carouselCount: (n, total) => `${n} of ${total}`,

  handoffLine: (business) => (business ? `The chat passes to the ${business} team` : "The chat passes to the team"),
  handoffArriving: "A person from the team is coming",
  handoffAskEmail: "Rather get the answer by email?",
  handoffByEmail: "We'll reply by email",
  handoffCanClose: "you can close the chat",
  handoffEmail: "The team also replies by email",
  handoffJoined: "The team is in the chat",
  handoffEmailLabel: "Your email",
  handoffEmailInvalid: "Check the email address",
  handoffDetailsLabel: "More details (optional)",
  handoffSend: "Send",
  handoffError: "Couldn't send it. Try again.",
  handoffNewChat: "New chat",
  handoffEmailNote: "If you close the chat, we'll reply by email",

  feedbackTitle: "Was this chat useful?",
  feedbackYes: "Yes",
  feedbackNo: "No",
  feedbackWasUseful: "It was useful",
  feedbackWasNotUseful: "It was not useful",
  feedbackChange: "Change",
  feedbackAskGood: "What did you like most?",
  feedbackAskBad: "What could we improve?",
  feedbackComment: "Your comment",
  feedbackPlaceholder: "Write a sentence",
  feedbackSend: "Send",
  feedbackMessage: (rating, comment) =>
    rating > 0
      ? `I'd like to leave feedback on the chat: ${rating} out of 5. ${comment}`
      : `I'd like to leave feedback on the chat: ${comment}`,
  feedbackThanks: "Thanks, we passed it on to the team",
  feedbackError: "Feedback not sent, try again",

  csatVoteLabel: (score: number) => `${score} out of 5`,
  csatLow: "Bad",
  csatHigh: "Great",
  csatNotNow: "Not now",
  csatThanks: "Thanks for your answer",
  csatVoted: (score: number) => `You voted ${score} out of 5.`,
  csatChange: "Change",
  csatCommentPlaceholder: "Would you like to add a comment?",
  csatCommentLabel: "Optional comment",
  csatCommentSend: "Send the comment",
  csatError: "Answer not saved, try again",

  rateUp: "Helpful answer",
  rateDown: "Not helpful",
  rateThanks: "Thanks, we'll take it into account",
  rateError: "Rating not saved, try again",

  infoCall: "Call",
  infoDirections: "Directions",
  infoEmail: "Email",
  infoDay: "Day",
  infoToday: "Today",
  infoPlace: "Our location",

  faqTitle: "Frequently asked questions",
  faqCount: (n) => (n === 1 ? "1 answer" : `${n} answers`),

  eventRegister: "Register",
  eventFull: "Sold out",
  eventsOn: (n) => (n === 1 ? "1 upcoming event" : `${n} upcoming events`),
  eventSeatsLeft: (left) => (left === 1 ? "1 seat left" : `${left} seats left`),
  eventSeatsOf: (left, max) => `${left === 1 ? "1 seat left" : `${left} seats left`} of ${max}`,
  eventLess: "One person fewer",
  eventMore: "One more person",
  eventPeople: (n) => (n === 1 ? "1 person" : `${n} people`),
  eventRegisterFor: (title, n) => (n > 1 ? `I'd like to sign up for ${title} for ${n} people` : `I'd like to sign up for ${title}`),

  couponValid: "Valid code",
  couponInvalid: "Invalid code",
  couponExpiredTitle: "Expired code",
  couponOff: "off",
  couponValidShort: "Valid",
  couponExpired: "Expired",
  couponUsedUp: "Used up",
  couponNotValid: "Not valid",
  couponCode: "Code",
  couponCopy: "Copy",
  couponCopyCode: (code) => `Copy the code ${code}`,
  couponCopied: "Copied",
  couponGone: "This code can no longer be used.",
  couponOther: "Try another code",
  couponOtherLabel: "Another code",
  couponCheck: "Check",
  couponTry: (code) => `Try the code ${code}`,
  chartNoValue: "no data",
  statsPeriod: "Period",
  statsPeriodOf: (i, n) => `Period ${i} of ${n}`,
  statsAll: "The whole period",
  statsShare: (pct) => `${pct} of the total`,
  chartPoint: "Chart point",
  orderMore: (n) => (n === 1 ? "and one more item" : `and ${n} more items`),
  orderTotal: "Total",
  orderShow: "See details",
  orderHide: "Hide details",
  orderShipment: "Shipment",
  orderShipments: "Shipments",
  orderShipped: (day) => `Shipped on ${day}`,
  orderTrack: "Track the shipment",

  toolError: "This content cannot be shown. Ask me again in the chat.",
  close: "Close",
  yes: "Yes",
  no: "No",
};

const isItalian = (locale?: string) => {
  const configured = typeof window !== "undefined" ? (window as any).AlphaRecallChat?.language : null;
  return String(locale || configured || (typeof document !== "undefined" ? document.documentElement.lang : "it") || "it").startsWith("it");
};

export function cardCopy(locale?: string): CardCopy {
  return isItalian(locale) ? IT : EN;
}

/**
 * The Intl locale for dates and numbers in the cards, in step with cardCopy's
 * language. English is en-GB: a 24-hour clock and "Monday 5 December", which
 * the booking message must carry for the server to match the slot (app/slot_pick.py
 * reads "5 December" and "14:00", not "2:00 PM").
 */
export function cardLocale(locale?: string): "it-IT" | "en-GB" {
  return isItalian(locale) ? "it-IT" : "en-GB";
}

/** A time zone's name in the cards' language ("Ora dell'Europa centrale"), or its id when the browser has none. */
export function timeZoneLabel(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(cardLocale(), { timeZone, timeZoneName: "longGeneric" })
      .formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value || timeZone;
  } catch {
    // An unknown zone, or a browser older than "longGeneric".
    return timeZone;
  }
}

/** The assistant's name and the business name, as the widget header shows them. */
export function widgetNames(): { assistant: string; business: string } {
  const config = (typeof window !== "undefined" && (window as any).AlphaRecallChat?.config) || {};
  return {
    assistant: String(config.chatbotName || "").trim(),
    business: String(config.headerTitle || "").trim(),
  };
}

export type { CardCopy };
