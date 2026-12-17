import type { getMeeting } from "@/modules/registry";
import { longDate, MEETING_ITEM_LABELS, weekdayOf, type MeetingItemKindKey } from "@/modules/registry/meeting-rules";
import { Text } from "../_registry/ltr-text";
import { Day } from "../_registry/register-parts";
import { MinutesNo, Time } from "./parts";

type Data = Awaited<ReturnType<typeof getMeeting>>;

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The minutes on paper, as the book's page 38, with room for the two
 * signatures: the secretary's, signed here by closing them, and the leader's,
 * on the paper only (no approval in the system, D120). Nothing is printed for
 * what was not recorded.
 */
export function PrintedMinutes({ data: { place, meeting: m, attendance, letters, items, files } }: { data: Data }) {
  const names = (presence: Data["attendance"][number]["presence"]) =>
    attendance
      .filter((a) => a.presence === presence)
      .map((a) => a.name)
      .join("، ");
  const file = files.some((f) => !f.withdrawnAt);
  return (
    <article className="hidden text-sm leading-7 text-black print:block">
      <header className="mb-5 text-center">
        <p className="mb-3">بسم الله الرحمن الرحيم</p>
        <h1 className="font-display text-xl font-bold">
          محضر جلسة رقم <MinutesNo value={m.number!} />
        </h1>
        <p className="font-semibold">{place.title}</p>
        {m.cancelledAt && <p className="font-semibold">(ملغى)</p>}
        {!m.cancelledAt && m.state === "DRAFT" && <p>(مسودّة)</p>}
        {m.state === "CLOSED" && <p>(لم يكتمل إقفاله)</p>}
      </header>

      <p>
        عُقدت جلسة {place.title} يوم {weekdayOf(m.date)} {m.hijri}، الموافق {longDate(m.date)} م
        {m.startTime && (
          <>
            ، عند الساعة <Time value={m.startTime} />
          </>
        )}
        {m.location && `، في ${m.location}`}
        {m.chair && `، برئاسة ${m.chair}`}.
      </p>
      {attendance.length > 0 && (
        <div className="mt-2">
          <Line label="الحاضرون" value={names("PRESENT")} />
          <Line label="المعتذرون" value={names("EXCUSED")} />
          <Line label="الغائبون بلا عذر" value={names("ABSENT")} />
        </div>
      )}
      {m.guests && <Line label="حضرها أيضًا" value={m.guests} />}
      {m.previousRead && (
        <p className="mt-2">
          تُلي محضر الجلسة السابقة
          {m.previous && (
            <>
              {" "}
              رقم <MinutesNo value={m.previous.number} />
            </>
          )}{" "}
          واعتُمد
          {m.previousRemarks ? (
            <>
              ، مع الملاحظات الآتية: <Text value={m.previousRemarks} />
            </>
          ) : (
            " بلا ملاحظات."
          )}
        </p>
      )}

      {letters.length > 0 && (
        <Part title="الكتب الواردة">
          {letters.map((l) => (
            <li key={l.id}>
              <bdi dir="rtl" className="whitespace-nowrap">
                {l.number}
              </bdi>
              : <Text value={l.subject} />، من {l.party}.
            </li>
          ))}
        </Part>
      )}
      {(["TOPIC", "DECISION", "TASK", "ACTIVITY"] as const).map((kind) => (
        <Lines key={kind} kind={kind} items={items} />
      ))}
      {file && <p className="mt-4">{items.length ? "مع هذا المحضر ملفّ محفوظ في النظام." : "نصّ المحضر في الملفّ المحفوظ في النظام."}</p>}

      {m.endTime && (
        <p className="mt-4">
          اختُتمت الجلسة عند الساعة <Time value={m.endTime} />.
        </p>
      )}

      <footer className="mt-10 grid break-inside-avoid grid-cols-2 gap-8">
        <Signature title="أمين السرّ" signed={m.closedAt && { by: m.closedBy, at: m.closedAt, verb: "أقفله" }} />
        <Signature title="القائد" signed={null} />
      </footer>
    </article>
  );
}

const Line = ({ label, value }: { label: string; value: string }) =>
  value ? (
    <p>
      <span className="font-semibold">{label}:</span> <Text value={value} />
    </p>
  ) : null;

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-4">
    <h2 className="break-after-avoid font-display text-base font-bold">{title}</h2>
    <ol className="list-decimal space-y-1 ps-6">{children}</ol>
  </section>
);

function Lines({ kind, items }: { kind: MeetingItemKindKey; items: Data["items"] }) {
  const lines = items.filter((i) => i.kind === kind);
  if (!lines.length) return null;
  return (
    <Part title={MEETING_ITEM_LABELS[kind]}>
      {lines.map((i) => (
        <li key={i.id} className="break-inside-avoid">
          <span className="whitespace-pre-line">
            <Text value={i.text} />
          </span>
          {(i.assignee || i.location || i.dueDate) && (
            <span>
              {" "}
              ({i.assignee && `${kind === "TASK" ? "المكلَّف" : "ينفّذه"}: ${i.assignee}`}
              {i.location && i.location}
              {i.dueDate && (
                <>
                  {(i.assignee || i.location) && "، "}
                  {kind === "ACTIVITY" ? "" : "حتى "}
                  <Day value={i.dueDate} />
                </>
              )}
              )
            </span>
          )}
        </li>
      ))}
    </Part>
  );
}

function Signature({ title, signed }: { title: string; signed: false | null | { by: string | null; at: Date; verb: string } }) {
  return (
    <div className="text-center">
      <p className="font-semibold">{title}</p>
      {signed ? (
        <p className="text-xs">
          {signed.verb} حساب «{signed.by}» في <bdi dir="ltr">{day(signed.at)}</bdi>
        </p>
      ) : (
        <p className="text-xs">&nbsp;</p>
      )}
      <div className="mx-auto mt-10 w-40 border-t border-black/50" />
    </div>
  );
}
