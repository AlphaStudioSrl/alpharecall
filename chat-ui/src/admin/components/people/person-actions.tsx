/**
 * What can be done to a person (all their visitor rows at once): block or
 * unblock, and the data rights the site administrator answers: export,
 * correct, erase. Moved here from the old Contatti card.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useApp } from "@/admin/app-context";
import { apiFetch, errorText } from "@/admin/lib/api";
import { IconButton } from "@/admin/components/shared/kit";
import { postBulk } from "@/admin/components/shared/bulk-select";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { downloadFile } from "@/admin/components/conversions/exports";
import { tf } from "@/admin/components/conversations/inbox-format";
import { FileText, Loader2, MoreHorizontal, Pencil, ShieldBan, ShieldCheck, Trash2 } from "@/components/icons";
import { personLabel, type PersonDetail } from "./people-model";

export function PersonMenu({ detail, onChanged, onErased }: {
  detail: PersonDetail;
  /** Something changed: the person is read again. */
  onChanged: () => void;
  /** The person's data is gone: the page closes them. */
  onErased: () => void;
}) {
  const { t, isWpAdmin } = useApp();
  const { person } = detail;
  const ids = person.visitor_ids;
  const name = personLabel(person, t);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [rectifying, setRectifying] = useState<{ name: string; email: string } | null>(null);
  const [saving, setSaving] = useState(false);
  if (!ids.length) return null;

  const block = (action: "ban" | "unban") => setConfirm({
    title: tf(t, action === "ban" ? "peoplePage.person.blockTitle" : "peoplePage.person.unblockTitle", { name }),
    description: t(action === "ban" ? "peoplePage.person.blockBody" : "peoplePage.person.unblockBody"),
    confirmLabel: t(action === "ban" ? "peoplePage.person.block" : "peoplePage.person.unblock"),
    destructive: action === "ban",
    run: async () => {
      await postBulk("/visitors/bulk", { action }, { field: "ids", rows: ids });
      toast.success(t(action === "ban" ? "peoplePage.person.blocked" : "peoplePage.person.unblocked"));
      onChanged();
    },
  });

  const exportData = async () => {
    try {
      const parts = await Promise.all(ids.map((id) => apiFetch<unknown>(`/gdpr/visitors/by-id/${encodeURIComponent(String(id))}/export`)));
      const body = parts.length === 1 ? parts[0] : { visitors: parts };
      downloadFile(JSON.stringify(body, null, 2), `persona-${person.person_id}-export.json`, "application/json");
      toast.success(t("visitors.gdprExportSuccess"));
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.errors.export")));
    }
  };

  const erase = () => setConfirm({
    title: tf(t, "peoplePage.person.eraseTitle", { name }),
    description: t("visitors.gdprEraseConfirmBody"),
    confirmLabel: t("visitors.gdprEraseConfirm"),
    run: async () => {
      await postBulk("/gdpr/visitors/bulk-erase", {}, { field: "ids", rows: ids });
      toast.success(t("visitors.gdprEraseSuccess"));
      onErased();
    },
  });

  const saveRectify = async () => {
    if (!rectifying) return;
    setSaving(true);
    try {
      // The name goes to every row of the person; the address only to the row holding the proven one (else the
      // first), and only when it changed: an e-mail is unique per site, so a second row would be refused.
      const email = rectifying.email.trim();
      const changedEmail = email && email !== (person.email ?? "") ? email : undefined;
      const emailRow = person.email_visitor_id ?? ids[0];
      for (const id of ids) {
        await apiFetch(`/gdpr/visitors/by-id/${encodeURIComponent(String(id))}/rectify`, {
          method: "PATCH",
          body: JSON.stringify({ display_name: rectifying.name || undefined, email: id === emailRow ? changedEmail : undefined }),
        });
      }
      toast.success(t("visitors.gdprRectifySuccess"));
      setRectifying(null);
      onChanged();
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.errors.rectify")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton icon={MoreHorizontal} label={t("peoplePage.person.actions")} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {person.banned ? (
            <DropdownMenuItem onClick={() => block("unban")}>
              <ShieldCheck className="h-4 w-4 mr-2" aria-hidden="true" />
              {t("peoplePage.person.unblock")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => block("ban")}>
              <ShieldBan className="h-4 w-4 mr-2" aria-hidden="true" />
              {t("peoplePage.person.block")}
            </DropdownMenuItem>
          )}
          {/* Export, correct and erase are the site administrator's (the routes refuse anyone else). */}
          {isWpAdmin && (
            <>
              <DropdownMenuItem onClick={() => void exportData()}>
                <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                {t("visitors.gdprExport")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRectifying({ name: person.name ?? "", email: person.email ?? "" })}>
                <Pencil className="h-4 w-4 mr-2" aria-hidden="true" />
                {t("visitors.gdprRectify")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={erase}>
                <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                {t("visitors.gdprErase")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
      <Dialog open={!!rectifying} onOpenChange={(open) => { if (!open) setRectifying(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("visitors.gdprRectifyTitle")}</DialogTitle>
            <DialogDescription>{tf(t, "peoplePage.person.rectifyBody", { name })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ar-person-rectify-name">{t("peoplePage.person.rectifyName")}</Label>
              <Input id="ar-person-rectify-name" value={rectifying?.name ?? ""} onChange={(e) => setRectifying((r) => r && { ...r, name: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ar-person-rectify-email">{t("peoplePage.person.rectifyEmail")}</Label>
              <Input id="ar-person-rectify-email" type="email" value={rectifying?.email ?? ""} onChange={(e) => setRectifying((r) => r && { ...r, email: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRectifying(null)}>{t("visitors.gdprCancel")}</Button>
            <Button onClick={() => void saveRectify()} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("peoplePage.person.rectifySave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
