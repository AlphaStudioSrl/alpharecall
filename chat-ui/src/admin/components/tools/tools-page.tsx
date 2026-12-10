import { useMemo, useState } from "react";
import { toast } from "sonner";
import { errorText } from "@/admin/lib/api";
import { useView } from "@/admin/lib/nav-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useApp } from "@/admin/app-context";
import { useTools } from "@/admin/hooks/use-tools";
import { DataTable } from "./data-table";
import { formatDate, formatNumber } from "@/admin/lib/format";
import { interpolate } from "@/admin/lib/i18n";
import { Trash2 } from "@/components/icons";
import {
  BulkBar,
  BulkButton,
  SelectAllBanner,
  bulkToast,
  failedKeys,
  selectedText,
  useBulkSelection,
  type BulkSelection,
  bulkProgressText,
} from "@/admin/components/shared/bulk-select";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import type { ToolsTab } from "@/admin/lib/config";
import { getInitialToolsTab } from "@/admin/lib/config";
import {
  appointmentEmail,
  appointmentName,
  appointmentTime,
  leadConsent,
  leadName,
  statusLabel,
} from "@/admin/lib/record-fields";

type Row = Record<string, unknown>;

const TOOLS_TABS: readonly ToolsTab[] = ["appointments", "leads", "escalations", "products"];

function linkedToolsTab(value: string | undefined): ToolsTab | null {
  return TOOLS_TABS.includes(value as ToolsTab) ? (value as ToolsTab) : null;
}

