import Form from "next/form";
import type { AttendanceStatus } from "@prisma/client";
import { formatRate, type Rates, type StatusCounts } from "@/modules/registry/attendance-stats";
import { ATTENDANCE_STATUS_LABELS, formatDay } from "@/modules/registry/labels";
import { buttonClass } from "./buttons";
import { Badge, Field, inputClass } from "./ui";

/** Pieces of the attendance screens (increments 7a, 7b). Server components. */

export const STATUSES = Object.keys(ATTENDANCE_STATUS_LABELS) as AttendanceStatus[];
export const STATUS_TONE: Record<AttendanceStatus, "green" | "amber" | "red" | "gray"> = { PRESENT: "green", LATE: "amber", ABSENT: "red", EXCUSED: "gray" };

/** How the two rates are read (question 14; D102). */
export const RATES_NOTE =
  "نسبتان (السؤال 14): «دون الأعذار» = الحضور ÷ (الحضور + الغياب دون عذر)، و«العذر غياب» = الحضور ÷ كلّ الأيام المسجّلة. «متأخّر» يُحتسب حضورًا، وكلّ يوم من أيام النشاط مرّة واحدة.";

export const RATE_HEADS = ["دون الأعذار", "العذر غياب"] as const;

export function StatusCountBadges({ counts }: { counts: StatusCounts }) {
  return (
    <div className="flex flex-wrap gap-2">
      {STATUSES.map((s) => (
        <Badge key={s} tone={STATUS_TONE[s]}>
          {ATTENDANCE_STATUS_LABELS[s]}: {counts[s]}
        </Badge>
      ))}
    </div>
  );
}

/** The two rates, large, with the number of days they count. */
export function RatePair({ rates }: { rates: Rates }) {
  return (
    <div className="flex flex-wrap gap-3">
      {(
        [
          [RATE_HEADS[0], rates.withoutExcused],
          [RATE_HEADS[1], rates.withExcused],
        ] as const
      ).map(([label, rate]) => (
        <div key={label} className="min-w-[8rem] rounded-xl bg-brand-cream px-4 py-3">
          <div className="text-xs font-semibold text-brand-ink/55">نسبة الحضور، {label}</div>
          <div className="mt-0.5 font-display text-2xl font-bold text-brand-purple" dir="ltr">
            {formatRate(rate)}
          </div>
        </div>
      ))}
      <div className="min-w-[8rem] rounded-xl bg-brand-cream px-4 py-3">
        <div className="text-xs font-semibold text-brand-ink/55">الأيام المسجّلة</div>
        <div className="mt-0.5 font-display text-2xl font-bold text-brand-ink">{rates.days}</div>
      </div>
    </div>
  );
}

/** A rate in a table cell; a low one (under 50%) stands out. */
export function RateCell({ rate }: { rate: number | null }) {
  return (
    <td className={`whitespace-nowrap px-2 py-2.5 font-semibold ${rate !== null && rate < 0.5 ? "text-red-700" : "text-brand-ink"}`} dir="ltr">
      {formatRate(rate)}
    </td>
  );
}

/** The period of a summary: a plain GET form, so the page can be bookmarked or shared. */
export function PeriodForm({ period, hidden = {} }: { period: { from: Date; to: Date }; hidden?: Record<string, string> }) {
  return (
    <Form action="" className="mb-4 flex flex-wrap items-end gap-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Field label="من">
        <input name="from" type="date" defaultValue={formatDay(period.from)} className={inputClass} />
      </Field>
      <Field label="إلى">
        <input name="to" type="date" defaultValue={formatDay(period.to)} className={inputClass} />
      </Field>
      <button type="submit" className={buttonClass("secondary")}>
        عرض
      </button>
    </Form>
  );
}
