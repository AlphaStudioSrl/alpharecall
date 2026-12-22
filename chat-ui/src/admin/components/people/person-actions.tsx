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
import { ApiRequestError } from "@/admin/lib/rate-limit";
import { isEmail } from "@/admin/lib/validate";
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
  const [emailError, setEmailError] = useState("");
  const [saving, setSaving] = useState(false);
  if (!ids.length) return null;

  const block = (action: "ban" | "unban") => setConfirm({
    title: tf(t, action === "ban" ? "peoplePage.person.blockTitle" : "peoplePage.person.unblockTitle", { name }),
    description: t(action === "ban" ? "peoplePage.person.blockBody" : "peoplePage.person.unblockBody"),
    confirmLabel: t(action === "ban" ? "peoplePage.person.block" : "peoplePage.person.unblock"),
    destructive: action === "ban",
    failed: t(action === "ban" ? "peoplePage.person.blockFailed" : "peoplePage.person.unblockFailed"),
    run: async () => {
      // The API answers 200 also when it could not change a row: those are listed in `failed`.
      const result = await postBulk("/visitors/bulk", { action }, { field: "ids", rows: ids });
      if (result.failed.length) toast.error(t(action === "ban" ? "peoplePage.person.blockFailed" : "peoplePage.person.unblockFailed"));
      else toast.success(t(action === "ban" ? "peoplePage.person.blocked" : "peoplePage.person.unblocked"));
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
    failed: t("inboxPage.errors.erase"),
    run: async () => {
      const result = await postBulk("/gdpr/visitors/bulk-erase", {}, { field: "ids", rows: ids });
      if (result.failed.length) {
        // Some of the data is still stored: say so and keep the person open, read again.
        toast.error(tf(t, "peoplePage.person.eraseFailed", { name }));
        onChanged();
        return;
      }
      toast.success(t("visitors.gdprEraseSuccess"));
      onErased();
    },
  });

  // This dialog corrects, it does not remove: an emptied field is said under it, and there is nothing to save.
  const nameEmptied = !!rectifying && !!person.name && !rectifying.name.trim();
  const emailEmptied = !!rectifying && !!person.email && !rectifying.email.trim();
  const rectifyNote = emailEmptied ? t("peoplePage.person.rectifyEmptied") : emailError;
  const canRectify = !!rectifying && !nameEmptied && !emailEmptied
    && (rectifying.name.trim() !== (person.name ?? "").trim() || rectifying.email.trim() !== (person.email ?? ""));

  const saveRectify = async () => {
    if (!rectifying || !canRectify || saving) return;
    // The name goes to every row of the person; the address only to the row holding the proven one (else the
    // first), and only when it changed: an e-mail is unique per site, so a second row would be refused.
    const email = rectifying.email.trim();
    const changedEmail = email && email !== (person.email ?? "") ? email : undefined;
    if (changedEmail && !isEmail(changedEmail)) {
      setEmailError(t("peoplePage.person.rectifyEmailInvalid"));
      return;
    }
    setSaving(true);
    try {
      const emailRow = person.email_visitor_id ?? ids[0];
      // The row with the address first: when the address is refused, no other row has changed yet.
      for (const id of [...ids].sort((a, b) => Number(b === emailRow) - Number(a === emailRow))) {
        await apiFetch(`/gdpr/visitors/by-id/${encodeURIComponent(String(id))}/rectify`, {
          method: "PATCH",
          body: JSON.stringify({ display_name: rectifying.name.trim() || undefined, email: id === emailRow ? changedEmail : undefined }),
        });
      }
      toast.success(t("visitors.gdprRectifySuccess"));
      setRectifying(null);
      onChanged();
    } catch (err) {
      const refused = changedEmail && err instanceof ApiRequestError ? err.status : 0;
      if (refused === 409) setEmailError(t("peoplePage.person.rectifyEmailTaken"));
      else if (refused === 422) setEmailError(t("peoplePage.person.rectifyEmailInvalid"));
      else toast.error(errorText(err, t("inboxPage.errors.rectify")));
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
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {t("peoplePage.person.unblock")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => block("ban")}>
              <ShieldBan className="h-4 w-4" aria-hidden="true" />
              {t("peoplePage.person.block")}
            </DropdownMenuItem>
          )}
          {/* Export, correct and erase are the site administrator's (the routes refuse anyone else). */}
          {isWpAdmin && (
            <>
              <DropdownMenuItem onClick={() => void exportData()}>
                <FileText className="h-4 w-4" aria-hidden="true" />
                {t("visitors.gdprExport")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { setEmailError(""); setRectifying({ name: person.name ?? "", email: person.email ?? "" }); }}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                {t("visitors.gdprRectify")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={erase}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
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
          <form
            noValidate
            className="grid gap-3"
            id="ar-person-rectify-form"
            onSubmit={(event) => { event.preventDefault(); void saveRectify(); }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="ar-person-rectify-name">{t("peoplePage.person.rectifyName")}</Label>
              <Input id="ar-person-rectify-name" maxLength={255} value={rectifying?.name ?? ""} onChange={(e) => setRectifying((r) => r && { ...r, name: e.target.value })} aria-invalid={nameEmptied || undefined} aria-describedby={nameEmptied ? "ar-person-rectify-name-error" : undefined} />
              {nameEmptied && <p id="ar-person-rectify-name-error" className="ar-field-error" role="alert">{t("peoplePage.person.rectifyEmptied")}</p>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ar-person-rectify-email">{t("peoplePage.person.rectifyEmail")}</Label>
              <Input
                id="ar-person-rectify-email"
                type="email"
                value={rectifying?.email ?? ""}
                onChange={(e) => { const email = e.target.value; setEmailError(""); setRectifying((r) => r && { ...r, email }); }}
                aria-invalid={rectifyNote ? true : undefined}
                aria-describedby={rectifyNote ? "ar-person-rectify-email-error" : undefined}
              />
              {rectifyNote && <p id="ar-person-rectify-email-error" className="ar-field-error" role="alert">{rectifyNote}</p>}
            </div>
          </form>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRectifying(null)}>{t("visitors.gdprCancel")}</Button>
            <Button type="submit" form="ar-person-rectify-form" disabled={saving || !canRectify}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("peoplePage.person.rectifySave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
