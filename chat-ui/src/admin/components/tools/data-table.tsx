import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Trash2 } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { useApp } from "@/admin/app-context";
import { Bones } from "@/admin/components/shared/bones";
import { HeaderCheck, RowCheck, type BulkSelection } from "@/admin/components/shared/bulk-select";
import { interpolate } from "@/admin/lib/i18n";
import { cn } from "@/admin/lib/utils";

interface Column {
  key: string;
  label: string;
  render?: (value: unknown, row: Record<string, unknown>) => React.ReactNode;
}

interface DataTableProps {
  columns: Column[];
  data: Record<string, unknown>[];
  loading?: boolean;
  emptyMessage?: string;
  /** Called after the owner confirms; a rejection keeps the row and its confirmation open. */
  onDelete?: (id: string) => void | Promise<void>;
  /** The question next to the confirm button ("Vuoi eliminare questo lead?"). */
  deleteQuestion?: string;
  /** Bone registry key. Distinct per table -- see DataTable's body. */
  bonesName?: string;
  /** Bulk actions: a narrow checkbox column first (style a of shared/bulk-select.tsx). */
  selection?: BulkSelection;
  /** "Seleziona {name}" for a row's checkbox. */
  rowLabel?: (row: Record<string, unknown>) => string;
}

export function DataTable({
  columns,
  data,
  loading,
  emptyMessage,
  onDelete,
  deleteQuestion,
  bonesName,
  selection,
  rowLabel,
}: DataTableProps) {
  const { t } = useApp();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async (id: string) => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(id);
      setConfirming(null);
    } catch {
      // The caller said why; the row stays, so it can be tried again.
    } finally {
      setDeleting(false);
    }
  };

  // Each table has its own columns and row height, so callers pass their own
  // bone name -- one shared name would give every table the same placeholder.
  return (
    <Bones
      name={bonesName ?? "tools-table"}
      loading={Boolean(loading)}
      fallback={
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      }
    >
      {!data.length ? (
        <p className="text-sm text-muted-foreground py-8 text-center">
          {emptyMessage || t("messages.noData")}
        </p>
      ) : (
    <Table>
      <TableHeader>
        <TableRow>
          {selection && (
            <TableHead className="ar-bulk-th">
              <HeaderCheck selection={selection} label={t("bulk.tools.selectAllLoaded")} />
            </TableHead>
          )}
          {columns.map((col) => (
            <TableHead key={col.key}>{col.label}</TableHead>
          ))}
          {onDelete && <TableHead className="w-12"><span className="sr-only">{t("common.actions")}</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((row, idx) => {
          const key = String(row.id ?? idx);
          const selected = !!selection && selection.isSelected(key);
          return (
          <TableRow key={(row.id as string) || idx} className={selection ? cn("ar-bulk-row", selected && "ar-bulk-on") : undefined}>
            {selection && (
              <TableCell className="ar-bulk-td">
                <RowCheck
                  checked={selected}
                  onToggle={() => selection.toggle(key)}
                  label={interpolate(t("bulk.selectRow"), { name: rowLabel ? rowLabel(row) : key })}
                />
              </TableCell>
            )}
            {columns.map((col) => (
              <TableCell key={col.key}>
                {col.render
                  ? col.render(row[col.key], row)
                  : String(row[col.key] ?? "-")}
              </TableCell>
            ))}
            {onDelete && (
              <TableCell>
                {confirming !== null && confirming === String(row.id) ? (
                  // A delete is permanent (a lead is personal data): one
                  // click only asks, the second one deletes.
                  <div className="flex items-center justify-end gap-1" role="group" aria-label={deleteQuestion || t("buttons.delete")}>
                    {deleteQuestion && <span className="text-xs text-muted-foreground whitespace-nowrap">{deleteQuestion}</span>}
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={deleting}
                      onClick={() => void confirmDelete(String(row.id))}
                    >
                      {t("buttons.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setConfirming(null)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setConfirming(String(row.id))}
                    aria-label={t("buttons.delete")}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </TableCell>
            )}
          </TableRow>
          );
        })}
      </TableBody>
    </Table>
      )}
    </Bones>
  );
}
