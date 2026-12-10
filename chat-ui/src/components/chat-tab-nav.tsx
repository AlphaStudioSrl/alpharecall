import { BookOpenIcon, MessageCircleIcon } from "@/components/icons";
import { activeTabStyle } from "@/lib/active-tab-color";

/** Chat | Domande: a quiet segmented control, the FAQ is the chat's second tab. */
export function ChatTabNav({ activeTab, onChange, chatLabel, faqLabel }: {
  activeTab: "chat" | "faq";
  onChange: (tab: "chat" | "faq") => void;
  chatLabel: string;
  faqLabel: string;
}) {
  return (
    <div className="ar-chat-tabs" role="group">
      {(["chat", "faq"] as const).map((tab) => {
        const selected = activeTab === tab;
        const Icon = tab === "chat" ? MessageCircleIcon : BookOpenIcon;
        const label = tab === "chat" ? chatLabel : faqLabel;
        return (
          <button key={tab} type="button" aria-pressed={selected} onClick={() => onChange(tab)}
            className="ar-chat-tab" style={selected ? activeTabStyle : undefined}>
            <Icon aria-hidden="true" className="ar-chat-tab-icon" />
            {/* data-label: the stylesheet reserves the selected weight's width, so neither tab moves when the other is picked. */}
            <span className="ar-chat-tab-label" data-label={label}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
