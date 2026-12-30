import Link from "next/link";
import { HeartPulse } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getActivityScreen } from "@/modules/registry";
import { ATTENDANCE_STATUS_LABELS, formatDateTime, formatDay } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { buttonClass } from "../../_registry/buttons";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section, Table } from "../../_registry/ui";
import {
  addGuestAction,
  addMemberAttendanceAction,
  cancelActivityAction,
  recordAttendanceAction,
  removeAttendanceAction,
  removeGuestAction,
  updateActivityAction,
} from "../actions";
import { ActivityFields, placeLabel, whenLabel } from "../fields";

export const dynamic = "force-dynamic";

type Screen = Awaited<ReturnType<typeof getActivityScreen>>;
type Line = Screen["lines"][number];
type Status = keyof typeof ATTENDANCE_STATUS_LABELS;

const STATUSES = Object.keys(ATTENDANCE_STATUS_LABELS) as Status[];
const TONE: Record<Status, "green" | "amber" | "red" | "gray"> = { PRESENT: "green", LATE: "amber", ABSENT: "red", EXCUSED: "gray" };
const CHECKED: Record<Status, string> = {
  PRESENT: "has-[:checked]:border-ok-solid has-[:checked]:bg-ok-solid has-[:checked]:text-white",
  LATE: "has-[:checked]:border-warn-solid has-[:checked]:bg-warn-solid has-[:checked]:text-white",
  ABSENT: "has-[:checked]:border-danger-solid has-[:checked]:bg-danger-solid has-[:checked]:text-white",
  EXCUSED: "has-[:checked]:border-quiet-solid has-[:checked]:bg-quiet-solid has-[:checked]:text-white",
};

/** The four statuses of one line, as buttons (radio inputs: "s:<memberId>"). */
function StatusPicker({ line }: { line: Line }) {
  return (
    <div role="radiogroup" aria-label={`حضور ${line.fullName}`} className="flex flex-wrap gap-1.5">
      {STATUSES.map((s) => (
        <label
          key={s}
          className={`cursor-pointer select-none rounded-lg border border-brand-purple/15 bg-surface px-2.5 py-1 text-xs font-bold text-brand-ink/70 transition-colors hover:bg-brand-purple-tint has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-purple/30 ${CHECKED[s]}`}
        >
          <input type="radio" name={`s:${line.memberId}`} value={s} defaultChecked={line.row?.status === s} className="sr-only" />
          {ATTENDANCE_STATUS_LABELS[s]}
        </label>
      ))}
    </div>
  );
}

const placeOf = (l: Line) => [l.unit?.title, l.group?.name].filter(Boolean).join(" · ");

