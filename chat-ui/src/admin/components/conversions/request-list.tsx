/**
 * Richieste as a list: every type in one soft table (mockup richieste A),
 * the improved version of the four tables the page used to have. A row opens
 * the sheet; status and delete stay one click away on the row.
 *
 * With `selection`, a narrow checkbox column comes first (style a of
 * shared/bulk-select.tsx): the bar at the bottom of the page acts on the rows
 * ticked there.
 */
import { memo } from "react";
import { Avatar, IconButton, SoftCell, SoftRow, SoftTable, Status } from "@/admin/components/shared/kit";
import { BULK_COL, CheckCell, CheckHeadCell, type BulkSelection } from "@/admin/components/shared/bulk-select";
import { Skeleton } from "@/components/ui/skeleton";
import { interpolate } from "@/admin/lib/i18n";
import { ChevronDown, Trash2 } from "@/components/icons";
import { KindTag, StatusMenu, stageLabel, stageTone, useSetStatus } from "./parts";
import { ageLabel, type RequestItem } from "./request-model";

type T = (key: string) => string;

export function RequestList({ items, t, busy, onOpen, onSetStatus, onDelete, canDelete, selection }: {
  items: RequestItem[];
  t: T;
  busy: Set<string>;
  onOpen: (item: RequestItem) => void;
  onSetStatus: (item: RequestItem, status: string) => void;
  onDelete: (item: RequestItem) => void;
  canDelete: (item: RequestItem) => boolean;
  selection?: BulkSelection;
}) {
  const { setStatus, cancelDialog } = useSetStatus(onSetStatus, t);
  return (
    <div className="a3-list">
      <SoftTable
        label={t("conversions.board.title")}
        className={selection ? "ar-bulk-table" : undefined}
        columns={selection ? `${BULK_COL} var(--a3-list-cols)` : "var(--a3-list-cols)"}
      >
        <SoftRow head>
          {selection && <CheckHeadCell selection={selection} label={t("bulk.requests.selectAllLoaded")} />}
          <SoftCell head className="a3-list-kind">{t("conversions.type")}</SoftCell>
          <SoftCell head>{t("conversions.board.person")}</SoftCell>
          <SoftCell head className="a3-list-detail-head">{t("conversions.board.detail")}</SoftCell>
          <SoftCell head>{t("labels.status")}</SoftCell>
          <SoftCell head className="a3-list-when">{t("conversions.board.when")}</SoftCell>
          <SoftCell head><span className="sr-only">{t("common.actions")}</span></SoftCell>
        </SoftRow>
        {items.map((item) => (
          <RequestRow
            key={item.key}
            item={item}
            t={t}
            busy={busy.has(item.key)}
            deletable={canDelete(item)}
            onOpen={onOpen}
            onSetStatus={setStatus}
            onDelete={onDelete}
            checkable={!!selection}
            selected={selection ? selection.isSelected(item.key) : false}
            onToggle={selection?.toggle}
          />
        ))}
      </SoftTable>
      {cancelDialog}
    </div>
  );
}

/** The list while it loads, on the table's own columns (narrow pages included). */
export function RequestListSkeleton() {
  return (
    <div className="a3-list" aria-hidden="true">
      <SoftTable label="" className="ar-bulk-table" columns={`${BULK_COL} var(--a3-list-cols)`}>
        <SoftRow head>
          <SoftCell head className="ar-bulk-col"><Skeleton className="size-4" /></SoftCell>
        </SoftRow>
        {Array.from({ length: 8 }, (_, i) => (
          <SoftRow key={i}>
            <SoftCell className="ar-bulk-col"><Skeleton className="size-4" /></SoftCell>
            <SoftCell className="a3-list-kind"><Skeleton className="h-5 w-20" /></SoftCell>
            <div role="cell" className="ark-td ark-who">
              <Skeleton className="size-[26px] shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            </div>
            <SoftCell className="a3-list-detail"><Skeleton className="h-4 w-4/5" /></SoftCell>
            <SoftCell><Skeleton className="h-4 w-20" /></SoftCell>
            <SoftCell className="a3-list-when"><Skeleton className="h-4 w-8" /></SoftCell>
            <SoftCell className="a3-list-actions" />
          </SoftRow>
        ))}
      </SoftTable>
    </div>
  );
}

