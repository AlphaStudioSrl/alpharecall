import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Plus,
  Sparkles,
  Upload,
  Trash2,
  AlertCircle,
  X,
  HelpCircle,
  Loader2,
  CheckCircle2,
  GripVertical,
  Pencil,
  ArrowLeft,
  MoreHorizontal,
  Globe,
  Check,
  Eye,
  EyeOff,
} from "@/components/icons";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { useNav, useNavIntent, useNavBadge, useView } from "@/admin/lib/nav-context";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { filteredOnly, gapKey as questionKey, useKnowledgeGaps, type KnowledgeGap } from "@/admin/components/assistant/use-knowledge-gaps";
import { gapMeta } from "@/admin/components/assistant/unanswered-questions";
import { faqErrorText } from "./faq-errors";
import { faqCategoryPatch, withFaqCategory } from "./faq-category";
import { useHelpdesk, type HelpdeskItem } from "@/admin/hooks/use-helpdesk";
import { useBackgroundJobs } from "@/admin/hooks/use-background-jobs";
import { InlineSelect } from "@/admin/components/shared/inline-select";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { PageHead, Segmented, SearchField, IconButton, Tag, Toggle, Empty } from "@/admin/components/shared/kit";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { assistantName } from "@/admin/components/assistant/shared";
import { interpolate, named, plural } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import {
  useHelpdeskCategories,
  type HelpdeskCategory,
} from "@/admin/hooks/use-helpdesk-categories";
import { cn } from "@/lib/utils";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bones } from "@/admin/components/shared/bones";
import {
  BulkBar,
  BulkButton,
  HeaderCheck,
  RowCheck,
  bulkError,
  bulkToast,
  selectedText,
  useBulkSelection,
} from "@/admin/components/shared/bulk-select";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";

/** How long a toast keeps its "Annulla": the 4 seconds of a plain one are too few to read it and reach it. */
const UNDO_MS = 10_000;

/* ─── Inline modal (renders INSIDE #alpharecall-admin-app, NOT via Radix portal) ─── */

function InlineModal({
  open,
  onDismiss,
  ariaLabel,
  children,
}: {
  open: boolean;
  /** Escape or a click on the backdrop: with something typed the page asks before closing. */
  onDismiss: () => void;
  ariaLabel: string;
  children: React.ReactNode;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // A text selection dragged out of a field ends in a click on the backdrop: only a press that started there closes.
  const pressedOutside = useRef(false);
  // Read when a key is pressed: a new handler at every keystroke must not run the focus effect again.
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; }, [onDismiss]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const getFocusable = () => dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    const focusFrame = window.requestAnimationFrame(() => {
      // The first field, not the "?" beside the title: focused, it opened its tooltip over the form.
      (dialogRef.current?.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled])") ?? getFocusable()?.[0])?.focus();
    });
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // An open menu or a confirmation over this dialog took it already.
        if (e.defaultPrevented) return;
        e.preventDefault();
        dismissRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handler);
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ background: "var(--ar-scrim)" }}
      onMouseDown={(e) => {
        pressedOutside.current = e.target === overlayRef.current;
        // The field being written keeps the focus.
        if (pressedOutside.current) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === overlayRef.current && pressedOutside.current) onDismiss();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className="relative z-10 max-h-[calc(100vh-32px)] w-full max-w-lg overflow-y-auto rounded-modal bg-panel shadow-float"
      >
        {children}
      </div>
    </div>
  );
}

/** Why the save failed, in the dialog: the page's banner is behind the scrim. */
function FormError({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-group bg-tone-red-soft px-3 py-2.5 text-[length:var(--ar-fs-sm)] text-tone-red">
      {text}
    </p>
  );
}

/* ─── Duplicate questions ─── */

/**
 * A question reduced to what makes it the same question: case, accents,
 * spaces and punctuation do not count ("È possibile pagare?" and "e'
 * possibile  pagare" match).
 */
