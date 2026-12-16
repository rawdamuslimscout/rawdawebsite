import { Download, ExternalLink } from "lucide-react";
import { LETTER_DECISION_LABELS, type LetterDecisionKey } from "@/modules/registry/letter-rules";
import { buttonClass } from "../_registry/buttons";
import { Badge } from "../_registry/ui";

/** Small pieces of the letters' pages (increment 12b1). */

/** «7/2026 ص», kept on one line. */
export const LetterNo = ({ value, className = "" }: { value: string; className?: string }) => (
  <bdi dir="rtl" className={`whitespace-nowrap ${className}`}>
    {value}
  </bdi>
);

export const Day = ({ value }: { value: Date }) => (
  <bdi dir="ltr" className="whitespace-nowrap">
    {value.toISOString().slice(0, 10)}
  </bdi>
);

const DECISION_TONE = { APPROVED: "green", REJECTED: "red", NOTED: "gray" } as const;
export const DecisionBadge = ({ value }: { value: LetterDecisionKey | null }) =>
  value ? <Badge tone={DECISION_TONE[value]}>{LETTER_DECISION_LABELS[value]}</Badge> : <Badge tone="amber">ينتظر القرار</Badge>;

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت` : `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;

/** Plain links, never prefetched: each opening is logged. */
export function FileLinks({ id, name }: { id: string; name: string }) {
  const href = `/admin/letters/files/${id}`;
  return (
    <span className="flex flex-wrap gap-2">
      <a href={`${href}?view=1`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")} aria-label={`فتح ${name}`}>
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        فتح
      </a>
      <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")} aria-label={`تنزيل ${name}`}>
        <Download className="h-4 w-4" aria-hidden="true" />
        تنزيل
      </a>
    </span>
  );
}

export function FileName({ name, size }: { name: string; size: number }) {
  return (
    <span className="min-w-0 text-sm text-brand-ink">
      <bdi className="break-all font-semibold">{name}</bdi> <span className="whitespace-nowrap text-xs text-brand-ink/55">{formatSize(size)}</span>
    </span>
  );
}