/** One request. Memoised: a status change renders the row that changed, not the whole list. */
const RequestRow = memo(function RequestRow({
  item, t, busy, deletable, onOpen, onSetStatus, onDelete, checkable, selected, onToggle,
}: {
  item: RequestItem;
  t: T;
  busy: boolean;
  deletable: boolean;
  onOpen: (item: RequestItem) => void;
  onSetStatus: (item: RequestItem, status: string) => void;
  onDelete: (item: RequestItem) => void;
  checkable: boolean;
  selected: boolean;
  onToggle?: (key: string) => void;
}) {
  // The stage (Da gestire, In carico, Fatta), as on the board; a lead keeps its email state and a
  // booking says what Agenda says (Da confermare, Confermato ...).
  const status = stageLabel(item.kind, item.status, t, item.when);
  const label = item.kind === "lead" ? item.email || `#${item.id}` : item.name || item.email || `#${Math.abs(item.id)}`;
  // A handoff names nobody: on a narrow page its subject moves under the person (conversions.css).
  const rowClass = [busy && "a3-row-busy", item.kind === "escalation" && "a3-row-handoff", selected && "ar-bulk-on"].filter(Boolean).join(" ") || undefined;
  return (
    <SoftRow dataKey={item.key} onClick={() => onOpen(item)} className={rowClass}>
      {checkable && (
        <CheckCell
          checked={selected}
          onToggle={() => onToggle?.(item.key)}
          label={interpolate(t("bulk.selectRow"), { name: item.person || label })}
        />
      )}
      <SoftCell className="a3-list-kind"><KindTag kind={item.kind} t={t} /></SoftCell>
      <div role="cell" className="ark-td ark-who">
        {item.person ? <Avatar name={item.person} size="s" /> : <span className="a3-av-none" aria-hidden="true" />}
        <span>
          <b className={item.person ? undefined : "a3-faint"}>{item.person || (item.kind === "feedback" ? t("conversions.anonymous") : t("conversions.board.visitor"))}</b>
          {item.email && item.email !== item.person && <small>{item.email}</small>}
        </span>
      </div>
      <SoftCell className="a3-list-detail">{(item.kind === "escalation" ? item.name : item.detail) || "–"}</SoftCell>
      <SoftCell>
        <span onClick={stopPropagation} onKeyDown={stopPropagation}>
          <StatusMenu
            item={item}
            t={t}
            busy={busy}
            align="start"
            onSet={onSetStatus}
            trigger={
              <button type="button" className="a3-status-btn" aria-label={`${t("conversions.board.changeStatus")}: ${label}, ${status}`}>
                <Status tone={stageTone(item.kind, item.status, item.when)}>{status}</Status>
                <ChevronDown aria-hidden="true" />
              </button>
            }
          />
        </span>
        {item.kind === "lead" && <Status tone={stageTone(item.kind, item.status)}>{status}</Status>}
      </SoftCell>
      <SoftCell className="a3-faint a3-list-when">{ageLabel(item.createdAt, t)}</SoftCell>
      <SoftCell className="a3-list-actions">
        {deletable && (
          <IconButton
            icon={Trash2}
            size="sm"
            label={`${t("conversions.delete")} ${label}`}
            onClick={(e) => { e.stopPropagation(); onDelete(item); }}
            onKeyDown={stopPropagation}
          />
        )}
      </SoftCell>
    </SoftRow>
  );
});

const stopPropagation = (e: { stopPropagation: () => void }) => e.stopPropagation();
