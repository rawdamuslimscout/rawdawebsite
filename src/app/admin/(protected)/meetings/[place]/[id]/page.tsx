import { requireActor } from "@/lib/session";
import { getMeeting } from "@/modules/registry";
import { formatDateTime } from "@/modules/registry/labels";
import { MEETING_PRESENCE_LABELS, MEETING_PRESENCES, weekdayOf } from "@/modules/registry/meeting-rules";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { AddFiles } from "../../../_registry/register-files";
import { Day, FileLinks, FileName } from "../../../_registry/register-parts";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section } from "../../../_registry/ui";
import PrintButton from "../../../reports/PrintButton";
import {
  approveMinutesAction,
  cancelMeetingAction,
  closeMinutesAction,
  finishMeetingFileAction,
  reopenMinutesAction,
  saveAttendanceAction,
  saveLettersAction,
  startMeetingFileAction,
  startMinutesAction,
  updateMeetingAction,
  withdrawMeetingFileAction,
} from "../../actions";
import { Items } from "../../items";
import { AttendanceFields, CopyInvitation, FirstNumber, HeadingFields, MINUTES_FILE_HINT, PreviousFields } from "../../meeting-forms";
import { MinutesNo, StateBadge, Time } from "../../parts";
import { PrintedMinutes } from "../../printed";

export const dynamic = "force-dynamic";

type Data = Awaited<ReturnType<typeof getMeeting>>;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const link = "font-semibold text-brand-turquoise-dark hover:underline";

/**
 * One meeting (increment 12b2). Planned: the invitation. Held: its minutes,
 * written here, uploaded as a file, or both; then closed by the secretary,
 * approved by the leader, and followed up.
 */
export default async function MeetingPage({ params }: { params: Promise<{ place: string; id: string }> }) {
  const actor = await requireActor();
  const { place: key, id } = await params;
  const data = await load(() => getMeeting(actor, key, id));
  const { place, meeting: m, can, shown } = data;
  const planned = m.state === "PLANNED";
  const printable = shown && !planned;

  return (
    <div className="max-w-4xl">
      <div className="print:hidden">
        <PageHeader
          title={m.number ? `محضر جلسة رقم ${m.number}` : "جلسة مقبلة"}
          back={{ href: `/admin/meetings/${place.key}${planned ? "" : `?year=${m.numbers.year}`}`, label: place.title }}
          subtitle={
            <span className="flex flex-wrap items-center gap-2">
              <span className={`text-base font-semibold text-brand-ink ${m.cancelledAt ? "line-through" : ""}`}>
                {weekdayOf(m.date)} <Day value={m.date} />
              </span>
              <StateBadge value={m.state} cancelled={!!m.cancelledAt} returned={!!m.returned} />
            </span>
          }
        >
          {printable && <PrintButton />}
        </PageHeader>

        <datalist id="body-names">
          {data.body.map((b) => (
            <option key={b.memberId} value={b.name} />
          ))}
        </datalist>

        <Notices data={data} />
        <Heading data={data} />
        {planned ? (
          <Planned data={data} />
        ) : shown ? (
          <>
            <Files data={data} />
            <Attendance data={data} />
            <Letters data={data} />
            <Items data={data} kinds={["TOPIC", "DECISION", "TASK", "ACTIVITY"]} />
            {can.close && <Closing data={data} />}
          </>
        ) : null}
      </div>
      {printable && <PrintedMinutes data={data} />}
    </div>
  );
}

// ================================================================== where it stands

