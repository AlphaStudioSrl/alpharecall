import type { HelpdeskItem } from "@/admin/hooks/use-helpdesk";

export interface FaqCategoryPatch {
  category_id: number | null;
  category: string | null;
}

/**
 * The category fields a FAQ update sends. The API keeps the category name as
 * text next to the id (faq_search filters on it) and only changes the keys it
 * receives, so "no category" must send `category: null`: an omitted key left
 * the old name on the FAQ while its id was cleared.
 */
export function faqCategoryPatch(
  categoryId: number | null,
  names: ReadonlyMap<number, { name: string }>,
): FaqCategoryPatch {
  const name = categoryId != null ? names.get(categoryId)?.name : undefined;
  return { category_id: categoryId, category: name || null };
}

/** The FAQ as it reads once the patch is saved, for lists built before the reply came back. */
export function withFaqCategory(item: HelpdeskItem, patch: FaqCategoryPatch): HelpdeskItem {
  return { ...item, category_id: patch.category_id, category: patch.category ?? undefined };
}
