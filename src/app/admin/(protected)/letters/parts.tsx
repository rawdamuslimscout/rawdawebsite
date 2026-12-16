import { LETTER_DECISION_LABELS, type LetterDecisionKey } from "@/modules/registry/letter-rules";
import { Badge } from "../_registry/ui";

/** Small pieces of the letters' pages (increment 12b1). */

/** «7/2026 ص», kept on one line. */
export const LetterNo = ({ value, className = "" }: { value: string; className?: string }) => (
  <bdi dir="rtl" className={`whitespace-nowrap ${className}`}>
    {value}
  </bdi>
);

const DECISION_TONE = { APPROVED: "green", REJECTED: "red", NOTED: "gray" } as const;
export const DecisionBadge = ({ value }: { value: LetterDecisionKey | null }) =>
  value ? <Badge tone={DECISION_TONE[value]}>{LETTER_DECISION_LABELS[value]}</Badge> : <Badge tone="amber">ينتظر القرار</Badge>;
