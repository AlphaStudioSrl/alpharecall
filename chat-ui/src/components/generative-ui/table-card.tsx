import * as React from "react";
import { cardCopy, cardLocale } from "@/lib/card-copy";
import { formatMoney, formatNumber, formatPercent, moneyDecimals } from "@/lib/number-format";

type Column = {
  key: string;
  label?: string;
  format?: { kind?: string; currency?: string; decimals?: number };
  /** A percent column whose numbers are all within -1..1: fractions (0.25 is 25%), not points. */
  fractions?: boolean;
  /** A money column: the decimals every amount in it is written with (columnMoneyDecimals). */
  moneyDecimals?: number;
};

interface TableCardProps {
  component: {
    id?: string;
    title?: string;
    description?: string;
    columns?: Column[];
    data?: Record<string, unknown>[];
  };
  /** Kept for callers; a table has no per-row action. */
  onSendMessage?: (text: string) => void;
}

const PRICE_LABEL = /prezz|cost|price|tariff|importo|quota|fee|€|eur\b/i;

const VISIBLE_ROWS = 6;
// Up to this many characters a cell is a value, not a sentence: it fits 15em on one line.
const SHORT_CELL = 24;
// A cell that is a number as written: "25 €", "1.450,50", "-3%", "Gratis" in a price column is not.
const NUMERIC_TEXT = /^[-+\u2212]?(?:[€$£]\s?)?\d[\d.,'\s\u00a0\u202f]*(?:\s?(?:%|€|eur|euro|\$|£|chf))?$/i;

function cellText(value: unknown, column?: Column): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map((v) => cellText(v)).filter(Boolean).join(", ");
  if (typeof value === "boolean") return value ? cardCopy().yes : cardCopy().no;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    const kind = column?.format?.kind;
    const locale = cardLocale();
    if (kind === "currency") return formatMoney(value, column?.format?.currency, { locale, maxDecimals: column?.format?.decimals, decimals: column?.moneyDecimals });
    if (kind === "percent") return formatPercent(value, { locale, fraction: !!column?.fractions });
    return formatNumber(value, { locale, maxDecimals: column?.format?.decimals ?? 2 });
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return cellText(record.label ?? record.value ?? record.text ?? "");
  }
  return String(value).trim();
}

/** "pairs": label and value rows (a key/value table); "grid": a real table to compare across. */
export function tableLayout(columns: { key: string }[]): "pairs" | "grid" {
  return columns.length <= 2 ? "pairs" : "grid";
}

/** A column of numbers: right-aligned, tabular figures, never wrapped. */
function numericColumn(column: Column, rows: Record<string, unknown>[]): boolean {
  const kind = column.format?.kind;
  if (kind === "currency" || kind === "percent" || kind === "number") return true;
  const values = rows.map((r) => r[column.key]).filter((v) => v != null && v !== "");
  return values.length > 0 && values.every((v) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && NUMERIC_TEXT.test(v.trim())));
}

/** Which edges of a sideways scroller hide more content (the fade cue on that side). */
function useOverflowEdges(ref: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  const [edges, setEdges] = React.useState({ start: false, end: false });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const max = el.scrollWidth - el.clientWidth;
      const left = Math.abs(el.scrollLeft);
      const next = { start: left > 1, end: max - left > 1 };
      setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return edges;
}

/**
 * One scale per percent column, never per cell: 0.25 and 1 in the same column
 * are 25% and 100%, 5 and 1 are 5% and 1%. Fractions only when every number fits -1..1.
 */
