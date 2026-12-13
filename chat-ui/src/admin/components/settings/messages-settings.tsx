/**
 * Impostazioni > Messaggi (owner's pick 13, 2026-12-13): the site's saved replies, its tags and the
 * satisfaction question, kept in one place. The manager dialog opened from a conversation stays as
 * the quick way; both draw the same lists from the inbox tools' one store (hooks/use-inbox-tools).
 */
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { SaveNote } from "@/admin/lib/save-note";
import { Group, PageHead, Row } from "@/admin/components/shared/kit";
import { useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { InboxToolsUpsell, RepliesManager, TagsManager } from "@/admin/components/conversations/inbox-tools";
import { CsatSettings } from "./csat-settings";
import "./impostazioni.css";

function countLine(t: (key: string) => string, n: number, keys: { none: string; one: string; many: string }): string {
  return n === 0 ? t(keys.none) : n === 1 ? t(keys.one) : interpolate(t(keys.many), { n });
}

export function MessagesSettingsSection() {
  const { t } = useApp();
  const { state } = useInboxTools();
  const replies = state?.saved_replies.length ?? 0;
  const tags = state?.tags.length ?? 0;
  return (
    <div className="ars-page ark-split">
      <PageHead title={t("nav.leaves.impostazioni.messaggi")} help={t("messagesSettings.help")} actions={<SaveNote />} />
      {!state ? (
        <Group label={t("inboxPage.replies.title")}><Row label={t("messages.loading")} /></Group>
      ) : !state.available ? (
        <InboxToolsUpsell testId="messages-settings-plan-note" />
      ) : (
        <>
          <Group
            label={t("inboxPage.replies.title")}
            help={t("inboxPage.replies.managerHint")}
            state={countLine(t, replies, { none: "messagesSettings.repliesStateNone", one: "messagesSettings.repliesStateOne", many: "messagesSettings.repliesState" })}
          >
            <div className="ars-tools-host"><RepliesManager /></div>
          </Group>
          <Group
            label={t("inboxPage.tags.title")}
            help={t("inboxPage.tags.managerHint")}
            state={countLine(t, tags, { none: "messagesSettings.tagsStateNone", one: "messagesSettings.tagsStateOne", many: "messagesSettings.tagsState" })}
          >
            <div className="ars-tools-host"><TagsManager /></div>
          </Group>
          <CsatSettings />
        </>
      )}
    </div>
  );
}