function Notices({ data: { place, meeting: m, can, shown } }: { data: Data }) {
  const box = "mb-5 rounded-xl px-4 py-3 text-sm leading-6";
  if (m.cancelledAt)
    return (
      <p className={`${box} bg-red-50 text-red-900`}>
        ألغاها حساب «{m.cancelledBy}» في {formatDateTime(m.cancelledAt)}. السبب: <Text value={m.cancelReason} />
        {m.number && <span className="block text-xs text-red-900/75">يبقى المحضر برقمه، ولا يُعطى رقمه لمحضر آخر.</span>}
      </p>
    );
  if (!shown) return <p className={`${box} bg-brand-purple-tint text-brand-ink`}>يكتب أمين السرّ هذا المحضر الآن. يظهر ما فيه بعد إقفاله.</p>;
  if (m.returned)
    return (
      <div className={`${box} bg-amber-50 text-amber-900`}>
        <p>
          أعاده حساب «{m.returned.by}» في {formatDateTime(m.returned.at)} للتصحيح:
        </p>
        <p className="mt-1 whitespace-pre-line font-semibold">
          <Text value={m.returned.note} />
        </p>
      </div>
    );
  if (m.state === "APPROVED")
    return (
      <p className={`${box} bg-emerald-50 text-emerald-900`}>
        أقفله حساب «{m.closedBy}» في {formatDateTime(m.closedAt)}، واعتمده حساب «{m.approvedBy}» في {formatDateTime(m.approvedAt)}.
        <span className="block text-xs text-emerald-900/75">لا يتغيّر فيه شيء بعد اعتماده. التصحيح يُكتب في محضر الجلسة التالية.</span>
      </p>
    );
  if (m.state !== "CLOSED") return null;
  return (
    <div className={`${box} bg-amber-50 text-amber-900`}>
      <p>
        أقفله حساب «{m.closedBy}» في {formatDateTime(m.closedAt)}. {can.approve ? "اقرأه، ثمّ اعتمده أو أعِده للتصحيح." : "ينتظر اعتماد القائد."}
      </p>
      {(can.approve || can.reopen) && (
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {can.approve && (
            <ActionForm
              action={approveMinutesAction.bind(null, place.key, m.id, m.closedAt!.toISOString())}
              submitLabel="اعتماد المحضر"
              success="اعتُمد المحضر."
              confirm="بعد الاعتماد لا يتغيّر في المحضر شيء. هل تعتمده؟"
            />
          )}
          {can.approve && (
            <Disclosure label="إعادته للتصحيح">
              <ActionForm action={reopenMinutesAction.bind(null, place.key, m.id)} submitLabel="إعادة إلى أمين السرّ" success="أُعيد المحضر إلى أمين السرّ.">
                <Field label="ما الذي يُصحَّح؟">
                  <textarea name="note" required rows={3} maxLength={1000} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          )}
          {can.reopen && (
            <ActionForm action={reopenMinutesAction.bind(null, place.key, m.id)} submitLabel="إعادة فتحه للتعديل" variant="secondary" success="فُتح المحضر للتعديل. أقفله من جديد حين تنتهي." />
          )}
        </div>
      )}
    </div>
  );
}

// ========================================================================= heading