function percentFractions(rows: Record<string, unknown>[], key: string): boolean {
  const numbers = rows.map((r) => r[key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return numbers.length > 0 && numbers.every((v) => Math.abs(v) <= 1);
}

/**
 * One way of writing money per column: when one amount has cents, every amount
 * shows them ("49,50 €" over "25,00 €"); a column of whole amounts drops ",00".
 */
function columnMoneyDecimals(rows: Record<string, unknown>[], column: Column): number {
  const amounts = rows.map((r) => r[column.key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return moneyDecimals(amounts, column.format?.decimals ?? 2);
}

/**
 * Tables Sofia shows with the display tool. A key/value table (two columns)
 * stays a compact list of label and value rows; anything wider is a real
 * table: a header row, the first column pinned while the rest scrolls
 * sideways (with a fade on the side that hides more), numbers right-aligned.
 * Six rows at a time. Product cards come from product data, never from a table.
 */
export function TableCard({ component }: TableCardProps) {
  const copy = cardCopy();
  const [expanded, setExpanded] = React.useState(false);
  const scroller = React.useRef<HTMLDivElement>(null);
  const rows = Array.isArray(component.data) ? component.data.filter((r) => r && typeof r === "object") : [];
  const columns: Column[] = (Array.isArray(component.columns) && component.columns.length
    ? component.columns.filter((c) => c && typeof c.key === "string")
    : Object.keys(rows[0] || {}).filter((k) => k !== "id").map((key) => ({ key, label: key })))
    .map((c) => (c.format?.kind === "percent" ? { ...c, fractions: percentFractions(rows, c.key) }
      : c.format?.kind === "currency" ? { ...c, moneyDecimals: columnMoneyDecimals(rows, c) } : c));
  const layout = tableLayout(columns);
  const shown = expanded ? rows : rows.slice(0, VISIBLE_ROWS);
  const edges = useOverflowEdges(scroller, [layout, shown.length, columns.length]);
  if (!rows.length || !columns.length) return null;

  const heading = component.title || component.description ? (
    <div className="ar-card-heading">
      {component.title ? <h3 className="ar-card-title">{component.title}</h3> : null}
      {component.description ? <p className="ar-card-sub">{component.description}</p> : null}
    </div>
  ) : null;
  const more = rows.length > VISIBLE_ROWS ? (
    <button type="button" className="ar-text-btn" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
      {expanded ? copy.pricesShowLess : copy.pricesShowAll(rows.length)}
    </button>
  ) : null;

  if (layout === "grid") {
    const numeric = new Set(columns.filter((c) => numericColumn(c, rows)).map((c) => c.key));
    const [first, ...rest] = columns;
    return (
      <section className="ar-card ar-table-card ar-table-card--grid" data-slot="data-table">
        {heading}
        <div className="ar-table-wrap" data-more-start={edges.start ? "true" : undefined} data-more-end={edges.end ? "true" : undefined}>
          {/* A keyboard can scroll a region only when it can focus it. */}
          <div ref={scroller} className="ar-table-scroll" role="region" tabIndex={0} aria-label={component.title || copy.tableLabel}>
            <table className="ar-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.key} scope="col" data-numeric={numeric.has(c.key) ? "true" : undefined}>{c.label || c.key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">{cellText(row[first.key], first)}</th>
                    {rest.map((c) => {
                      const text = cellText(row[c.key], c);
                      // A short value ("100 GB", "E-mail e chat") stays on one line: the
                      // table scrolls sideways, and a cell wrapped out of sight would
                      // stretch its whole row. Only a sentence wraps (max-width 15em).
                      return (
                        <td key={c.key} data-numeric={numeric.has(c.key) ? "true" : undefined}
                          data-short={!numeric.has(c.key) && text.length <= SHORT_CELL ? "true" : undefined}>{text}</td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {more}
      </section>
    );
  }

  // Pairs: the name is not always the first column ([Prezzo, Servizio]).
  const nameColumn = pairsNameColumn(columns, rows);
  const valueColumn = columns.find((c) => c !== nameColumn);
  return (
    <section className="ar-card ar-table-card" data-slot="data-table" aria-label={component.title || undefined}>
      {heading}
      <ul className="ar-rows">
        {shown.map((row, i) => (
          <li key={i} className="ar-row">
            <span className="ar-row-label">{cellText(row[nameColumn.key], nameColumn)}</span>
            {valueColumn ? <span className="ar-row-value">{cellText(row[valueColumn.key], valueColumn)}</span> : null}
          </li>
        ))}
      </ul>
      {more}
    </section>
  );
}

/** In a key/value table the label is the column that is not a price or a number. */
function pairsNameColumn(columns: Column[], rows: Record<string, unknown>[]): Column {
  if (columns.length < 2) return columns[0];
  const priced = (c: Column) => PRICE_LABEL.test(`${c.label || ""} ${c.key}`) || numericColumn(c, rows);
  return priced(columns[0]) && !priced(columns[1]) ? columns[1] : columns[0];
}
