import { useState, type ReactNode } from "react";
import { it as itLocale } from "date-fns/locale/it";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarDays } from "@/components/icons";
import { cn } from "@/lib/utils";
import { getStoredLang } from "@/admin/lib/i18n";

/** "2026-12-25" for a date, by its local day (never toISOString, which shifts to UTC). */
export function dateKey(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function fromKey(key: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

/**
 * A day picker in the dashboard's own style: a button with the day written out ("25 dicembre 2026") and the
 * agenda's calendar in a popover. It replaces the browser's date input, which showed "mm/dd/yyyy" and its own
 * popup on an English browser (visual sweep 2026-12-17).
 */
export function DateField({
  value,
  onChange,
  ariaLabel,
  placeholder,
  id,
  className,
  trigger,
}: {
  /** YYYY-MM-DD, or "" for none. */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  id?: string;
  className?: string;
  /** Drawn in place of the day (e.g. "+ Aggiungi giorno" for a picker that adds). */
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const en = getStoredLang().startsWith("en");
  const selected = fromKey(value);
  const label = selected
    ? new Intl.DateTimeFormat(en ? "en-GB" : "it-IT", { day: "numeric", month: "long", year: "numeric" }).format(selected)
    : placeholder ?? "";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-label={`${ariaLabel}${selected ? `: ${label}` : ""}`}
          className={cn(
            "ar-ui-select ar-date-field inline-flex h-10 items-center gap-2 rounded-md border-0 bg-muted px-3 text-sm text-foreground",
            !selected && !trigger && "text-muted-foreground",
            className
          )}
        >
          {trigger ?? (
            <>
              <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{label}</span>
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(day) => {
            if (!day) return;
            onChange(dateKey(day));
            setOpen(false);
          }}
          locale={en ? undefined : itLocale}
        />
      </PopoverContent>
    </Popover>
  );
}
