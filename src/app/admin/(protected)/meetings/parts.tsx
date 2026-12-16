import { MEETING_STATE_LABELS, type MeetingStateKey } from "@/modules/registry/meeting-rules";
import { Badge } from "../_registry/ui";

/** Small pieces of the minutes' pages (increment 12b2). */

const TONE = { PLANNED: "purple", DRAFT: "gray", CLOSED: "amber", APPROVED: "green" } as const;
export const StateBadge = ({ value, cancelled, returned }: { value: MeetingStateKey; cancelled?: boolean; returned?: boolean }) =>
  cancelled ? <Badge tone="red">{value === "PLANNED" ? "أُلغيت" : "ملغى"}</Badge> : returned ? <Badge tone="amber">أعاده القائد للتصحيح</Badge> : <Badge tone={TONE[value]}>{MEETING_STATE_LABELS[value]}</Badge>;

/** «5/2026», kept on one line. */
export const MinutesNo = ({ value, className = "" }: { value: string; className?: string }) => (
  <bdi dir="ltr" className={`whitespace-nowrap ${className}`}>
    {value}
  </bdi>
);

export const Time = ({ value }: { value: string }) => (
  <bdi dir="ltr" className="whitespace-nowrap">
    {value}
  </bdi>
);
