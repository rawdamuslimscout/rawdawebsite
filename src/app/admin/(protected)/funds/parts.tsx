import { formatAmount, FUND_CURRENCY_SIGNS, type Cents, type FundCurrencyKey } from "@/modules/registry/fund-rules";

/** Small pieces of the funds' pages (increment 12c1). */

/** «1,234.50 $», kept on one line, left to right; red below zero. */
export const Money = ({ cents, currency, className = "" }: { cents: Cents; currency: FundCurrencyKey; className?: string }) => (
  <span className={`whitespace-nowrap ${cents < 0 ? "text-red-700" : ""} ${className}`}>
    <bdi dir="ltr">{formatAmount(cents, currency)}</bdi> {FUND_CURRENCY_SIGNS[currency]}
  </span>
);

/** A balance per currency, the dollars first; a currency never used shows nothing unless `always`. */
export function Balances({ balance, always = false }: { balance: Record<FundCurrencyKey, Cents>; always?: boolean }) {
  const shown = (["USD", "LBP"] as const).filter((c) => always || balance[c] !== 0);
  if (!shown.length) return <span className="text-brand-ink/55">لا شيء</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {shown.map((c) => (
        <Money key={c} cents={balance[c]} currency={c} />
      ))}
    </span>
  );
}

/** «2026-12»: the address of a month of the book. */
export const monthHref = (base: string, key: string) => `${base}?month=${key}`;

/** The month before and after «2026-12», as keys. */
export function nextMonths(key: string): { previous: string; next: string } {
  const [y, m] = key.split("-").map(Number);
  const at = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
  return { previous: m === 1 ? at(y - 1, 12) : at(y, m - 1), next: m === 12 ? at(y + 1, 1) : at(y, m + 1) };
}
