import ITALIAN from "../../includes/chat-strings-it.json";

interface ChatStrings {
  greeting: string;
  welcomeSubtitle: string;
  inputPlaceholder: string;
  latestMessages: string;
  sendMessage: string;
  stopGenerating: string;
  clearConversation: string;
  closeChat: string;
  muteSounds: string;
  unmuteSounds: string;
  copyMessage: string;
  retryMessage: string;
  messageInput: string;
  errorPrefix: string;
  thinking: string;
  securityCheck: string;
  securityCheckFailed: string;
  thinkingLabel: string;
  doneThinking: string;
  thoughtForSeconds: string;
  thoughtForMinutes: string;
  thoughtForHours: string;
  thoughtForSecondsOne: string;
  thoughtForMinutesOne: string;
  thoughtForHoursOne: string;
  toolStatuses: Record<string, string>;
  preChatTitle: string;
  preChatSubtitle: string;
  nameLabel: string;
  namePlaceholder: string;
  emailLabel: string;
  emailPlaceholder: string;
  notifyOptIn: string;
  marketingOptIn: string;
  startChat: string;
  // GDPR Phase 1 consent strings
  privacyConsentText: string;
  privacyNoticeLinkLabel: string;
  privacyNoticeFooter: string;
  chatConsentLabel: string;
  nameRequired: string;
  emailRequired: string;
  emailInvalid: string;
  consentRequired: string;
  registrationError: string;
  savingConsent: string;
  consentDismissLabel: string;
  consentCardTitle: string;
  consentCardBody: string;
  consentCardSummaryTitle: string;
  consentCardPrivacy: string;
  consentCardAccept: string;
  consentCardDecline: string;
  consentCardAccepted: string;
  consentCardDeclined: string;
  consentCardExpired: string;
  consentCardError: string;
  consentCardRetry: string;
  consentAcceptedMessage: string;
  consentDeclinedMessage: string;
  consentFieldName: string;
  consentFieldEmail: string;
  consentFieldPhone: string;
  // Tool-UI labels
  from: string;
  to: string;
  sortBy: string;
  noDataAvailable: string;
  next: string;
  complete: string;
  step: string;
  // Tab labels + FAQ help center
  chatTab: string;
  // The chat button's words (src/lib/launcher-style.ts)
  launcherPeek: string;
  launcherAskName: string;
  launcherAskUs: string;
  launcherReplyTime: string;
  launcherAskPlaceholder: string;
  faqTab: string;
  faqSearchPlaceholder: string;
  faqClearSearch: string;
  faqEmptyTitle: string;
  faqEmptyDesc: string;
  faqNoResults: string;
  faqAskAbout: string;
  faqGeneralCategory: string;
  faqHomeTitle: string;
  faqTopQuestions: string;
  faqBrowseTopics: string;
  faqBack: string;
  faqAnswerCount: string;
  faqAnswerCountOne: string;
  faqResultsCount: string;
  faqResultsCountOne: string;
  // Misc chrome
  humanReplyLabel: string;
  humanHandlingLabel: string;
  copiedLabel: string;
  dismissLabel: string;
  /** Shop nudges (lib/shop-nudge): the cart in a few words, and the bubble's two replies. */
  nudgeCartTwo: string;
  nudgeCartMore: string;
  nudgeProductReply: string;
  nudgeShippingReply: string;
  // Branded header + welcome state
  onlineStatus: string;
  personaStatus: string;
  // Header: the business's hours and contacts
  hoursOpenUntil: string;
  hoursOpensToday: string;
  hoursOpensTomorrow: string;
  hoursOpensDay: string;
  hoursClosed: string;
  callBusiness: string;
  emailBusiness: string;
  directionsBusiness: string;
  assistantFallbackName: string;
  starterQuestions: string[];
  // Concierge shell
  moreOptions: string;
  welcomeIntro: string;
  welcomeHelp: string;
  aiDisclosure: string;
  aiDisclosureHuman: string;
  privacyShort: string;
  faqAskAssistant: string;
  faqViewLabel: string;
  connectionError: string;
  replyError: string;
  /** The turn ended with no answer at all; {name} is the assistant's name. */
  noReplyError: string;
  rateLimitError: string;
  sourcesLabel: string;
  workingLabel: string;
  rateChat: string;
}

// Defaults are Italian (tenant language). They live in plugin/includes/chat-strings-it.json,
// which PHP reads too: a site whose strings equal these sends none in
// window.AlphaRecallChat.strings (AlphaRecall_Chat::strings_for_page), and another
// language sends only what differs. The defaults are the fallback, so nothing ever
// surfaces in English when a string is left uninjected.
const DEFAULTS: ChatStrings = {
  ...(ITALIAN as Omit<ChatStrings, "assistantFallbackName" | "starterQuestions">),
  // The widget's own fallbacks; PHP never sends these two.
  assistantFallbackName: "Assistente",
  starterQuestions: [
    "Quali servizi offrite?",
    "Vorrei prenotare un appuntamento",
    "Quali sono i vostri orari?",
  ],
};

export function getChatStrings(): ChatStrings {
  const config = (window as any).AlphaRecallChat?.strings || {};
  return { ...DEFAULTS, ...config };
}

export type { ChatStrings };