export function normalizeQuestion(question: string): string {
  return question
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The FAQ that already asks this question, other than the one being edited. */
export function findDuplicateFaq(items: HelpdeskItem[], question: string, exceptId: number | string | null = null): HelpdeskItem | null {
  const key = normalizeQuestion(question);
  if (!key) return null;
  return items.find((item) => item.id !== exceptId && normalizeQuestion(item.question) === key) ?? null;
}

/* ─── One question in the list: a single line, the question only ─── */

function FaqRow({
  item,
  current,
  onPick,
  sortable,
  selected,
  onSelect,
}: {
  item: HelpdeskItem;
  /** The one shown in the right pane. */
  current: boolean;
  onPick: () => void;
  sortable: boolean;
  /** Bulk actions: the row's checkbox. */
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useApp();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: !sortable });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : undefined,
    opacity: isDragging ? 0.5 : 1,
  };
  const isEnabled = item.enabled !== false;
  const isDraft = item.source === "generated";
  const draftId = `as-fq-draft-${item.id}`;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn("as-fq-row ar-bulk-row", current && "as-fq-on", !isEnabled && "as-fq-off", selected && "ar-bulk-on")}
      data-dragging={isDragging || undefined}
    >
      <span className="as-fq-lead">
        {isDraft && <i className="as-fq-dot" aria-hidden="true" />}
        {isDraft && <span id={draftId} className="sr-only">{t("assistant.faq.tabReview")}</span>}
        <RowCheck checked={selected} onToggle={onSelect} label={interpolate(t("bulk.selectRow"), { name: item.question })} />
      </span>
      <button
        type="button"
        className="as-fq-pick"
        aria-current={current ? "true" : undefined}
        aria-describedby={isDraft ? draftId : undefined}
        onClick={onPick}
      >
        {item.question}
      </button>
      {!isEnabled && <Tag tone="mute">{t("assistant.faq.off")}</Tag>}
      {sortable && (
        <button
          type="button"
          className="as-fq-grip"
          aria-label={`${t("assistant.faq.reorder")}: ${item.question}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** What the list holds: a FAQ (a draft or an approved one) or a question nobody answered yet. */
type Entry = { key: string; kind: "faq"; item: HelpdeskItem } | { key: string; kind: "gap"; gap: KnowledgeGap };
const faqKey = (id: number | string) => `faq-${id}`;

/** The page parameters of an "Aggiungi FAQ" link: the question and the knowledge gap it answers. */
export const FAQ_LINK_PARAMS = ["q", "gap"] as const;

/**
 * Ctrl K "Nuova domanda", Prova's "Correggi questa risposta" and "Scrivi
 * risposta" in Statistiche / Domande senza risposta land here.
 *
 * Inside the app they arrive as an intent. The same link opened directly (a
 * reload, a shared or bookmarked URL, a new tab) has only `q` and `gap` in
 * the URL, and used to show just the list (card 092b3547byr8): on mount they
 * open the prefilled dialog too. The dialog takes them off the URL when it
 * closes (FAQ_LINK_PARAMS), so a reload does not open it again.
 */
function FaqIntents({ onAdd }: { onAdd: (question?: string, gapKey?: string) => void }) {
  const { params } = useView();
  const { intent, leaf } = useNav();
  // `gap` comes from Contenuti > Domande senza risposta: saving resolves it.
  useNavIntent("add-faq", () => onAdd(params.q, params.gap));
  const linkChecked = useRef(false);
  useEffect(() => {
    if (linkChecked.current) return;
    linkChecked.current = true;
    // The intent opens it already (useNavIntent above).
    if (intent?.name === "add-faq" && intent.leafId === leaf.id) return;
    if (params.q || params.gap) onAdd(params.q, params.gap);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on mount
  return null;
}

/* ─── Main Page ─── */

type Tab = "review" | "all";
type Filter = number | "all" | "uncategorized";

export function HelpdeskPage() {
  const { t, licenseTier, refreshLicenseTier, settings } = useApp();
  const hasHelpdeskAccess = licenseTier === "business" || licenseTier === "enterprise";
  const name = assistantName(settings, t("assistant.common.fallbackName"));

  // Auto-refresh license on mount when locked: catches stale transient cache
  useEffect(() => {
    if (!hasHelpdeskAccess) {
      refreshLicenseTier();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const {
    items,
    loading,
    error,
    setError,
    add,
    update,
    toggleEnabled,
    remove,
    reorder,
    generate,
    importFromFile,
    bulk,
    reload: reloadItems,
  } = useHelpdesk(hasHelpdeskAccess);
  const { runFaqJob } = useBackgroundJobs();

  const {
    categories,
    loading: catsLoading,
    error: catsError,
    setError: setCatsError,
    add: addCategory,
    update: updateCategory,
    remove: removeCategory,
    load: reloadCategories,
  } = useHelpdeskCategories(hasHelpdeskAccess);

  // FAQ Modal state
  const [modalMode, setModalMode] = useState<"add" | "edit" | null>(null);
  const [editId, setEditId] = useState<number | string | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);
  const [formQ, setFormQ] = useState("");
  const [formA, setFormA] = useState("");
  const [formCategoryId, setFormCategoryId] = useState<string>("");
  // What the form opened with: anything else is text the owner would lose.
  const [formStart, setFormStart] = useState({ q: "", a: "", categoryId: "" });
  const [saving, setSaving] = useState(false);
  const duplicateRef = useRef<HTMLDivElement>(null);
  // The FAQ about to be deleted, waiting for a confirmation.
  const [confirmDelete, setConfirmDelete] = useState<HelpdeskItem | null>(null);

  // Category Modal state
  const [catModalMode, setCatModalMode] = useState<"add" | "edit" | null>(null);
  const [catEditId, setCatEditId] = useState<number | null>(null);
  const [catFormName, setCatFormName] = useState("");
  const [catFormDesc, setCatFormDesc] = useState("");
  const [catFormStart, setCatFormStart] = useState({ name: "", desc: "" });
  const [catSaving, setCatSaving] = useState(false);
  // The open form's last save failed: the hook's error is said in the dialog instead of the page's banner.
  const [saveFailed, setSaveFailed] = useState(false);

  // Other state
  const [generating, setGenerating] = useState(false);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [importing, setImporting] = useState(false);
  const [activeFilter, setActiveFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // The tab the owner chose; until then "Da controllare" while it has something.
  const [tabPick, setTabPick] = useState<Tab | null>(null);
  // The question in the right pane (an Entry key); none means the first of the list.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // A narrow page shows one pane: a picked question takes the list's place.
  const [opened, setOpened] = useState(false);
  const [busyId, setBusyId] = useState<number | string | null>(null);

  // Drag state (dnd-kit)
  const [activeDragId, setActiveDragId] = useState<number | string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const questionInputRef = useRef<HTMLInputElement>(null);
  const catNameInputRef = useRef<HTMLInputElement>(null);

  // Build a map from category id to category for fast lookups
  const categoryMap = useMemo(() => {
    const map = new Map<number, HelpdeskCategory>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  // Count items per category
  const categoryCounts = useMemo(() => {
    const counts = new Map<number, number>();
    let uncategorized = 0;
    items.forEach((item) => {
      if (item.category_id != null) {
        counts.set(item.category_id, (counts.get(item.category_id) || 0) + 1);
      } else {
        uncategorized++;
      }
    });
    return { counts, uncategorized };
  }, [items]);

  // Answers drafted from the site that nobody has reviewed yet.
  const drafts = useMemo(() => items.filter((i) => i.source === "generated"), [items]);
  const { gaps, loading: gapsLoading, available: gapsAvailable, setStatus: setGapStatus } = useKnowledgeGaps(30, hasHelpdeskAccess);
  const { clearParams } = useNav();
  // A question the safety filter refused every time never reached the
  // assistant: an FAQ would not answer it, so it is not proposed here.
  const openGaps = hasHelpdeskAccess && gapsAvailable ? gaps.filter((gap) => !filteredOnly(gap)) : [];
  // The sidebar counts what the "Tutte" tab counts: every FAQ, drafted ones
  // included (card zn0uu3d2vh8t). What is left to review is the other tab.
  useNavBadge("assistente/faq", hasHelpdeskAccess && items.length ? items.length : null);
  // The gap a new FAQ answers; saved FAQs mark it resolved.
  const [pendingGap, setPendingGap] = useState<KnowledgeGap | null>(null);
  // The link named the gap (Statistiche, Domande senza risposta), rather than
  // the gap being looked up from the question (Prova's "Correggi").
  const [gapNamed, setGapNamed] = useState(false);

  const reviewTotal = drafts.length + openGaps.length;
  const tab: Tab = tabPick ?? (reviewTotal > 0 ? "review" : "all");

  // Filter items
  const filteredItems = useMemo(() => {
    let list = tab === "review" ? drafts : items;
    if (activeFilter === "uncategorized") list = list.filter((i) => i.category_id == null);
    else if (activeFilter !== "all") list = list.filter((i) => i.category_id === activeFilter);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((i) => `${i.question}\n${i.answer}`.toLowerCase().includes(q));
    return list;
  }, [items, drafts, tab, activeFilter, query]);
  const searching = query.trim().length > 0;
  // Unanswered questions have no category: a category filter leaves them out.
  const listedGaps = useMemo(() => {
    if (tab !== "review" || activeFilter !== "all") return [];
    const q = query.trim().toLowerCase();
    return q ? openGaps.filter((gap) => gap.question.toLowerCase().includes(q)) : openGaps;
  }, [tab, activeFilter, query, openGaps]);

  // Group filtered items by category_id
  const groupedItems = useMemo(() => {
    const groups: { key: string; categoryId: number | null; categoryName: string; items: HelpdeskItem[] }[] = [];
    const uncategorized: HelpdeskItem[] = [];

    const catMap = new Map<number, HelpdeskItem[]>();
    filteredItems.forEach((item) => {
      if (item.category_id != null) {
        if (!catMap.has(item.category_id)) catMap.set(item.category_id, []);
        catMap.get(item.category_id)!.push(item);
      } else {
        uncategorized.push(item);
      }
    });

    // Sort category groups by position
    const sortedCatIds = Array.from(catMap.keys()).sort((a, b) => {
      const catA = categoryMap.get(a);
      const catB = categoryMap.get(b);
      return (catA?.position ?? 999) - (catB?.position ?? 999);
    });

    sortedCatIds.forEach((catId) => {
      const cat = categoryMap.get(catId);
      groups.push({
        key: String(catId),
        categoryId: catId,
        categoryName: cat?.name || items.find((i) => i.category_id === catId)?.category || `#${catId}`,
        items: catMap.get(catId)!,
      });
    });

    if (uncategorized.length > 0) {
      groups.push({ key: "__uncategorized", categoryId: null, categoryName: t("filters.uncategorized"), items: uncategorized });
    }

    return groups;
  }, [filteredItems, categoryMap, items, t]);

  // The list top to bottom, as the right pane's Precedente / Successiva walk it.
  const entries = useMemo<Entry[]>(
    () => [
      ...groupedItems.flatMap((g) => g.items.map((item) => ({ key: faqKey(item.id), kind: "faq" as const, item }))),
      ...listedGaps.map((gap) => ({ key: `gap-${gap.key}`, kind: "gap" as const, gap })),
    ],
    [groupedItems, listedGaps]
  );
  const currentIndex = Math.max(0, entries.findIndex((e) => e.key === selectedKey));
  const current: Entry | null = entries[currentIndex] ?? null;
  /** Shows a question in the right pane; `open` also brings the pane forward on a narrow page. */
  const pick = (key: string | null, open = true) => {
    setSelectedKey(key);
    setTabPick(tab);
    if (open && key) setOpened(true);
  };
  /** The question to show once this one has left the list: the next, else the one before. */
  const neighbor = (key: string) => {
    const at = entries.findIndex((e) => e.key === key);
    return at < 0 ? selectedKey : entries[at + 1]?.key ?? entries[at - 1]?.key ?? null;
  };

  /* ----- Bulk actions on the list (shared/bulk-select.tsx): drafts are approved or discarded, the rest switched or deleted ----- */
  const visibleFaqKeys = useMemo(() => groupedItems.flatMap((g) => g.items.map((i) => String(i.id))), [groupedItems]);
  const faqSel = useBulkSelection(visibleFaqKeys, filteredItems.length, `${tab}|${activeFilter}|${query.trim()}`);
  const [faqBulkBusy, setFaqBulkBusy] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState<ConfirmRequest | null>(null);
  const [catConfirm, setCatConfirm] = useState<ConfirmRequest | null>(null);
  // Escape or the backdrop on a form with something written in it: asked before it is lost.
  const [discardConfirm, setDiscardConfirm] = useState<ConfirmRequest | null>(null);
  const pickedFaqs = () => (faqSel.allMatching ? filteredItems : filteredItems.filter((i) => faqSel.isSelected(String(i.id))));
  const anyOn = faqSel.allMatching || pickedFaqs().some((i) => i.enabled !== false);
  const anyOff = faqSel.allMatching || pickedFaqs().some((i) => i.enabled === false);
  /** One bulk request, its toast, and the failed rows kept ticked; returns the ids not changed. */
  const runFaqBulk = async (action: "enable" | "disable" | "approve" | "delete", ids: Array<number | string>, doneKey: string) => {
    try {
      const result = await bulk(action, ids);
      bulkToast(t, result, (n) => interpolate(t(`${doneKey}${result.done === 1 ? "One" : ""}`), { n }));
      return result.failed.map((f) => f.id);
    } catch (err) {
      bulkError(t, err);
      return ids;
    }
  };
  const faqBulk = async (action: "enable" | "disable" | "delete" | "approve" | "discard") => {
    const ids = pickedFaqs().map((i) => i.id);
    if (!ids.length) return;
    setFaqBulkBusy(true);
    try {
      const failed = action === "approve" || action === "discard"
        ? await runFaqBulk(action === "approve" ? "approve" : "delete", ids, action === "approve" ? "bulk.drafts.approved" : "bulk.drafts.discarded")
        : await runFaqBulk(action, ids, action === "enable" ? "bulk.faq.enabled" : action === "disable" ? "bulk.faq.disabled" : "bulk.faq.deleted");
      if (failed.length) faqSel.selectOnly(new Set(failed.map(String)));
      else faqSel.clear();
    } finally {
      setFaqBulkBusy(false);
    }
  };
  const askFaqDelete = () => {
    const n = pickedFaqs().length;
    setBulkConfirm({
      title: interpolate(t(n === 1 ? "bulk.faq.deleteTitleOne" : "bulk.faq.deleteTitle"), { n: formatNumber(n) }),
      description: t("bulk.cannotUndo"),
      confirmLabel: t("bulk.delete"),
      failed: t("bulk.failed"),
      run: () => faqBulk("delete"),
    });
  };

  const askDraftDiscard = () => {
    const n = pickedFaqs().length;
    setBulkConfirm({
      title: interpolate(t(n === 1 ? "bulk.drafts.discardTitleOne" : "bulk.drafts.discardTitle"), { n: formatNumber(n) }),
      description: t("bulk.cannotUndo"),
      confirmLabel: t("bulk.drafts.discard"),
      failed: t("bulk.failed"),
      run: () => faqBulk("discard"),
    });
  };

  const flash = (msg: string) => {
    toast.success(msg);
  };

  const handleDismissGap = async (gap: KnowledgeGap) => {
    const next = neighbor(`gap-${gap.key}`);
    try {
      await setGapStatus(gap, "dismissed");
      pick(next, false);
      toast(t("assistant.gaps.dismissed"), {
        duration: UNDO_MS,
        action: { label: t("assistant.faq.undo"), onClick: () => void setGapStatus(gap, "open").catch(() => toast.error(t("assistant.gaps.failed"))) },
      });
    } catch {
      toast.error(t("assistant.gaps.failed"));
    }
  };

  // ── FAQ Modal helpers ──

  const openAddModal = useCallback((question?: string, gapKey?: string) => {
    // Prova's "Correggi questa risposta" sends only the question: if visitors
    // asked it too and it is still open, the FAQ answers that gap, silently
    // (card 092b3547byr8: the "no longer open" notice is for named gaps).
    const key = gapKey || (question ? questionKey(question) : "");
    setPendingGap(
      key
        ? gaps.find((g) => g.key === key) ?? { key, question: question || "", count: 0, first_seen: "", last_seen: "", reasons: {}, conversation_ids: [], helpdesk_entry_id: null }
        : null
    );
    setGapNamed(!!gapKey);
    const start = { q: question || "", a: "", categoryId: typeof activeFilter === "number" ? String(activeFilter) : "" };
    setFormStart(start);
    setFormQ(start.q);
    setFormA(start.a);
    setFormCategoryId(start.categoryId);
    setEditId(null);
    setEditingDraft(false);
    setSaveFailed(false);
    setModalMode("add");
    setTimeout(() => questionInputRef.current?.focus(), 100);
  }, [activeFilter, gaps]);

  const openEditModal = useCallback((item: HelpdeskItem) => {
    const start = { q: item.question, a: item.answer, categoryId: item.category_id != null ? String(item.category_id) : "" };
    setFormStart(start);
    setFormQ(start.q);
    setFormA(start.a);
    setFormCategoryId(start.categoryId);
    setEditId(item.id);
    setEditingDraft(item.source === "generated");
    setSaveFailed(false);
    setModalMode("edit");
    setTimeout(() => questionInputRef.current?.focus(), 100);
  }, []);

  const closeModal = useCallback(() => {
    setDiscardConfirm(null);
    setModalMode(null);
    setEditId(null);
    setPendingGap(null);
    setGapNamed(false);
    // Said in the form already: not again in the page's banner.
    if (saveFailed) setError(null);
    // Saved or dismissed, the link has done its job: a reload shows the list.
    clearParams([...FAQ_LINK_PARAMS]);
  }, [clearParams, saveFailed, setError]);

  /** Escape or the backdrop: closes at once only when nothing was written. */
  const dismissForm = (changed: boolean, close: () => void) => {
    if (!changed) {
      close();
      return;
    }
    setDiscardConfirm({
      title: t("helpdesk.discardTitle"),
      description: t("helpdesk.discardBody"),
      confirmLabel: t("helpdesk.discardConfirm"),
      dismissLabel: t("helpdesk.discardKeep"),
      run: close,
    });
  };
  const formChanged = formQ !== formStart.q || formA !== formStart.a || formCategoryId !== formStart.categoryId;
  const catFormChanged = catFormName !== catFormStart.name || catFormDesc !== catFormStart.desc;

  // A link opened before the questions loaded links a stand-in: once they are
  // here, link the real one.
  useEffect(() => {
    if (!pendingGap) return;
    const known = gaps.find((g) => g.key === pendingGap.key);
    if (known && known !== pendingGap) setPendingGap(known);
  }, [gaps, pendingGap]);
  // The gap the link named is no longer waiting for an answer: answered
  // meanwhile or dismissed. The FAQ is still saved; it just closes no open
  // question. A gap looked up from the question (Prova) says nothing.
  const gapGone = modalMode === "add" && gapNamed && !!pendingGap && gapsLoading === false && gapsAvailable
    && !gaps.some((g) => g.key === pendingGap.key);

  // Another FAQ that already asks the question in the form.
  const duplicate = useMemo(
    () => (modalMode ? findDuplicateFaq(items, formQ, modalMode === "edit" ? editId : null) : null),
    [modalMode, items, formQ, editId]
  );

  const handleSave = async ({ confirmDuplicate = false } = {}) => {
    if (!formQ.trim() || !formA.trim()) return;
    // A question that is already there is saved only when the owner says so.
    if (duplicate && !confirmDuplicate) {
      duplicateRef.current?.focus();
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    const categoryId = formCategoryId ? Number(formCategoryId) : null;
    const categoryName = categoryId ? categoryMap.get(categoryId)?.name : undefined;
    try {
      if (modalMode === "edit" && editId) {
        await update(editId, {
          question: formQ.trim(),
          answer: formA.trim(),
          ...faqCategoryPatch(categoryId, categoryMap),
          // Editing a drafted answer is reviewing it.
          ...(editingDraft ? { source: "reviewed" } : {}),
        });
        flash(t("helpdesk.faqUpdated"));
      } else {
        const created = await add(formQ.trim(), formA.trim(), categoryName || undefined, categoryId);
        flash(t("helpdesk.faqAdded"));
        if (pendingGap && created?.id != null) {
          // The FAQ is saved either way; a failed link only leaves the question
          // open. A gap looked up from Prova's question is linked only if it is
          // an open one, and only a known open gap is worth an error.
          const known = gaps.some((g) => g.key === pendingGap.key);
          if (known || gapNamed) {
            setGapStatus(pendingGap, "resolved", Number(created.id)).catch(() => {
              if (known) toast.error(t("assistant.gaps.failed"));
            });
          }
        }
      }
      closeModal();
    } catch {
      // The hook has the error; the dialog shows it.
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  // ── Category Modal helpers ──

  const openAddCatModal = useCallback(() => {
    setCatFormStart({ name: "", desc: "" });
    setCatFormName("");
    setCatFormDesc("");
    setCatEditId(null);
    setSaveFailed(false);
    setCatModalMode("add");
    setTimeout(() => catNameInputRef.current?.focus(), 100);
  }, []);

  const openEditCatModal = useCallback((cat: HelpdeskCategory) => {
    setCatFormStart({ name: cat.name, desc: cat.description || "" });
    setCatFormName(cat.name);
    setCatFormDesc(cat.description || "");
    setCatEditId(cat.id);
    setSaveFailed(false);
    setCatModalMode("edit");
    setTimeout(() => catNameInputRef.current?.focus(), 100);
  }, []);

  const closeCatModal = useCallback(() => {
    setDiscardConfirm(null);
    setCatModalMode(null);
    setCatEditId(null);
    if (saveFailed) setCatsError(null);
  }, [saveFailed, setCatsError]);

  const handleSaveCat = async () => {
    if (!catFormName.trim()) return;
    setCatSaving(true);
    setSaveFailed(false);
    try {
      if (catModalMode === "edit" && catEditId != null) {
        await updateCategory(catEditId, {
          name: catFormName.trim(),
          // Emptied is a value too: left out, the API keeps the old description.
          description: catFormDesc.trim(),
        });
        flash(t("helpdesk.categoryUpdated"));
      } else {
        await addCategory(catFormName.trim(), catFormDesc.trim() || undefined);
        flash(t("helpdesk.categoryAdded"));
      }
      closeCatModal();
    } catch {
      // The hook has the error; the dialog shows it.
      setSaveFailed(true);
    } finally {
      setCatSaving(false);
    }
  };

  // ── FAQ Actions ──

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      // Run through the app-level jobs context so the "generating FAQ" status
      // shows in the header and survives navigating between sections.
      const created = await runFaqJob(() => generate());
      // Reload categories: the LLM may have created new ones
      await reloadCategories();
      if (created === 0) toast.info(t("helpdesk.faqsNoneNew"));
      else flash(t("helpdesk.faqsGenerated"));
    } catch (err) {
      // The hook records the error but nothing rendered it, so a failed run
      // used to look like a hang until the next page load.
      // The server's message stays in the console (card gxo6eh1izsvo): it is English and names internals.
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      toast.error(timedOut ? t("helpdesk.generateTimeout") : faqErrorText(err, "generate", t));
    } finally {
      setGenerating(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const added = await importFromFile(file);
      flash(t(added ? "helpdesk.importedFrom" : "helpdesk.importedNone").replace("{file}", file.name));
    } catch {
      // error is set in the hook
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleRemove = async (id: number | string) => {
    const next = neighbor(faqKey(id));
    try {
      await remove(id);
      pick(next, false);
    } catch {
      // error is set in the hook
    }
  };

  const handleToggle = async (id: number | string, enabled: boolean) => {
    try {
      await toggleEnabled(id, enabled);
    } catch {
      // error is set in the hook
    }
  };

  const handleApprove = async (item: HelpdeskItem) => {
    setBusyId(item.id);
    // Approved, it leaves "Da controllare": the next one takes its place.
    const next = tab === "review" ? neighbor(faqKey(item.id)) : faqKey(item.id);
    try {
      await update(item.id, { source: "reviewed" });
      toast.success(t("assistant.faq.approved"));
      pick(next, false);
    } catch {
      // error is set in the hook
    } finally {
      setBusyId(null);
    }
  };

  // Discarding deletes the drafted answer; the toast can put it back.
  const handleDiscard = async (item: HelpdeskItem) => {
    const next = neighbor(faqKey(item.id));
    try {
      await remove(item.id, { quiet: true });
      pick(next, false);
      toast(t("assistant.faq.discarded"), {
        duration: UNDO_MS,
        action: {
          label: t("assistant.faq.undo"),
          onClick: () => {
            const categoryName = item.category_id != null ? categoryMap.get(item.category_id)?.name : item.category;
            void add(item.question, item.answer, categoryName || undefined, item.category_id ?? null, item).catch(() => {});
          },
        },
      });
    } catch {
      // error is set in the hook
    }
  };

  const handleCategory = async (item: HelpdeskItem, categoryId: number | null) => {
    if ((item.category_id ?? null) === categoryId) return;
    try {
      await update(item.id, faqCategoryPatch(categoryId, categoryMap));
    } catch {
      // error is set in the hook
    }
  };

  // ── Drag & Drop (dnd-kit) ──

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(event.active.id);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const draggedItem = filteredItems.find((i) => i.id === active.id);
    const targetItem = filteredItems.find((i) => i.id === over.id);
    if (!draggedItem || !targetItem) return;

    const oldIndex = filteredItems.findIndex((i) => i.id === active.id);
    const newIndex = filteredItems.findIndex((i) => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    // Detect cross-category drag: if the target item has a different category, auto-switch
    const draggedCatId = draggedItem.category_id ?? null;
    const targetCatId = targetItem.category_id ?? null;
    const categoryChanged = draggedCatId !== targetCatId;

    let reorderedFiltered = arrayMove(filteredItems, oldIndex, newIndex);

    if (categoryChanged) {
      // Move the FAQ to the target's category first. The new order is saved
      // only once that worked, and with the FAQ already in its new category:
      // a reorder built from the old objects put the old category back.
      const patch = faqCategoryPatch(targetCatId, categoryMap);
      try {
        await update(draggedItem.id, patch);
      } catch {
        return; // the hook shows the error
      }
      reorderedFiltered = reorderedFiltered.map((i) => (i.id === draggedItem.id ? withFaqCategory(i, patch) : i));
      toast.success(t("toast.movedToCategory").replace("{category}", patch.category ?? t("filters.uncategorized")));
    }

    let order = reorderedFiltered;
    if (activeFilter !== "all" || searching) {
      const filteredIds = new Set(reorderedFiltered.map((i) => i.id));
      const result: HelpdeskItem[] = [];
      let filteredIdx = 0;
      for (const item of items) {
        if (filteredIds.has(item.id)) {
          result.push(reorderedFiltered[filteredIdx++]);
        } else {
          result.push(item);
        }
      }
      order = result;
    }
    // Said once it is saved: on a failure the hook puts the old order back and shows the error.
    const saved = (await reorder(order)) as boolean | void;
    if (saved !== false && !categoryChanged) toast.success(t("toast.orderUpdated"));
  };

  const activeDragItem = activeDragId ? filteredItems.find((i) => i.id === activeDragId) : null;
  const formError = saveFailed && modalMode !== null ? error : null;
  const catFormError = saveFailed && catModalMode !== null ? catsError : null;
  const combinedError = (formError ? null : error) || (catFormError ? null : catsError);

  // ── Plan-locked state ──
  if (!hasHelpdeskAccess) {
    return (
      <div className="as-page">
        <PageHead title={t("nav.leaves.assistente.faq")} help={interpolate(t("assistant.faq.subtitle"), { name })} />
        <PlanLock plan="business" text={t("planLock.faq")} testId="faq-plan-lock" refresh />
      </div>
    );
  }

  const categoryOptions = [
    { value: "all", label: t("assistant.faq.allCategories") },
    ...categories.map((c) => ({ value: String(c.id), label: c.name })),
    ...(categoryCounts.uncategorized > 0 ? [{ value: "uncategorized", label: t("filters.uncategorized") }] : []),
  ];
  const activeCategory = typeof activeFilter === "number" ? categoryMap.get(activeFilter) : undefined;
  const sortable = tab === "all" && !searching;
  const showAll = () => {
    setActiveFilter("all");
    setQuery("");
  };

  const detail = () => {
    if (!current) {
      const filtered = searching || activeFilter !== "all";
      return (
        <Empty
          icon={tab === "review" && !filtered ? CheckCircle2 : HelpCircle}
          title={searching ? t("assistant.faq.noMatch") : activeFilter !== "all" ? t("helpdesk.noFaqsInCategory") : tab === "review" ? t("assistant.faq.reviewDone") : t("messages.noData")}
          action={filtered ? (
            <Button variant="ghost" size="sm" onClick={showAll}>
              {t("helpdesk.showAllFaqs")}
            </Button>
          ) : undefined}
        />
      );
    }
    const top = (
      <div className={cn("as-fqp-top", tab !== "review" && "as-fqp-top-bare")}>
        <Button variant="ghost" size="sm" className="as-fqp-back" onClick={() => setOpened(false)}>
          <ArrowLeft className="size-3.5" />
          {t("assistant.faq.backToList")}
        </Button>
        {tab === "review" && (
          <>
            <span className="as-fqp-step as-num">
              {interpolate(t("assistant.faq.step"), { n: formatNumber(currentIndex + 1), m: formatNumber(entries.length) })}
            </span>
            <span className="as-spacer" />
            <Button variant="ghost" size="sm" disabled={currentIndex <= 0} onClick={() => pick(entries[currentIndex - 1].key, false)}>
              {t("assistant.faq.prev")}
            </Button>
            <Button variant="ghost" size="sm" disabled={currentIndex >= entries.length - 1} onClick={() => pick(entries[currentIndex + 1].key, false)}>
              {t("assistant.faq.next")}
            </Button>
          </>
        )}
      </div>
    );
    if (current.kind === "gap") {
      const gap = current.gap;
      return (
        <>
          {top}
          <h2 className="as-fqp-q">{gap.question}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone="warn">{t("assistant.gaps.needsAnswer")}</Tag>
            <span className="as-faint as-small">{gapMeta(t, gap)}</span>
          </div>
          <div className="as-fqp-actions">
            <Button onClick={() => openAddModal(gap.question, gap.key)}>
              <Pencil className="size-4" />
              {t("assistant.faq.writeAnswer")}
            </Button>
            <Button variant="ghost" onClick={() => void handleDismissGap(gap)}>
              {t("assistant.gaps.dismiss")}
            </Button>
          </div>
        </>
      );
    }
    const item = current.item;
    const isDraft = item.source === "generated";
    const isEnabled = item.enabled !== false;
    return (
      <>
        {top}
        <h2 className="as-fqp-q">{item.question}</h2>
        <p className="as-fqp-a">{item.answer}</p>
        <dl className="as-fqp-meta">
          <dt id="as-fq-category">{t("helpdesk.categoryLabel")}</dt>
          <dd>
            <InlineSelect
              ariaLabelledby="as-fq-category"
              className="as-fqp-select"
              value={item.category_id != null ? String(item.category_id) : ""}
              onChange={(value) => void handleCategory(item, value ? Number(value) : null)}
              placeholder={t("helpdesk.noneUncategorized")}
              options={[
                { value: "", label: t("helpdesk.noneUncategorized") },
                ...categories.map((cat) => ({ value: String(cat.id), label: cat.name })),
              ]}
            />
          </dd>
          {isDraft && (
            <>
              <dt>{t("assistant.faq.source")}</dt>
              <dd>
                <span className="as-src"><Globe aria-hidden="true" /><span>{t("assistant.faq.fromSite")}</span></span>
              </dd>
              {/* A prepared answer is live before anyone reviews it. */}
              <dt>{t("assistant.faq.draftState")}</dt>
              <dd>
                <span className="as-src">
                  {isEnabled ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                  <span>{t(isEnabled ? "assistant.faq.draftLive" : "assistant.faq.off")}</span>
                </span>
              </dd>
            </>
          )}
        </dl>
        {isDraft ? (
          <div className="as-fqp-actions">
            <Button onClick={() => void handleApprove(item)} disabled={busyId === item.id}>
              {busyId === item.id ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {t("assistant.faq.approve")}
            </Button>
            <Button variant="secondary" onClick={() => openEditModal(item)}>
              <Pencil className="size-4" />
              {t("common.edit")}
            </Button>
            <Button variant="ghost" onClick={() => void handleDiscard(item)}>
              {t("assistant.faq.discard")}
            </Button>
          </div>
        ) : (
          <div className="as-fqp-actions">
            <label className="as-fqp-switch">
              <Toggle checked={isEnabled} aria-label={item.question} onCheckedChange={(enabled) => void handleToggle(item.id, enabled)} />
              {isEnabled ? t("assistant.faq.onLabel") : t("assistant.faq.offLabel")}
            </label>
            <Button variant="secondary" onClick={() => openEditModal(item)}>
              <Pencil className="size-4" />
              {t("common.edit")}
            </Button>
            <Button variant="ghost" className="text-tone-red" onClick={() => setConfirmDelete(item)} aria-label={`${t("buttons.delete")}: ${item.question}`}>
              <Trash2 className="size-4" />
              {t("buttons.delete")}
            </Button>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="as-page">
      <FaqIntents onAdd={openAddModal} />
      <PageHead
        title={t("nav.leaves.assistente.faq")}
        help={interpolate(t("assistant.faq.subtitle"), { name })}
        actions={
          <div className="flex flex-wrap items-center gap-2" data-testid="helpdesk-actions">
            <Button variant="secondary" onClick={() => setConfirmGenerate(true)} disabled={generating}>
              {generating ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {generating ? t("helpdesk.generating") : t(items.length ? "assistant.faq.prepareMore" : "assistant.faq.prepare")}
            </Button>
            <Button onClick={() => openAddModal()} disabled={saving}>
              <Plus className="size-4" />
              {t("assistant.faq.new")}
            </Button>
          </div>
        }
      />
      <input
        ref={fileRef}
        type="file"
        aria-label={t("buttons.importHelpdesk")}
        accept=".txt,.md"
        className="hidden"
        onChange={handleImport}
      />

      {combinedError && (
        <div role="alert" className="flex max-h-24 items-center gap-2 overflow-y-auto rounded-group bg-tone-red-soft px-4 py-3 text-sm text-tone-red">
          <AlertCircle className="size-4 shrink-0" />
          <span className="flex-1">{combinedError}</span>
          <IconButton
            icon={X}
            size="sm"
            label={t("common.close")}
            onClick={() => {
              setError(null);
              setCatsError(null);
            }}
          />
        </div>
      )}

      <Bones name="helpdesk-list" loading={loading || (catsLoading && categories.length === 0 && items.length === 0)}>
        {items.length === 0 && reviewTotal === 0 ? (
          <div className="as-fqp-blank" data-testid="helpdesk-list">
            <Empty
              icon={HelpCircle}
              title={t("messages.noData")}
              description={interpolate(t("helpdesk.addFaqHint"), { name })}
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button variant="secondary" onClick={() => openAddModal()}>
                    <Plus className="size-4" />
                    {t("helpdesk.addFirstFaq")}
                  </Button>
                  <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={importing}>
                    {importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                    {importing ? t("helpdesk.importing") : t("buttons.importHelpdesk")}
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="as-fqp" data-testid="helpdesk-panes" data-opened={(opened && !!current) || undefined} data-empty={!current || undefined}>
            <section
              className="as-fqp-list ark-on-fill"
              data-testid="helpdesk-list"
              aria-label={t("helpdesk.faqTitle")}
              data-bulk-selecting={faqSel.count > 0 || undefined}
            >
              <div className="as-fqp-tools">
                <Segmented
                  size="sm"
                  value={tab}
                  onValueChange={(value) => {
                    setTabPick(value);
                    setOpened(false);
                  }}
                  aria-label={t("assistant.faq.tabs")}
                  options={[
                    { value: "review", label: t("assistant.faq.tabReview"), count: formatNumber(reviewTotal) },
                    { value: "all", label: t("assistant.faq.tabAll"), count: formatNumber(items.length) },
                  ]}
                />
                <SearchField
                  value={query}
                  onChange={setQuery}
                  placeholder={plural(t, "assistant.faq.searchOne", "assistant.faq.search", items.length)}
                />
                <div className="as-fqp-filter" data-testid="helpdesk-categories">
                  <InlineSelect
                    ariaLabel={t("assistant.faq.categoryFilter")}
                    className="as-fqp-select"
                    value={String(activeFilter)}
                    onChange={(v) => setActiveFilter(v === "all" || v === "uncategorized" ? v : Number(v))}
                    options={categoryOptions}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton icon={MoreHorizontal} label={t("assistant.faq.moreMenu")} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={openAddCatModal}>
                        <Plus className="size-4" />
                        {t("helpdesk.addCategory")}
                      </DropdownMenuItem>
                      {activeCategory && (
                        <DropdownMenuItem onSelect={() => openEditCatModal(activeCategory)}>
                          <Pencil className="size-4" />
                          {t("helpdesk.editCategory")}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem disabled={importing} onSelect={() => fileRef.current?.click()}>
                        <Upload className="size-4" />
                        {t("buttons.importHelpdesk")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {faqSel.count > 0 && (
                <div className="ar-bulk-listhead as-fq-listhead">
                  <HeaderCheck selection={faqSel} label={t("bulk.faq.selectAllLoaded")} />
                  <span>{selectedText(t, tab === "review" ? "bulk.drafts" : "bulk.faq", faqSel.count)}</span>
                </div>
              )}

              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              >
                <SortableContext items={filteredItems.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                  {groupedItems.map((group) => {
                    const cat = group.categoryId != null ? categoryMap.get(group.categoryId) : undefined;
                    const headId = `as-fq-group-${group.key}`;
                    return (
                      <section key={group.key} className="as-fq-group" aria-labelledby={headId}>
                        <div className="as-fq-cat">
                          <h2 id={headId}>{group.categoryName} <em>{group.items.length}</em></h2>
                          {cat && (
                            <IconButton icon={Pencil} size="sm" label={`${t("common.editCategory")}: ${cat.name}`} onClick={() => openEditCatModal(cat)} />
                          )}
                        </div>
                        {group.items.map((item) => (
                          <FaqRow
                            key={item.id}
                            item={item}
                            sortable={sortable}
                            current={current?.key === faqKey(item.id)}
                            onPick={() => pick(faqKey(item.id))}
                            selected={faqSel.isSelected(String(item.id))}
                            onSelect={() => faqSel.toggle(String(item.id))}
                          />
                        ))}
                      </section>
                    );
                  })}
                </SortableContext>

                {/* Drag overlay: a floating copy of the dragged question */}
                <DragOverlay>
                  {activeDragItem && (
                    <div className="as-fq-drag">{activeDragItem.question}</div>
                  )}
                </DragOverlay>
              </DndContext>

              {listedGaps.length > 0 && (
                <section className="as-fq-group" aria-labelledby="as-fq-group-gaps">
                  <div className="as-fq-cat">
                    <h2 id="as-fq-group-gaps">{t("assistant.faq.unanswered")} <em>{listedGaps.length}</em></h2>
                  </div>
                  {listedGaps.map((gap) => {
                    const key = `gap-${gap.key}`;
                    return (
                      <div key={key} className={cn("as-fq-row", current?.key === key && "as-fq-on")}>
                        <span className="as-fq-lead"><i className="as-fq-dot" aria-hidden="true" /></span>
                        <button type="button" className="as-fq-pick" aria-current={current?.key === key ? "true" : undefined} onClick={() => pick(key)}>
                          {gap.question}
                        </button>
                      </div>
                    );
                  })}
                </section>
              )}
            </section>

            <section className="as-fqp-detail" data-testid="helpdesk-detail" aria-label={t("assistant.faq.detail")}>
              {detail()}
            </section>
          </div>
        )}
      </Bones>

      <BulkBar
        visible={faqSel.count > 0}
        busy={faqBulkBusy}
        countText={selectedText(t, tab === "review" ? "bulk.drafts" : "bulk.faq", faqSel.count)}
        onClear={faqSel.clear}
        clearLabel={t("bulk.clear")}
        actions={tab === "review" ? (
          <>
            <BulkButton disabled={faqBulkBusy} onClick={() => void faqBulk("approve")} icon={<Check aria-hidden="true" />} label={t("bulk.drafts.approve")} />
            <BulkButton danger disabled={faqBulkBusy} onClick={askDraftDiscard} icon={<Trash2 aria-hidden="true" />} label={t("bulk.drafts.discard")} />
          </>
        ) : (
          <>
            {anyOff && <BulkButton disabled={faqBulkBusy} onClick={() => void faqBulk("enable")} icon={<Eye aria-hidden="true" />} label={t("bulk.faq.enable")} />}
            {anyOn && <BulkButton disabled={faqBulkBusy} onClick={() => void faqBulk("disable")} icon={<EyeOff aria-hidden="true" />} label={t("bulk.faq.disable")} />}
            <BulkButton danger disabled={faqBulkBusy} onClick={askFaqDelete} icon={<Trash2 aria-hidden="true" />} label={t("bulk.delete")} />
          </>
        )}
      />
      <ConfirmDialog request={bulkConfirm} onClose={() => setBulkConfirm(null)} t={t} />
      <ConfirmDialog request={catConfirm} onClose={() => setCatConfirm(null)} t={t} />
      <ConfirmDialog request={discardConfirm} onClose={() => setDiscardConfirm(null)} t={t} />

      <Dialog open={confirmGenerate} onOpenChange={setConfirmGenerate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("helpdesk.generateConfirmTitle")}</DialogTitle>
            <DialogDescription>{named(t, "helpdesk.generateConfirmBody", assistantName(settings, ""))}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmGenerate(false)}>
              {t("common.cancel") || "Annulla"}
            </Button>
            <Button onClick={() => { setConfirmGenerate(false); void handleGenerate(); }}>
              <Sparkles className="size-4" />
              {t("helpdesk.generateConfirmCta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete !== null} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("assistant.faq.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {named(t, "assistant.faq.deleteBody", assistantName(settings, ""), { question: confirmDelete?.question ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const item = confirmDelete;
                setConfirmDelete(null);
                if (item) void handleRemove(item.id);
              }}
            >
              <Trash2 className="size-4" />
              {t("buttons.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add / Edit FAQ Modal ── */}
      <InlineModal
        open={modalMode !== null}
        onDismiss={() => dismissForm(formChanged, closeModal)}
        ariaLabel={modalMode === "edit" ? t("helpdesk.editFaq") : t("helpdesk.addFaq")}
      >
        <form className="flex flex-col gap-5 p-6" onSubmit={(e) => { e.preventDefault(); void handleSave(); }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <LabelWithHelp help={modalMode === "edit" ? undefined : interpolate(t("helpdesk.addFaqDesc"), { name })} label={t("helpdesk.addFaq")}>
                <h2 className="text-base font-semibold text-ink">
                  {modalMode === "edit" ? t("helpdesk.editFaq") : t("helpdesk.addFaq")}
                </h2>
              </LabelWithHelp>
              {/* Saving a prepared answer approves it: that stays in sight. */}
              {editingDraft && <p className="mt-0.5 text-xs text-ink-2">{t("assistant.faq.editDraftDesc")}</p>}
            </div>
            <IconButton icon={X} label={t("common.close")} onClick={closeModal} type="button" className="-mr-2 -mt-1" />
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ar-faq-question" className="text-xs text-ink-3">
                {t("helpdesk.questionLabel")}
              </Label>
              <Input
                id="ar-faq-question"
                ref={questionInputRef}
                value={formQ}
                onChange={(e) => setFormQ(e.target.value)}
                placeholder={t("helpdesk.questionPlaceholder")}
                className="h-11"
                aria-describedby={[gapGone && "ar-faq-gap-gone", duplicate && "ar-faq-duplicate"].filter(Boolean).join(" ") || undefined}
              />
              {gapGone && (
                <p id="ar-faq-gap-gone" role="status" className="rounded-group bg-tone-info-soft px-3 py-2 text-[length:var(--ar-fs-sm)] text-ink-2">
                  {t("assistant.faq.linkGapGone")}
                </p>
              )}
              {duplicate && (
                <div
                  id="ar-faq-duplicate"
                  ref={duplicateRef}
                  tabIndex={-1}
                  role="status"
                  className="flex flex-col gap-2 rounded-group bg-tone-warn-soft px-3 py-2.5 text-[length:var(--ar-fs-sm)] text-ink-2 outline-none"
                >
                  <p>
                    <b className="text-ink">{t("assistant.faq.duplicateTitle")}</b>{" "}
                    {interpolate(t(modalMode === "edit" ? "assistant.faq.duplicateBodyEdit" : "assistant.faq.duplicateBody"), { question: duplicate.question })}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      if (saveFailed) setError(null);
                      openEditModal(duplicate);
                    }}
                  >
                    <Pencil className="size-3.5" />
                    {t("assistant.faq.openExisting")}
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <LabelWithHelp help={t("helpdesk.answerHint")} label={t("helpdesk.answerLabel")}>
                <Label htmlFor="ar-faq-answer" className="text-xs text-ink-3">
                  {t("helpdesk.answerLabel")}
                </Label>
              </LabelWithHelp>
              <Textarea
                id="ar-faq-answer"
                value={formA}
                onChange={(e) => setFormA(e.target.value)}
                placeholder={t("helpdesk.answerPlaceholder")}
                rows={5}
                className="resize-y leading-relaxed"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <LabelWithHelp help={t("helpdesk.categoryHint")} label={t("helpdesk.categoryLabel")}>
                <Label id="ar-faq-category-label" className="text-xs text-ink-3">
                  {t("helpdesk.categoryLabel")}
                </Label>
              </LabelWithHelp>
              <InlineSelect
                ariaLabelledby="ar-faq-category-label"
                value={formCategoryId}
                onChange={setFormCategoryId}
                placeholder={t("helpdesk.noneUncategorized")}
                options={[
                  { value: "", label: t("helpdesk.noneUncategorized") },
                  ...categories.map((cat) => ({
                    value: String(cat.id),
                    label: cat.name,
                  })),
                ]}
              />
            </div>
          </div>

          <FormError text={formError} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeModal} className="min-h-11">
              {t("common.cancel")}
            </Button>
            <Button
              type={duplicate ? "button" : "submit"}
              disabled={saving || !formQ.trim() || !formA.trim()}
              className="min-h-11 min-w-[100px]"
              onClick={duplicate ? () => void handleSave({ confirmDuplicate: true }) : undefined}
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {modalMode === "edit" ? t("common.saving") : t("common.adding")}
                </>
              ) : duplicate ? (
                <>
                  <CheckCircle2 className="size-4" />
                  {t(modalMode === "edit" ? "assistant.faq.saveAnyway" : "assistant.faq.addAnyway")}
                </>
              ) : modalMode === "edit" ? (
                <>
                  <CheckCircle2 className="size-4" />
                  {editingDraft ? t("assistant.faq.saveAndApprove") : t("common.saveChanges")}
                </>
              ) : (
                <>
                  <Plus className="size-4" />
                  {t("buttons.addHelpdesk")}
                </>
              )}
            </Button>
          </div>
        </form>
      </InlineModal>

      {/* ── Add / Edit Category Modal ── */}
      <InlineModal
        open={catModalMode !== null}
        onDismiss={() => dismissForm(catFormChanged, closeCatModal)}
        ariaLabel={catModalMode === "edit" ? t("helpdesk.editCategory") : t("helpdesk.addCategory")}
      >
        <form className="flex flex-col gap-5 p-6" onSubmit={(e) => { e.preventDefault(); void handleSaveCat(); }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <LabelWithHelp help={catModalMode === "edit" ? undefined : t("helpdesk.addCategoryDesc")} label={t("helpdesk.addCategory")}>
                <h2 className="text-base font-semibold text-ink">
                  {catModalMode === "edit" ? t("helpdesk.editCategory") : t("helpdesk.addCategory")}
                </h2>
              </LabelWithHelp>
            </div>
            <IconButton icon={X} label={t("common.close")} onClick={closeCatModal} type="button" className="-mr-2 -mt-1" />
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ar-category-name" className="text-xs text-ink-3">
                {t("common.name")}
              </Label>
              <Input
                id="ar-category-name"
                ref={catNameInputRef}
                value={catFormName}
                onChange={(e) => setCatFormName(e.target.value)}
                placeholder={t("helpdesk.categoryPlaceholder")}
                className="h-11"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ar-category-description" className="text-xs text-ink-3">
                {t("common.description")}
              </Label>
              <Textarea
                id="ar-category-description"
                value={catFormDesc}
                onChange={(e) => setCatFormDesc(e.target.value)}
                placeholder={t("helpdesk.categoryDescPlaceholder")}
                rows={2}
                className="resize-none"
              />
            </div>
          </div>

          <FormError text={catFormError} />

          <div className="flex justify-end gap-2">
            {catModalMode === "edit" && catEditId != null && (
              <Button type="button" variant="ghost" className="mr-auto min-h-11 text-tone-red" disabled={catSaving}
                aria-label={t("common.deleteCategory")}
                onClick={() => {
                  const id = catEditId;
                  // Asked first, as for a question: the bin was one click from deleting.
                  setCatConfirm({
                    title: interpolate(t("assistant.faq.deleteCategoryTitle"), { name: categoryMap.get(id)?.name ?? catFormName }),
                    description: t("assistant.faq.deleteCategoryBody"),
                    confirmLabel: t("common.deleteCategory"),
                    failed: t("helpdesk.errors.categoryDelete"),
                    run: async () => {
                      try {
                        await removeCategory(id);
                      } catch (error) {
                        // The confirmation says it: not a second time in the page's banner.
                        setCatsError(null);
                        throw error;
                      }
                      if (activeFilter === id) setActiveFilter("all");
                      await reloadItems();
                      flash(t("helpdesk.categoryDeleted"));
                      closeCatModal();
                    },
                  });
                }}>
                <Trash2 className="size-4" />
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={closeCatModal} className="min-h-11">
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={catSaving || !catFormName.trim()}
              className="min-h-11 min-w-[100px]"
            >
              {catSaving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {catModalMode === "edit" ? t("common.saving") : t("common.adding")}
                </>
              ) : catModalMode === "edit" ? (
                <>
                  <CheckCircle2 className="size-4" />
                  {t("common.saveChanges")}
                </>
              ) : (
                <>
                  <Plus className="size-4" />
                  {t("helpdesk.addCategory")}
                </>
              )}
            </Button>
          </div>
        </form>
      </InlineModal>
    </div>
  );
}
