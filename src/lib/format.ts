export function sanitizeDecimalInput(raw: string): string {
  if (!raw) return "";
  let val = raw.replace(",", ".");
  val = val.replace(/[^0-9.]/g, "");
  const parts = val.split(".");
  if (parts.length > 2) val = parts[0] + "." + parts.slice(1).join("");
  if (parts.length >= 2) val = parts[0] + "." + parts[1].slice(0, 1);
  return val;
}

export function roundToSingleDecimal(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function formatGrams(value: number): string {
  const rounded = roundToSingleDecimal(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatKcal(value: number): string {
  return String(Math.round(value));
}