function Heading({ data }: { data: Data }) {
  const { place, meeting: m, can, shown } = data;
  const planned = m.state === "PLANNED";
  const edit = updateMeetingAction.bind(null, place.key, m.id);
  return (
    <Section title="الجلسة">
      <Facts
        items={[
          { label: "التاريخ الهجري", value: m.hijri },
          { label: "المكان", value: m.location && <Text value={m.location} /> },
          { label: planned ? "الساعة" : "افتُتحت الساعة", value: m.startTime && <Time value={m.startTime} /> },
          ...(planned || !shown
            ? []
            : [
                { label: "اختُتمت الساعة", value: m.endTime && <Time value={m.endTime} /> },
                { label: "رئيس الجلسة", value: m.chair },
                { label: "حضرها أيضًا", value: m.guests && <Text value={m.guests} /> },
                // A reminder while the minutes are written; after that, what was not recorded is not said.
                ...(m.previousRead || (m.previous && m.state === "DRAFT") ? [{ label: "محضر الجلسة السابقة", value: <Previous data={data} /> }] : []),
              ]),
        ]}
      />
      <p className="mt-4 text-xs leading-5 text-brand-ink/55">
        سجّلها حساب «{m.createdBy}» في {formatDateTime(m.createdAt)}
        {/* Closed or approved, who did that and when is said above. */}
        {m.updatedAt && (m.state === "PLANNED" || m.state === "DRAFT") && `، وآخر تغيير من حساب «${m.updatedBy}» في ${formatDateTime(m.updatedAt)}`}.
      </p>
      {can.edit && (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <Disclosure label={planned ? "تعديل الموعد" : "تعديل بيانات الجلسة"}>
            <ActionForm action={edit} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
              <FieldGrid>
                <Field label="تاريخ الجلسة" hint={planned ? undefined : `يبقى في سنة ${m.numbers.year}، لأنّ رقم المحضر منها.`}>
                  <input type="date" name="date" required defaultValue={iso(m.date)} {...(planned ? {} : { max: iso(data.today) })} className={inputClass} />
                </Field>
                <Field label="التاريخ الهجري" hint="يُحسب وحده. صحّحه بيوم إن اختلفت رؤية الهلال.">
                  <select name="hijriOffset" defaultValue={m.hijriOffset} className={inputClass}>
                    {m.hijriChoices.map((c) => (
                      <option key={c.offset} value={c.offset}>
                        {c.label}
                        {c.offset === 0 && " (كما حُسب)"}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="المكان">
                  <input name="location" maxLength={200} defaultValue={m.location} className={inputClass} />
                </Field>
                <Field label={planned ? "الساعة" : "افتُتحت الساعة"}>
                  <input type="time" name="startTime" defaultValue={m.startTime} className={inputClass} />
                </Field>
                {!planned && (
                  <>
                    <Field label="اختُتمت الساعة">
                      <input type="time" name="endTime" defaultValue={m.endTime} className={inputClass} />
                    </Field>
                    <Field label="رئيس الجلسة">
                      <input name="chair" maxLength={200} defaultValue={m.chair} list="body-names" className={inputClass} />
                    </Field>
                  </>
                )}
              </FieldGrid>
              {!planned && (
                <>
                  <input type="hidden" name="minutes" value="1" />
                  <Field label="حضرها أيضًا (اختياري)" hint="من حضر من غير أعضاء المجلس.">
                    <input name="guests" maxLength={1000} defaultValue={m.guests} className={inputClass} />
                  </Field>
                  <PreviousFields number={m.previous?.number ?? null} read={m.previousRead} remarks={m.previousRemarks} />
                </>
              )}
              {can.renumber && <FirstNumber year={m.numbers.year} number={m.numbers.number!} />}
            </ActionForm>
          </Disclosure>
          {can.cancel && (
            <Disclosure label={planned ? "إلغاء الجلسة" : "إلغاء المحضر"} variant="danger">
              <ActionForm
                action={cancelMeetingAction.bind(null, place.key, m.id)}
                submitLabel="تأكيد الإلغاء"
                variant="danger"
                success={planned ? "أُلغيت الجلسة." : "أُلغي المحضر، وبقي برقمه."}
              >
                <p className="text-sm leading-6 text-brand-ink/75">
                  {planned ? "لجلسة لن تُعقد. أخبِر المدعوّين بنفسك: لا يرسل النظام شيئًا." : "لمحضر سُجّل خطأً. يبقى مشطوبًا برقمه، ولا يُحذف شيء."}
                </p>
                <Field label="السبب">
                  <input name="reason" required maxLength={500} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          )}
        </div>
      )}
    </Section>
  );
}

function Previous({ data: { place, meeting: m } }: { data: Data }) {
  if (!m.previousRead) return "لم يُسجَّل أنّه تُلي";
  return (
    <span className="leading-6">
      {m.previous ? (
        <>
          تُلي محضر{" "}
          <a href={`/admin/meetings/${place.key}/${m.previous.id}`} className={link}>
            <MinutesNo value={m.previous.number} />
          </a>{" "}
          واعتُمد
        </>
      ) : (
        "تُلي واعتُمد"
      )}
      {m.previousRemarks ? (
        <>
          ، وعليه: <Text value={m.previousRemarks} />
        </>
      ) : (
        "، بلا ملاحظات"
      )}
    </span>
  );
}

// ================================================================== before the meeting

function Planned({ data }: { data: Data }) {
  const { place, meeting: m, body, invitation, can, next, defaultChair, today } = data;
  return (
    <>
      <Items data={data} kinds={["TOPIC"]} />
      {invitation && (
        <Section title="الدعوة" description="نصّها ولائحة المدعوّين: أصحاب المهامّ وأعضاء المجلس في يوم الجلسة.">
          {body.length === 0 && <p className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">لم يُكلَّف أحد بمهمّة هنا بعد، فلا أسماء في لائحة المدعوّين.</p>}
          {/* The text follows what is saved: the form starts again when it changes. */}
          <CopyInvitation key={invitation} text={invitation} />
        </Section>
      )}
      {can.start && (
        <Section title="بعد الجلسة" description="حين تُعقد الجلسة، افتح محضرها لتكتبه أو ترفعه. يأخذ عندها رقمه.">
          <Disclosure label="عُقدت الجلسة: فتح محضرها" variant={m.passed ? "primary" : "secondary"}>
            <ActionForm action={startMinutesAction.bind(null, place.key, m.id)} submitLabel="فتح المحضر" success="فُتح المحضر." reset={false}>
              <HeadingFields
                value={{ date: iso(m.passed ? m.date : today), startTime: m.startTime, endTime: "", location: m.location, chair: defaultChair }}
                today={iso(today)}
                next={next ?? {}}
                first={Object.keys(next ?? {}).length === 0}
              />
            </ActionForm>
          </Disclosure>
        </Section>
      )}
    </>
  );
}

// =========================================================================== the file

function Files({ data: { place, meeting: m, files, can } }: { data: Data }) {
  const row = "flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-purple/10 p-3";
  if (!files.length && !can.addFiles) return null;
  const approved = m.state === "APPROVED";
  return (
    <Section
      title="ملفّ المحضر"
      description={
        can.write
          ? "إن كُتب المحضر خارج النظام فارفعه هنا، ويكفي الملفّ وحده. ويمكن أن تكتبه أدناه بدلًا منه، أو أن تجمع الاثنين: الملفّ، والتكليفات لمتابعتها."
          : files.length
            ? "محفوظ في مخزن خاصّ. يُسجَّل كلّ فتح له باسم من فتحه."
            : "كُتب هذا المحضر في النظام. إن طُبع ووُقّع، فيمكن حفظ صورته هنا."
      }
    >
      {files.length > 0 && (
        <ul className="mb-4 space-y-3">
          {files.map((f) =>
            f.withdrawnAt ? (
              <li key={f.id} className={row}>
                <span className="min-w-0 text-sm">
                  <bdi className="break-all line-through">{f.originalName}</bdi> <Badge tone="gray">سُحب</Badge>
                  <span className="block text-xs text-brand-ink/60">
                    سحبه حساب «{f.withdrawnBy}» في {formatDateTime(f.withdrawnAt)}. السبب: <Text value={f.withdrawReason} />
                  </span>
                </span>
                {can.openWithdrawn && <FileLinks href={`/admin/meetings/files/${f.id}`} name={f.originalName} />}
              </li>
            ) : (
              <li key={f.id} className={row}>
                <span className="min-w-0">
                  <FileName name={f.originalName} size={f.sizeBytes} /> {f.afterApproval && <Badge>أُضيف بعد الاعتماد</Badge>}
                  <span className="block text-xs text-brand-ink/55">
                    أضافه حساب «{f.uploadedBy}» في {formatDateTime(f.uploadedAt)}
                  </span>
                </span>
                <span className="flex flex-wrap items-start gap-2">
                  <FileLinks href={`/admin/meetings/files/${f.id}`} name={f.originalName} />
                  {can.addFiles && (!approved || f.afterApproval) && (
                    <Disclosure label="سحب" variant="danger">
                      <ActionForm action={withdrawMeetingFileAction.bind(null, place.key, m.id, f.id)} submitLabel="سحب الملفّ" variant="danger" success="سُحب الملفّ.">
                        <Field label="السبب" hint="لملفّ رُفع خطأً. لا يعود يفتحه إلّا من يكتب المحاضر.">
                          <input name="reason" required maxLength={500} className={inputClass} />
                        </Field>
                      </ActionForm>
                    </Disclosure>
                  )}
                </span>
              </li>
            ),
          )}
        </ul>
      )}
      {can.addFiles &&
        (approved || files.some((f) => !f.withdrawnAt) ? (
          <Disclosure label={approved ? "إضافة النسخة الموقّعة" : "إضافة ملفّ آخر"}>
            <Upload place={place.key} meetingId={m.id} hint={approved ? "صورة المحضر الموقّع:" : MINUTES_FILE_HINT} />
          </Disclosure>
        ) : (
          <Upload place={place.key} meetingId={m.id} hint={MINUTES_FILE_HINT} />
        ))}
    </Section>
  );
}

const Upload = ({ place, meetingId, hint }: { place: string; meetingId: string; hint: string }) => (
  <AddFiles start={startMeetingFileAction.bind(null, meetingId)} finish={finishMeetingFileAction.bind(null, place, meetingId)} hint={hint} />
);

// ========================================================================= attendance

function Attendance({ data: { place, meeting: m, attendance, body, can } }: { data: Data }) {
  if (!can.write) {
    if (!attendance.length) return null;
    return (
      <Section title="الحضور">
        <dl className="space-y-3 text-sm leading-6">
          {MEETING_PRESENCES.map((p) => {
            const names = attendance.filter((a) => a.presence === p);
            return names.length ? (
              <div key={p}>
                <dt className="text-xs font-semibold text-brand-ink/55">
                  {MEETING_PRESENCE_LABELS[p]} ({names.length})
                </dt>
                <dd className="text-brand-ink">{names.map((a) => a.name).join("، ")}</dd>
              </div>
            ) : null;
          })}
        </dl>
      </Section>
    );
  }
  // The body that day, and anyone already recorded who no longer sits in it.
  const entries = [
    ...body.map((b) => ({ ...b, presence: attendance.find((a) => a.memberId === b.memberId)?.presence ?? null })),
    ...attendance.filter((a) => !body.some((b) => b.memberId === a.memberId)),
  ];
  return (
    <Section title="الحضور" description={place.level === "GROUP" ? "أعضاء المجموعة في يوم الجلسة." : "أصحاب المهامّ وأعضاء المجلس في يوم الجلسة."}>
      {entries.length === 0 ? (
        <Empty>لم يُكلَّف أحد بمهمّة هنا بعد، فلا لائحة للحضور. اكتب أسماء الحاضرين في «حضرها أيضًا».</Empty>
      ) : (
        <ActionForm action={saveAttendanceAction.bind(null, place.key, m.id)} submitLabel="حفظ الحضور" success="حُفظ الحضور." reset={false}>
          <AttendanceFields key={entries.map((e) => `${e.memberId}:${e.presence}`).join()} entries={entries} />
        </ActionForm>
      )}
    </Section>
  );
}

// ========================================================================= the letters

function Letters({ data: { place, meeting: m, letters, letterOptions, can } }: { data: Data }) {
  if (!can.write) {
    if (!letters.length) return null;
    return (
      <Section title="الكتب الواردة التي تُليت">
        <ul className="space-y-2 text-sm leading-6">
          {letters.map((l) => (
            <li key={l.id}>
              <bdi dir="rtl" className="whitespace-nowrap font-semibold">
                {l.href ? (
                  <a href={l.href} className={link}>
                    {l.number}
                  </a>
                ) : (
                  l.number
                )}
              </bdi>
              : <Text value={l.subject} /> <span className="text-brand-ink/60">(من {l.party})</span> {l.cancelled && <Badge tone="red">أُلغي الكتاب</Badge>}
            </li>
          ))}
        </ul>
      </Section>
    );
  }
  if (!letterOptions.length) return null;
  const chosen = new Set(letters.map((l) => l.id));
  return (
    <Section title="الكتب الواردة التي تُليت" description="من سجلّ الوارد: ما وصل حتى يوم الجلسة ولم يُتلَ في جلسة أخرى.">
      <ActionForm action={saveLettersAction.bind(null, place.key, m.id)} submitLabel="حفظ" success="حُفظت الكتب." reset={false}>
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {letterOptions.map((l) => (
            <li key={l.id}>
              <label className="flex items-start gap-2 text-sm leading-6">
                <input type="checkbox" name="letterId" value={l.id} defaultChecked={chosen.has(l.id)} className="mt-1.5 h-4 w-4 shrink-0 accent-brand-purple" />
                <span>
                  <bdi dir="rtl" className="whitespace-nowrap font-semibold">
                    {l.number}
                  </bdi>
                  : <Text value={l.subject} /> <span className="text-brand-ink/60">(من {l.party})</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </ActionForm>
    </Section>
  );
}

// =========================================================================== closing

/** The secretary's signature, with what is missing said first: none of it stops them but empty minutes. */
function Closing({ data: { place, meeting: m, attendance, items, files } }: { data: Data }) {
  const file = files.some((f) => !f.withdrawnAt);
  const written = items.length > 0;
  const missing = [
    !file && !attendance.length && "الحضور",
    !m.chair && "رئيس الجلسة",
    !file && !m.endTime && "ساعة الاختتام",
    !file && m.previous && !m.previousRead && "تلاوة المحضر السابق",
  ].filter((x): x is string => !!x);
  return (
    <Section title="إقفال المحضر" description="الإقفال توقيعك عليه. يقرؤه القائد بعدها ويعتمده، أو يعيده إليك.">
      {!file && !written ? (
        <p className="text-sm leading-6 text-brand-ink/75">ارفع ملفّ المحضر، أو اكتب فيه موضوعًا أو مقرّرًا واحدًا على الأقلّ، لتُقفله.</p>
      ) : (
        <>
          {missing.length > 0 && <p className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">لم يُسجَّل بعد: {missing.join("، ")}. يمكنك الإقفال من دونه.</p>}
          <ActionForm
            action={closeMinutesAction.bind(null, place.key, m.id)}
            submitLabel="إقفال المحضر"
            success="أُقفل المحضر. ينتظر الآن اعتماد القائد."
            confirm="هل المحضر كامل؟ بعد إقفاله يقرؤه القائد ليعتمده."
          />
        </>
      )}
    </Section>
  );
}