/** The lines of the sheet; the recordable ones as a form's inputs. */
function SheetTable({ lines }: { lines: Line[] }) {
  return (
    <Table head={["الاسم", "الوحدة / المجموعة", "الحضور", "ملاحظة"]}>
      {lines.map((l) => (
        <tr key={l.memberId}>
          <td className="px-2 py-2.5">
            <span className="font-semibold text-brand-ink">{l.fullName}</span>
            <span className="ms-2 text-xs text-brand-ink/60" dir="ltr">
              {l.memberCode}
            </span>
            {!l.expected && (
              <span className="ms-2">
                <Badge tone="gray">أُضيف بالاسم</Badge>
              </span>
            )}
          </td>
          <td className="px-2 py-2.5 text-brand-ink/70">{placeOf(l) || <span className="text-brand-ink/60">—</span>}</td>
          <td className="px-2 py-2.5">
            {l.canRecord ? (
              <StatusPicker line={l} />
            ) : l.row ? (
              <Badge tone={TONE[l.row.status]}>{ATTENDANCE_STATUS_LABELS[l.row.status]}</Badge>
            ) : (
              <span className="text-xs text-brand-ink/60">لم يُسجَّل</span>
            )}
          </td>
          <td className="px-2 py-2.5">
            {l.canRecord ? (
              <input name={`n:${l.memberId}`} defaultValue={l.row?.note ?? ""} maxLength={300} aria-label={`ملاحظة عن ${l.fullName}`} className={`${inputClass} min-w-[10rem]`} />
            ) : (
              <span className="text-xs text-brand-ink/60">{l.row?.note}</span>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * One activity: its details, then the attendance sheet of one of its days
 * (a camp has one per day). The sheet lists the members expected that day
 * and those added by name, as far as the reader may see them; the reader
 * marks the lines their role covers. Suspended, inactive and away members
 * are listed apart and are not counted as unmarked. Wrong rows are removed
 * with a reason and stay visible here.
 */
export default async function ActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const sp = await searchParams;
  const { activity: a, today, days, day, lines, removed, guests, candidates, counts, options, can } = await load(() => getActivityScreen(actor, id, sp.day));
  const todayKey = formatDay(today);
  const expected = lines.filter((l) => !l.apart);
  const apart = lines.filter((l) => l.apart);
  const recordable = lines.some((l) => l.canRecord);
  const unmarked = expected.filter((l) => l.canRecord && !l.row);
  const removable = lines.filter((l) => l.canRecord && l.row);
  const liveGuests = guests.filter((g) => !g.removed);

  return (
    <div>
      <PageHeader
        title={a.title}
        back={{ href: "/admin/scouting-activities", label: "الأنشطة والحضور" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>{a.typeLabel}</Badge>
            <span>{placeLabel(a)}</span>
            <span dir="ltr">{whenLabel(a)}</span>
            {a.cancelled && <Badge tone="gray">ملغى</Badge>}
          </span>
        }
      >
        {can.healthSheet && (
          <Link href={`/admin/scouting-activities/${a.id}/health${day ? `?day=${day}` : ""}`} className={buttonClass("secondary")}>
            <HeartPulse className="h-4 w-4" aria-hidden="true" />
            الورقة الصحية
          </Link>
        )}
      </PageHeader>

      <Section title="تفاصيل النشاط">
        <Facts
          items={[
            { label: "النوع", value: a.typeLabel },
            { label: "لمن", value: placeLabel(a) },
            { label: "التاريخ", value: <span dir="ltr">{whenLabel(a)}</span> },
            { label: "المكان", value: a.location },
            { label: "الوصف", value: a.description },
            ...(a.cancelledAt ? [{ label: "أُلغي", value: `${formatDateTime(a.cancelledAt)}: ${a.cancelReason}` }] : []),
          ]}
        />
        {can.manage && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <Disclosure label="تعديل">
              <ActionForm action={updateActivityAction.bind(null, a.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                <ActivityFields
                  types={options.types}
                  units={a.level === "TROOP" ? { all: options.units, checked: a.units.map((u) => u.id) } : null}
                  value={{
                    typeId: a.typeId,
                    title: a.title,
                    startDate: a.startDate,
                    endDate: a.endDate,
                    startTime: a.startTime,
                    endTime: a.endTime,
                    location: a.location,
                    description: a.description,
                  }}
                  today={todayKey}
                />
                <p className="text-xs leading-5 text-brand-ink/60">
                  لا يتغيّر مكان النشاط (الفوج أو الوحدة أو المجموعة) بعد إنشائه. ولا تُقبل تواريخ تُخرج يومًا سُجّل فيه حضور.
                </p>
              </ActionForm>
            </Disclosure>
            {can.cancel ? (
              <Disclosure label="إلغاء النشاط" variant="danger">
                <ActionForm
                  action={cancelActivityAction.bind(null, a.id)}
                  submitLabel="إلغاء النشاط"
                  variant="danger"
                  success="أُلغي النشاط."
                  confirm="يبقى النشاط ظاهرًا مع سبب إلغائه، ولا يمكن تعديله أو تسجيل حضور فيه بعد ذلك. متابعة؟"
                >
                  <Field label="السبب" hint="مثلًا: الطقس، أو أُدخل خطأً.">
                    <input name="reason" required maxLength={500} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
            ) : (
              <p className="max-w-md text-xs leading-5 text-brand-ink/60">لا يُلغى نشاط سُجّل فيه حضور أو ضيوف: يُحذف كلّ تسجيل خاطئ بسببه أوّلًا.</p>
            )}
          </div>
        )}
      </Section>

      {a.cancelled ? null : !day ? (
        <Section title="الحضور">
          <Empty>يُفتح تسجيل الحضور من يوم النشاط الأوّل ({formatDay(a.startDate)}).</Empty>
        </Section>
      ) : (
        <>
          {days.length > 1 && (
            <nav aria-label="أيام النشاط" className="mb-4 flex flex-wrap gap-2">
              {days.map((d) => (
                <Link
                  key={d}
                  href={`/admin/scouting-activities/${a.id}?day=${d}`}
                  aria-current={d === day ? "page" : undefined}
                  dir="ltr"
                  className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${d === day ? "border-brand-purple bg-primary text-white" : "border-brand-purple/15 bg-surface text-brand-purple hover:bg-brand-purple-tint"}`}
                >
                  {d}
                </Link>
              ))}
            </nav>
          )}

          <Section
            title={`لائحة الحضور: ${day}`}
            description="تُسجَّل الحالة لكلّ عضو، ويمكن تصحيحها في أيّ وقت. لا تُكتب في الملاحظة تفاصيل صحية: مكانها الملف الصحي."
          >
            <div className="mb-4 flex flex-wrap gap-2">
              {STATUSES.map((s) => (
                <Badge key={s} tone={TONE[s]}>
                  {ATTENDANCE_STATUS_LABELS[s]}: {counts[s]}
                </Badge>
              ))}
              <Badge tone="purple">ضيوف: {counts.guests}</Badge>
              {counts.unmarked > 0 && <Badge tone="amber">لم يُسجَّلوا: {counts.unmarked}</Badge>}
            </div>

            {lines.length === 0 ? (
              <Empty>
                {a.level === "TROOP" && a.units.length === 0
                  ? "لم تُحدَّد وحدات لهذا النشاط: يُضاف المشاركون بأسمائهم."
                  : "لا أعضاء في هذه اللائحة ممّن يشملهم دورك."}
              </Empty>
            ) : (
              <>
                {unmarked.length > 0 && (
                  <div className="mb-4">
                    <ActionForm
                      action={recordAttendanceAction.bind(null, a.id, day)}
                      submitLabel={`الكلّ حاضر (${unmarked.length})`}
                      variant="secondary"
                      success="سُجّل الحضور."
                      confirm={`تُسجَّل «حاضر» لمن لم تُسجَّل حالته بعد (${unmarked.length}). متابعة؟`}
                    >
                      {unmarked.map((l) => (
                        <input key={l.memberId} type="hidden" name={`s:${l.memberId}`} value="PRESENT" />
                      ))}
                    </ActionForm>
                  </div>
                )}
                {recordable ? (
                  <ActionForm action={recordAttendanceAction.bind(null, a.id, day)} submitLabel="حفظ الحضور" success="حُفظ الحضور." reset={false}>
                    {expected.length > 0 ? <SheetTable lines={expected} /> : null}
                    {apart.length > 0 && (
                      <div>
                        <h3 className="mb-2 mt-2 text-sm font-bold text-brand-ink/70">معلّقة عضويتهم أو غير ناشطين أو مسافرون</h3>
                        <SheetTable lines={apart} />
                      </div>
                    )}
                  </ActionForm>
                ) : (
                  <>
                    {expected.length > 0 && <SheetTable lines={expected} />}
                    {apart.length > 0 && (
                      <div className="mt-4">
                        <h3 className="mb-2 text-sm font-bold text-brand-ink/70">معلّقة عضويتهم أو غير ناشطين أو مسافرون</h3>
                        <SheetTable lines={apart} />
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {(candidates.length > 0 || removable.length > 0) && (
              <div className="mt-5 flex flex-wrap items-start gap-3">
                {candidates.length > 0 && (
                  <Disclosure label="إضافة عضو">
                    <ActionForm action={addMemberAttendanceAction.bind(null, a.id, day)} submitLabel="إضافة" success="أُضيف العضو إلى اللائحة.">
                      <FieldGrid>
                        <Field label="العضو" hint="عضو ليس في اللائحة، ممّن يشملهم دورك.">
                          <select name="memberId" required defaultValue="" className={inputClass}>
                            <option value="" disabled>
                              اختر
                            </option>
                            {candidates.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName} ({m.memberCode})
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="الحالة">
                          <select name="status" required defaultValue="PRESENT" className={inputClass}>
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {ATTENDANCE_STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="ملاحظة (اختيارية)">
                          <input name="note" maxLength={300} className={inputClass} />
                        </Field>
                      </FieldGrid>
                    </ActionForm>
                  </Disclosure>
                )}
                {removable.length > 0 && (
                  <Disclosure label="حذف تسجيل خاطئ" variant="danger">
                    <ActionForm
                      action={removeAttendanceAction.bind(null, a.id)}
                      submitLabel="حذف التسجيل"
                      variant="danger"
                      success="حُذف التسجيل، ويبقى ظاهرًا مع السبب."
                      confirm="يُحذف التسجيل من اللائحة ويبقى محفوظًا مع السبب. متابعة؟"
                    >
                      <FieldGrid>
                        <Field label="التسجيل">
                          <select name="id" required defaultValue="" className={inputClass}>
                            <option value="" disabled>
                              اختر
                            </option>
                            {removable.map((l) => (
                              <option key={l.row!.id} value={l.row!.id}>
                                {l.fullName}: {ATTENDANCE_STATUS_LABELS[l.row!.status]}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="السبب" hint="مثلًا: سُجّل لعضو آخر، أو لم يكن مدعوًّا.">
                          <input name="reason" required maxLength={500} className={inputClass} />
                        </Field>
                      </FieldGrid>
                    </ActionForm>
                  </Disclosure>
                )}
              </div>
            )}

            {removed.length > 0 && (
              <div className="mt-5">
                <h3 className="mb-2 text-sm font-bold text-brand-ink/70">تسجيلات محذوفة</h3>
                <ul className="space-y-1.5 text-sm">
                  {removed.map((r) => (
                    <li key={r.id} className="rounded-lg bg-danger-soft/40 px-3 py-2 text-brand-ink/70">
                      <span className="line-through">
                        {r.fullName}: {ATTENDANCE_STATUS_LABELS[r.status]}
                      </span>
                      <span className="ms-2 text-xs">
                        حُذف {formatDateTime(r.removedAt)}
                        {r.reason ? `: ${r.reason}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          {(can.guests || guests.length > 0) && (
            <Section title="الضيوف" description="مشاركون ليسوا أعضاء في الفوج: تُحفظ أسماؤهم، ولا يُفتح لهم سجلّ.">
              {guests.length === 0 ? (
                <Empty>لا ضيوف في هذا اليوم.</Empty>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {guests.map((g) => (
                    <li key={g.id} className={`rounded-lg px-3 py-2 ${g.removed ? "bg-danger-soft/40 text-brand-ink/60" : "bg-brand-cream/60 text-brand-ink"}`}>
                      <span className={g.removed ? "line-through" : "font-semibold"}>{g.fullName}</span>
                      {g.note && <span className="ms-2 text-xs text-brand-ink/60">{g.note}</span>}
                      {g.removed && (
                        <span className="ms-2 text-xs">
                          حُذف {formatDateTime(g.removed.at)}: {g.removed.reason}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {can.guests && (
                <div className="mt-4 flex flex-wrap items-start gap-3">
                  <Disclosure label="إضافة ضيف">
                    <ActionForm action={addGuestAction.bind(null, a.id, day)} submitLabel="إضافة" success="أُضيف الضيف.">
                      <FieldGrid>
                        <Field label="الاسم الكامل">
                          <input name="fullName" required maxLength={150} className={inputClass} />
                        </Field>
                        <Field label="ملاحظة (اختيارية)" hint="مثلًا: من أيّ فوج أو جهة.">
                          <input name="note" maxLength={300} className={inputClass} />
                        </Field>
                      </FieldGrid>
                    </ActionForm>
                  </Disclosure>
                  {liveGuests.length > 0 && (
                    <Disclosure label="حذف ضيف أُدخل خطأً" variant="danger">
                      <ActionForm
                        action={removeGuestAction.bind(null, a.id)}
                        submitLabel="حذف"
                        variant="danger"
                        success="حُذف الضيف، ويبقى ظاهرًا مع السبب."
                        confirm="يُحذف الضيف من اللائحة ويبقى محفوظًا مع السبب. متابعة؟"
                      >
                        <FieldGrid>
                          <Field label="الضيف">
                            <select name="id" required defaultValue="" className={inputClass}>
                              <option value="" disabled>
                                اختر
                              </option>
                              {liveGuests.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.fullName}
                                </option>
                              ))}
                            </select>
                          </Field>
                          <Field label="السبب">
                            <input name="reason" required maxLength={500} className={inputClass} />
                          </Field>
                        </FieldGrid>
                      </ActionForm>
                    </Disclosure>
                  )}
                </div>
              )}
            </Section>
          )}
        </>
      )}
    </div>
  );
}
