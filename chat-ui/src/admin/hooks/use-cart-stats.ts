import { useEffect, useState } from "react";
import { apiFetch } from "@/admin/lib/api";

/** Products the visitors added to the shop's cart from the chat, counted in this WordPress (class-ar-shop-cart.php). */
export interface CartStats {
  /** The shop and the "Carrello in chat" tool are on. */
  available: boolean;
  added: number;
  /** The most added ones, by name. */
  products: { name: string; count: number }[];
}

export function useCartStats(days: number): CartStats | null {
  const [kept, setKept] = useState<{ days: number; stats: CartStats } | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<CartStats>(`/shop-cart/stats?days=${days}`)
      .then((stats) => { if (alive && stats && typeof stats.added === "number" && Array.isArray(stats.products)) setKept({ days, stats }); })
      .catch(() => { /* Statistiche reads fine without it. */ });
    return () => { alive = false; };
  }, [days]);
  return kept?.days === days ? kept.stats : null;
}
