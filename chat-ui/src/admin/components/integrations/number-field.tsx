import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

export function clampWhole(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

/**
 * A whole number field that can be emptied while typing: it used to snap an
 * empty field back to 1 or 30 at once, so a value could not be retyped. The
 * number is kept inside its limits when the field is left.
 */
export function NumberField({ id, min, max, step, value, onChange }: { id: string; min: number; max: number; step?: number; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value && current.trim() !== "" ? current : String(value)));
  }, [value]);
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        if (raw.trim() !== "" && Number.isFinite(Number(raw))) onChange(Number(raw));
      }}
      onBlur={() => {
        const next = clampWhole(text.trim() === "" ? Number.NaN : Number(text), min, max, value);
        setText(String(next));
        if (next !== value) onChange(next);
      }}
    />
  );
}
