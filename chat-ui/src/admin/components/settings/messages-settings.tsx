/**
 * Impostazioni > Messaggi (owner's pick 13, 2026-12-13): the site's saved replies, its tags and the
 * satisfaction question, kept in one place. The manager dialog opened from a conversation stays as
 * the quick way; both draw the same lists from the inbox tools' one store (hooks/use-inbox-tools).
 */
import { useApp } from "@/admin/app-context";
import { SaveNote } from "@/admin/lib/save-note";
import { Button } from "@/components/ui/button";
import { Group, PageHead, Row } from "@/admin/components/shared/kit";
import { useInboxTools } from "@/admin/hooks/use-inbox-tools";
import { InboxToolsUpsell, RepliesManager, TagsManager } from "@/admin/components/conversations/inbox-tools";
import { CsatSettings } from "./csat-settings";
import "./impostazioni.css";

export function MessagesSettingsSection() {
  const { t } = useApp();
  const { state, failed, reload } = useInboxTools();
  return (
    <div className="ars-page ark-split">
      <PageHead title={t("nav.leaves.impostazioni.messaggi")} help={t("messagesSettings.help")} actions={<SaveNote />} />
      {!state ? (
        <Group label={t("inboxPage.replies.title")}>
          {failed ? (
            <Row label={<span role="status">{t("messagesSettings.loadFailed")}</span>}>
              <Button variant="secondary" onClick={() => void reload()}>{t("common.retry")}</Button>
            </Row>
          ) : (
            <Row label={t("messages.loading")} />
          )}
        </Group>
      ) : !state.available ? (
        <InboxToolsUpsell testId="messages-settings-plan-note" />
      ) : (
        <>
          <Group
            label={t("inboxPage.replies.title")}
            help={t("inboxPage.replies.managerHint")}
          >
            <div className="ars-tools-host"><RepliesManager /></div>
          </Group>
          <Group
            label={t("inboxPage.tags.title")}
            help={t("inboxPage.tags.managerHint")}
          >
            <div className="ars-tools-host"><TagsManager /></div>
          </Group>
          <CsatSettings />
        </>
      )}
    </div>
  );
}