export function ToolsPage() {
  const { t, isAdmin } = useApp();
  // A link with toolsTab (nav.ts routes it here) opens that table; the page is
  // remounted for new parameters, so reading them once is enough.
  const { params } = useView();
  const [activeTab, setActiveTab] = useState<ToolsTab>(() => linkedToolsTab(params.toolsTab) ?? getInitialToolsTab());
  const { appointments, leads, escalations, products, loading, totals, deleteItem, deleteMany } = useTools();
  // A failed delete used to be an unhandled rejection: the row stayed, with no word why.
  const remove = async (type: "appointments" | "leads", id: string) => {
    try {
      await deleteItem(type, id);
    } catch (err) {
      toast.error(errorText(err, t("toast.deleteFailed")));
      throw err;
    }
  };

  /* ----- Bulk delete (shared/bulk-select.tsx, style a): appointments and leads ----- */
  const apptKeys = useMemo(() => appointments.map((r) => String(r.id)), [appointments]);
  const leadKeys = useMemo(() => leads.map((r) => String(r.id)), [leads]);
  const apptSelection = useBulkSelection(apptKeys, totals.appointments ?? apptKeys.length, `appointments|${activeTab}`);
  const leadSelection = useBulkSelection(leadKeys, totals.leads ?? leadKeys.length, `leads|${activeTab}`);
  const bulkTab = activeTab === "appointments" || activeTab === "leads" ? activeTab : null;
  const selection = bulkTab === "leads" ? leadSelection : apptSelection;
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const noun = bulkTab === "leads" ? "bulk.tools.leads" : "bulk.tools.appointments";
  const askBulkDelete = () => {
    if (!bulkTab) return;
    const n = selection.count;
    const ids = selection.selectedKeys;
    const all = selection.allMatching;
    const target = bulkTab;
    const sel = selection;
    setConfirm({
      title: interpolate(t(`${noun}.${n === 1 ? "deleteTitleOne" : "deleteTitle"}`), { n: formatNumber(n) }),
      description: t("bulk.cannotUndo"),
      confirmLabel: t("bulk.delete"),
      failed: t("bulk.failed"),
      run: async () => {
        setBulkBusy(true);
        try {
          const result = await deleteMany(target, ids, all);
          bulkToast(t, result, (count) => interpolate(t(`${noun}.${result.done === 1 ? "deletedOne" : "deleted"}`), { n: count }));
          const failed = failedKeys(result, (f) => String(f.id));
          if (failed.size) sel.selectOnly(failed);
          else sel.clear();
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  // Rows are the raw API records (app/schemas.py); the readers are shared
  // with Registro Attività so both pages show the same values.
  const statusBadge = (v: unknown, fallback: string) => (
    <Badge variant="secondary">{statusLabel(t, String(v || fallback))}</Badge>
  );
  const dateCell = (v: string) => (v ? formatDate(v) : "\u2014");
  const dash = (v: string) => v || "\u2014";

  const appointmentColumns = [
    { key: "name", label: t("labels.name"), render: (_: unknown, row: Row) => dash(appointmentName(row)) },
    { key: "email", label: t("labels.email"), render: (_: unknown, row: Row) => dash(appointmentEmail(row)) },
    { key: "timeslot", label: t("labels.date"), render: (_: unknown, row: Row) => dateCell(appointmentTime(row)) },
    { key: "status", label: t("labels.status"), render: (v: unknown) => statusBadge(v, "scheduled") },
  ];

  const leadColumns = [
    { key: "name", label: t("labels.name"), render: (_: unknown, row: Row) => dash(leadName(row)) },
    { key: "email", label: t("labels.email") },
    {
      key: "consent",
      label: t("labels.consent"),
      render: (_: unknown, row: Row) => (
        <Badge variant={leadConsent(row) ? "default" : "secondary"}>
          {leadConsent(row) ? t("badges.consented") : t("badges.notConsented")}
        </Badge>
      ),
    },
    { key: "created_at", label: t("labels.date"), render: (v: unknown) => dateCell(String(v || "")) },
  ];

  const escalationColumns = [
    { key: "issue", label: t("labels.reason"), render: (v: unknown) => dash(String(v || "")) },
    { key: "status", label: t("labels.status"), render: (v: unknown) => statusBadge(v, "pending") },
    { key: "created_at", label: t("labels.date"), render: (v: unknown) => dateCell(String(v || "")) },
  ];

  const productColumns = [
    { key: "query", label: t("labels.search") },
    { key: "product_name", label: t("labels.product") },
    { key: "source", label: t("labels.source") },
    {
      key: "created_at",
      label: t("labels.date"),
      render: (v: unknown) => (v ? formatDate(String(v)) : "\u2014"),
    },
  ];

  return (
    <Card>
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ToolsTab)}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t("section.toolsTitle")}</CardTitle>
            <TabsList data-tour="tools-tabs">
              <TabsTrigger value="appointments">
                {t("nav.appointments")}
              </TabsTrigger>
              <TabsTrigger value="leads">{t("nav.leads")}</TabsTrigger>
              <TabsTrigger value="escalations">
                {t("nav.escalations")}
              </TabsTrigger>
              <TabsTrigger value="products">{t("nav.products")}</TabsTrigger>
            </TabsList>
          </div>
        </CardHeader>
        <CardContent data-tour="tools-table">
          <TabsContent value="appointments" className="mt-0">
            {isAdmin && <ToolsSelectAll selection={apptSelection} noun="bulk.tools.appointments" />}
            <DataTable
              columns={appointmentColumns}
              data={appointments as Record<string, unknown>[]}
              loading={loading.appointments}
              bonesName="tools-appointments"
              emptyMessage={t("messages.noData")}
              onDelete={(id) => remove("appointments", id)}
              deleteQuestion={t("messages.confirmDeleteAppointment")}
              selection={isAdmin ? apptSelection : undefined}
              rowLabel={(row) => appointmentName(row) || appointmentEmail(row) || `#${String(row.id)}`}
            />
          </TabsContent>
          <TabsContent value="leads" className="mt-0">
            {isAdmin && <ToolsSelectAll selection={leadSelection} noun="bulk.tools.leads" />}
            <DataTable
              columns={leadColumns}
              data={leads as Record<string, unknown>[]}
              loading={loading.leads}
              bonesName="tools-leads"
              emptyMessage={t("messages.noData")}
              onDelete={(id) => remove("leads", id)}
              deleteQuestion={t("messages.confirmDeleteLead")}
              selection={isAdmin ? leadSelection : undefined}
              rowLabel={(row) => leadName(row) || String(row.email || "") || `#${String(row.id)}`}
            />
          </TabsContent>
          <TabsContent value="escalations" className="mt-0">
            <DataTable
              columns={escalationColumns}
              data={escalations as Record<string, unknown>[]}
              loading={loading.escalations}
              bonesName="tools-escalations"
              emptyMessage={t("messages.noData")}
            />
          </TabsContent>
          <TabsContent value="products" className="mt-0">
            <DataTable
              columns={productColumns}
              data={products as Record<string, unknown>[]}
              loading={loading.products}
              bonesName="tools-products"
              emptyMessage={t("messages.noProducts")}
            />
          </TabsContent>
          <BulkBar
            visible={!!bulkTab && selection.count > 0}
            busy={bulkBusy}
            countText={selectedText(t, noun, selection.count)}
            progress={bulkProgressText(t, selection.count)}
            onClear={selection.clear}
            clearLabel={t("bulk.clear")}
            actions={<BulkButton danger disabled={bulkBusy} onClick={askBulkDelete} icon={<Trash2 aria-hidden="true" />} label={t("bulk.delete")} />}
          />
        </CardContent>
      </Tabs>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />
    </Card>
  );
}

/** "Seleziona tutti i 120": the table shows the newest 50, the bar can act on every record. */
function ToolsSelectAll({ selection, noun }: { selection: BulkSelection; noun: string }) {
  const { t } = useApp();
  return (
    <SelectAllBanner
      selection={selection}
      className="mb-3"
      loadedText={interpolate(t(`${noun}.loaded`), { n: formatNumber(selection.loadedCount) })}
      allText={interpolate(t(`${noun}.all`), { n: formatNumber(selection.total) })}
      selectAllLabel={interpolate(t(`${noun}.selectAllN`), { n: formatNumber(selection.total) })}
      clearLabel={t("bulk.clear")}
    />
  );
}
