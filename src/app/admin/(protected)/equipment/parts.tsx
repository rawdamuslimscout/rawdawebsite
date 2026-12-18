import { BORROWER_LABELS, CONDITION_LABELS, LOAN_STATE_LABELS, type BorrowerKindKey, type EquipmentConditionKey } from "@/modules/registry/equipment-rules";
import type { Cents, FundCurrencyKey } from "@/modules/registry/fund-rules";
import { Text } from "../_registry/ltr-text";
import { countLabel } from "../_registry/register-parts";
import { Badge } from "../_registry/ui";
import { Money } from "../funds/parts";

/** Small pieces of the stores' pages (increment 12d). */

const CONDITION_TONES: Record<EquipmentConditionKey, "green" | "purple" | "gray" | "red"> = { EXCELLENT: "green", VERY_GOOD: "purple", GOOD: "gray", POOR: "red" };

export const Condition = ({ value }: { value: EquipmentConditionKey }) => <Badge tone={CONDITION_TONES[value]}>{CONDITION_LABELS[value]}</Badge>;

/** «عضو: … (الرمز)»، «فرقة …»، «من خارج الفوج: …»: the name only, never the member's file (the store's readers may not read it). */
export function Borrower({ borrower: b, short = false }: { borrower: { kind: BorrowerKindKey; name: string; code: string | null }; short?: boolean }) {
  return (
    <span>
      {!short && b.kind !== "PLACE" && <span className="text-brand-ink/60">{BORROWER_LABELS[b.kind]}: </span>}
      <Text value={b.name} />
      {b.code && (
        <span className="text-xs text-brand-ink/55">
          {" "}
          (<bdi dir="ltr">{b.code}</bdi>)
        </span>
      )}
    </span>
  );
}

export function LoanBadge({ state, cancelled }: { state: { out: boolean; overdue: boolean }; cancelled: boolean }) {
  if (cancelled) return <Badge tone="red">{LOAN_STATE_LABELS.cancelled}</Badge>;
  if (state.overdue) return <Badge tone="amber">{LOAN_STATE_LABELS.overdue}</Badge>;
  if (state.out) return <Badge tone="purple">{LOAN_STATE_LABELS.out}</Badge>;
  return <Badge tone="green">{LOAN_STATE_LABELS.returned}</Badge>;
}

/** The value of what a store holds, per currency, where it is known. */
export function StoreValue({ value }: { value: Record<FundCurrencyKey, Cents> }) {
  const shown = (["USD", "LBP"] as const).filter((c) => value[c] > 0);
  if (!shown.length) return <span className="text-brand-ink/55">غير مسجّلة</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {shown.map((c) => (
        <Money key={c} cents={value[c]} currency={c} />
      ))}
    </span>
  );
}

export const day = (d: Date) => d.toISOString().slice(0, 10);

/** «قطعتان»، «5 قطع»، «12 قطعة». */
export const piecesLabel = (n: number) => countLabel(n, "قطعة واحدة", "قطعتان", "قطع", "قطعة");
/** «صنف واحد»، «3 أصناف». */
export const linesLabel = (n: number) => countLabel(n, "صنف واحد", "صنفان", "أصناف", "صنفًا");
