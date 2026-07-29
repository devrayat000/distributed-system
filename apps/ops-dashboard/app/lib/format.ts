/** Shared formatting, so a figure reads the same everywhere it appears. */

const currencyCache = new Map<string, Intl.NumberFormat>();

export function money(value: number | string | null | undefined, currency = "USD") {
  const n = Number(value ?? 0);
  let formatter = currencyCache.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    });
    currencyCache.set(currency, formatter);
  }
  return formatter.format(Number.isFinite(n) ? n : 0);
}

/** Axis labels and tiles, where "$1.2M" beats "$1,240,000.00". */
export function compactMoney(value: number | string | null | undefined, currency = "USD") {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number.isFinite(n) ? n : 0);
}

export function number(value: number | string | null | undefined) {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat().format(Number.isFinite(n) ? n : 0);
}

export function percent(value: number | null | undefined) {
  return `${Math.round(Number(value ?? 0))}%`;
}

export function date(value: string | number | Date | null | undefined) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
}

export function dateTime(value: string | number | Date | null | undefined) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export function relativeTime(value: string | number | Date | null | undefined) {
  if (!value) return "—";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "—";

  const seconds = Math.round((then - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["second", 60],
    ["minute", 60],
    ["hour", 24],
    ["day", 7],
    ["week", 4.35],
    ["month", 12],
    ["year", Number.POSITIVE_INFINITY],
  ];

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  let value_ = seconds;
  for (const [unit, size] of units) {
    if (Math.abs(value_) < size) return rtf.format(Math.round(value_), unit);
    value_ /= size;
  }
  return rtf.format(Math.round(value_), "year");
}

/** "closed_won" -> "Closed won". */
export function humanize(value: string | null | undefined) {
  if (!value) return "—";
  const spaced = value.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function monthLabel(value: string) {
  // "2026-07" from the API's to_char, which has no day component.
  const [year, month] = value.split("-");
  if (!year || !month) return value;
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "2-digit",
  });
}
