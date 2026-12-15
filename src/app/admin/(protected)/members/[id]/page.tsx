import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getMemberScreen } from "@/modules/registry";
import {
  ACTIVITY_STATUS_LABELS,
  END_REASON_LABELS,
  GENDER_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  OFFICE_ACCESS_LABELS,
  REGISTRY_STATUS_LABELS,
  formatDateTime,
  formatDay,
} from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { RecordDocuments } from "../../_registry/record-documents";
import { Badge, Empty, Facts, Field, FieldGrid, MemberTabs, PageHeader, Section, Table, inputClass, todayInBeirut } from "../../_registry/ui";
import {
  appointAction,
  changeActivityAction,
  changeMembershipStatusAction,
  createAccountForMemberAction,
  endAssignmentAction,
  endMembershipAction,
  joinGroupAction,
  leaveGroupAction,
  leaveUnitAction,
  placeInUnitAction,
  setFormerVisibilityAction,
  transferAction,
  updateMemberAction,
} from "../actions";

export const dynamic = "force-dynamic";

function DateField({ name, label, today }: { name: string; label: string; today: string }) {
  return (
    <Field label={label}>
      <input name={name} type="date" required defaultValue={today} className={inputClass} />
    </Field>
  );
}

function ReasonField({ name = "reason", label = "السبب (اختياري)", required = false }: { name?: string; label?: string; required?: boolean }) {
  return (
    <Field label={label}>
      <input name={name} maxLength={300} required={required} className={inputClass} />
    </Field>
  );
}

/** Notes kept on the placement, group membership or appointment record (visible to the registry, not to the member). */
function NotesField() {
  return (
    <Field label="ملاحظات (اختيارية)">
      <input name="notes" maxLength={500} className={inputClass} />
    </Field>
  );
}

const statusTone = (s: string) => (s === "ACTIVE" ? "green" : s === "SUSPENDED" ? "amber" : "gray") as "green" | "amber" | "gray";

/**
 * A member's page: identity, statuses, placement, appointments and the full
 * history. Each action is offered only when the reader's roles allow it, and
 * the service checks again when it is submitted. Appointments show the state
 * of their documents to readers of their class (increment 5c).
 */
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { record, can, options, account, appointmentDocuments, officeAccess, joinedVia } = await load(() => getMemberScreen(actor, id));
  const { member, current, history } = record;
  const today = todayInBeirut();
  const ended = member.membershipStatus === "ENDED";

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>
              <span dir="ltr">{member.memberCode}</span>
            </Badge>
            <Badge tone={statusTone(member.membershipStatus)}>{MEMBERSHIP_STATUS_LABELS[member.membershipStatus]}</Badge>
            {member.activityStatus && <Badge tone="gray">{ACTIVITY_STATUS_LABELS[member.activityStatus]}</Badge>}
            <Badge tone="gray">{REGISTRY_STATUS_LABELS[member.registryStatus]}</Badge>
          </span>
        }
      />
      <MemberTabs memberId={member.id} current="record" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      {/* Just accepted (9b): the form gave the essentials; the rest of the file is completed here. */}
      {joinedVia && member.registryStatus === "DRAFT" && (can.viewProfile || can.editGeneral) && (
        <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm leading-7 text-emerald-900">
          <p className="font-bold">انتسب عبر طلب الانتساب، وسُجّل بما ورد في الطلب.</p>
          <p className="mt-1">
            أُخذت من الطلب: الاسم والجنس وتاريخ الميلاد، وهاتفا الوالدين، والسكن، والمدرسة والصفّ، والوحدة من يوم الانتساب. أكمِل الملفّ
            {can.viewProfile ? (
              <>
                {" "}
                في{" "}
                <Link href={`/admin/members/${member.id}/profile`} className="font-semibold underline underline-offset-4">
                  الملف الشخصي
                </Link>{" "}
                (اسما الوالدين، والهويّة، وغيرها)
              </>
            ) : null}
            ، ثمّ{" "}
            <Link href={`/admin/members/${member.id}/verification`} className="font-semibold underline underline-offset-4">
              أرسله للمراجعة
            </Link>
            .
          </p>
        </div>
      )}

      <Section
        title="البيانات الأساسية"
        description={record.access.personal ? undefined : "البيانات الشخصية (كتاريخ الميلاد) لا تظهر لأدوارك."}
      >
        <Facts
          items={[
            { label: "الاسم الكامل", value: member.fullName },
            { label: "الجنس", value: member.gender ? GENDER_LABELS[member.gender] : null },
            ...(record.access.personal ? [{ label: "تاريخ الميلاد", value: formatDay(member.dateOfBirth) }] : []),
            { label: "رقم الجمعية", value: member.associationNumber },
            { label: "سُجّل في", value: formatDateTime(member.createdAt) },
            ...(joinedVia
              ? [
                  {
                    label: "انتسب عبر",
                    value: (
                      <>
                        طلب الانتساب{" "}
                        {joinedVia.applicationId ? (
                          <Link href={`/admin/applications/${joinedVia.applicationId}`} dir="ltr" className="font-semibold text-brand-purple underline underline-offset-4">
                            {joinedVia.reference}
                          </Link>
                        ) : (
                          <span dir="ltr">{joinedVia.reference}</span>
                        )}
                        {joinedVia.acceptedAt && <span className="text-brand-ink/60"> · قُبل في {formatDay(joinedVia.acceptedAt)}</span>}
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {(can.editGeneral || can.editBirthDate) && (
          <div className="mt-4">
            <Disclosure label="تعديل البيانات">
              <ActionForm action={updateMemberAction.bind(null, member.id)} submitLabel="حفظ" success="تمّ حفظ البيانات." reset={false}>
                <FieldGrid>
                  {can.editGeneral && (
                    <>
                      <Field label="الاسم الكامل">
                        <input name="fullName" required maxLength={150} defaultValue={member.fullName} className={inputClass} />
                      </Field>
                      <Field label="الجنس">
                        <select name="gender" defaultValue={member.gender ?? ""} className={inputClass}>
                          <option value="">غير محدّد</option>
                          <option value="MALE">ذكر</option>
                          <option value="FEMALE">أنثى</option>
                        </select>
                      </Field>
                      <Field label="رقم الجمعية">
                        <input name="associationNumber" maxLength={50} defaultValue={member.associationNumber ?? ""} className={inputClass} />
                      </Field>
                    </>
                  )}
                  {can.editBirthDate && record.access.personal && (
                    <Field label="تاريخ الميلاد">
                      <input name="dateOfBirth" type="date" defaultValue={formatDay(member.dateOfBirth)} className={inputClass} />
                    </Field>
                  )}
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <Section title="العضوية والنشاط" description="التعليق يُبقي العضو في وحدته؛ إنهاء العضوية يُنهي انتسابه ومهامّه في التاريخ المحدّد ويبقى كلّ ذلك في السجلّ.">
        {can.changeStatus ? (
          <div className="flex flex-wrap gap-3">
            {member.membershipStatus !== "ENDED" && (
              <Disclosure label={member.membershipStatus === "ACTIVE" ? "تعليق العضوية" : "إعادة تفعيل العضوية"}>
                <ActionForm
                  action={changeMembershipStatusAction.bind(null, member.id, member.membershipStatus)}
                  submitLabel="حفظ"
                  success="تمّ تغيير حالة العضوية."
                >
                  <input type="hidden" name="toStatus" value={member.membershipStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE"} />
                  <FieldGrid>
                    <DateField name="effectiveOn" label="اعتبارًا من" today={today} />
                    <ReasonField />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            )}
            {ended && (
              <Disclosure label="إعادة قبول العضو">
                <ActionForm
                  action={changeMembershipStatusAction.bind(null, member.id, member.membershipStatus)}
                  submitLabel="إعادة القبول"
                  success="أُعيد قبول العضو. نسّبه إلى وحدة من جديد."
                >
                  <input type="hidden" name="toStatus" value="ACTIVE" />
                  <FieldGrid>
                    <DateField name="effectiveOn" label="اعتبارًا من" today={today} />
                    <ReasonField />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            )}
            {!ended && (
              <Disclosure label="إنهاء العضوية" variant="danger">
                <ActionForm
                  action={endMembershipAction.bind(null, member.id, member.membershipStatus)}
                  submitLabel="إنهاء العضوية"
                  variant="danger"
                  confirm="سيُنهى انتساب العضو إلى وحدته ومجموعاته ومهامّه في هذا التاريخ. متابعة؟"
                  success="انتهت العضوية، وبقي كلّ شيء في السجلّ."
                >
                  <FieldGrid>
                    <DateField name="effectiveOn" label="تاريخ الانتهاء" today={today} />
                    <Field label="سبب الانتهاء">
                      <select name="endReason" required defaultValue="WITHDREW" className={inputClass}>
                        {Object.entries(END_REASON_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <ReasonField label="تفاصيل (مطلوبة للسبب الآخر)" />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            )}
            {!ended && (
              <Disclosure label="تغيير حالة النشاط">
                <ActionForm action={changeActivityAction.bind(null, member.id)} submitLabel="حفظ" success="تمّ تغيير حالة النشاط.">
                  <FieldGrid>
                    <Field label="الحالة">
                      <select name="toStatus" required defaultValue={member.activityStatus ?? "ACTIVE"} className={inputClass}>
                        {Object.entries(ACTIVITY_STATUS_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <DateField name="effectiveOn" label="اعتبارًا من" today={today} />
                    <ReasonField />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            )}
          </div>
        ) : (
          <p className="text-sm text-brand-ink/60">تغيير الحالة ليس ضمن أدوارك لهذا العضو.</p>
        )}
        {(history.membershipChanges.length > 0 || history.activityChanges.length > 0) && (
          <div className="mt-5">
            <Table head={["", "من", "إلى", "اعتبارًا من", "السبب"]}>
              {history.membershipChanges.map((c) => (
                <tr key={c.id}>
                  <td className="px-2 py-2 text-xs text-brand-ink/55">العضوية</td>
                  <td className="px-2 py-2">{c.fromStatus ? MEMBERSHIP_STATUS_LABELS[c.fromStatus] : "—"}</td>
                  <td className="px-2 py-2">{MEMBERSHIP_STATUS_LABELS[c.toStatus]}</td>
                  <td className="px-2 py-2" dir="ltr">
                    {formatDay(c.effectiveOn)}
                  </td>
                  <td className="px-2 py-2">
                    {c.endReason ? `${END_REASON_LABELS[c.endReason]}${c.reason ? ` — ${c.reason}` : ""}` : c.reason}
                  </td>
                </tr>
              ))}
              {history.activityChanges.map((c) => (
                <tr key={c.id}>
                  <td className="px-2 py-2 text-xs text-brand-ink/55">النشاط</td>
                  <td className="px-2 py-2">{c.fromStatus ? ACTIVITY_STATUS_LABELS[c.fromStatus] : "—"}</td>
                  <td className="px-2 py-2">{ACTIVITY_STATUS_LABELS[c.toStatus]}</td>
                  <td className="px-2 py-2" dir="ltr">
                    {formatDay(c.effectiveOn)}
                  </td>
                  <td className="px-2 py-2">{c.reason}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </Section>

      <Section title="الوحدة والمجموعات">
        {current.unit ? (
          <p className="text-sm">
            في <strong>{current.unit.unitTitle}</strong>
            {current.unit.stage ? ` (${current.unit.stage})` : ""} منذ <span dir="ltr">{formatDay(current.unit.startDate)}</span>
          </p>
        ) : (
          <Empty>{ended ? "العضوية منتهية." : "العضو غير منتسب إلى وحدة حاليًا."}</Empty>
        )}

        {current.groups.length > 0 && (
          <ul className="mt-4 space-y-3">
            {current.groups.map((g) => (
              <li key={g.id} className="rounded-xl border border-brand-purple/10 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <strong>{g.groupName}</strong> منذ <span dir="ltr">{formatDay(g.startDate)}</span>
                  </span>
                </div>
                {can.leaveGroupIds.includes(g.id) && (
                  <div className="mt-2">
                    <Disclosure label="مغادرة المجموعة" variant="danger">
                      <ActionForm
                        action={leaveGroupAction.bind(null, g.id, member.id)}
                        submitLabel="تأكيد المغادرة"
                        variant="danger"
                        success="غادر العضو المجموعة."
                      >
                        <FieldGrid>
                          <DateField name="date" label="تاريخ المغادرة" today={today} />
                          <ReasonField />
                        </FieldGrid>
                      </ActionForm>
                    </Disclosure>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap gap-3">
          {can.place && (
            <Disclosure label="تنسيب إلى وحدة" variant="primary">
              <ActionForm action={placeInUnitAction.bind(null, member.id)} submitLabel="تنسيب" success="تمّ تنسيب العضو.">
                <FieldGrid>
                  <Field label="الوحدة">
                    <select name="unitId" required className={inputClass}>
                      {options.placeUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <DateField name="startDate" label="تاريخ الانتساب" today={today} />
                  <NotesField />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          )}
          {can.joinGroup && (
            <Disclosure label="إضافة إلى مجموعة">
              <ActionForm action={joinGroupAction.bind(null, member.id)} submitLabel="إضافة" success="أُضيف العضو إلى المجموعة.">
                <FieldGrid>
                  <Field label="المجموعة">
                    <select name="groupId" required className={inputClass}>
                      {options.joinGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <DateField name="startDate" label="تاريخ الانضمام" today={today} />
                  <NotesField />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          )}
          {can.transfer && (
            <Disclosure label="نقل إلى وحدة أخرى">
              <ActionForm
                action={transferAction.bind(null, member.id)}
                submitLabel="نقل"
                confirm="ينتهي انتساب العضو إلى وحدته الحالية ومجموعاتها ومهامّها فيها في هذا التاريخ. متابعة؟"
                success="تمّ النقل. اختر مجموعته في الوحدة الجديدة."
              >
                <FieldGrid>
                  <Field label="الوحدة الجديدة">
                    <select name="toUnitId" required className={inputClass}>
                      {options.transferUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <DateField name="date" label="تاريخ النقل" today={today} />
                  <ReasonField />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          )}
          {can.leaveUnit && (
            <Disclosure label="مغادرة الوحدة" variant="danger">
              <ActionForm
                action={leaveUnitAction.bind(null, member.id)}
                submitLabel="تأكيد المغادرة"
                variant="danger"
                confirm="يبقى العضو في الفوج بلا وحدة، وتنتهي مجموعاته ومهامّه في الوحدة. متابعة؟"
                success="غادر العضو الوحدة."
              >
                <FieldGrid>
                  <DateField name="date" label="تاريخ المغادرة" today={today} />
                  <ReasonField />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          )}
        </div>
      </Section>

      <Section
        title="المهامّ"
        description="من كُلّف بمهمة وله حساب في البوابة نال صلاحياتها في مكانها (الفوج أو وحدته أو مجموعته)، وتنتهي بانتهائها. إن كانت أوسع من صلاحياتك، انتظرت تأكيد مسؤول الحسابات."
      >
        {current.appointments.length === 0 ? (
          <Empty>لا توجد مهامّ حالية.</Empty>
        ) : (
          <ul className="space-y-3">
            {current.appointments.map((a) => (
              <li key={a.id} className="rounded-xl border border-brand-purple/10 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge>{a.title}</Badge>
                  {a.groupName && <span className="text-brand-ink/60">{a.groupName}</span>}
                  <span className="text-xs text-brand-ink/50">
                    منذ <span dir="ltr">{formatDay(a.startDate)}</span>
                  </span>
                  {a.appointingAuthority && <span className="text-xs text-brand-ink/50">— {a.appointingAuthority}</span>}
                  {officeAccess[a.id] && officeAccess[a.id] !== "NONE" && (
                    <Badge tone={officeAccess[a.id] === "LIVE" ? "green" : officeAccess[a.id] === "WAITING" ? "amber" : "gray"}>
                      {OFFICE_ACCESS_LABELS[officeAccess[a.id]]}
                    </Badge>
                  )}
                  {officeAccess[a.id] === "WAITING" && can.manageAccount && account && (
                    <Link href={`/admin/users/${account.id}`} className="text-xs font-semibold text-brand-turquoise-dark hover:underline">
                      التأكيد من صفحة الحساب
                    </Link>
                  )}
                </div>
                {can.viewDocuments && (
                  <div className="mt-2">
                    <RecordDocuments
                      memberId={member.id}
                      kind="APPOINTMENT"
                      id={a.id}
                      documents={appointmentDocuments[a.id]}
                      canUpload={can.uploadAppointmentDocumentIds.includes(a.id)}
                    />
                  </div>
                )}
                {can.endAssignmentIds.includes(a.id) && (
                  <div className="mt-2">
                    <Disclosure label="إنهاء التكليف" variant="danger">
                      <ActionForm
                        action={endAssignmentAction.bind(null, a.id, member.id)}
                        submitLabel="إنهاء"
                        variant="danger"
                        success="انتهى التكليف."
                      >
                        <FieldGrid>
                          <DateField name="date" label="تاريخ الانتهاء" today={today} />
                          <ReasonField />
                        </FieldGrid>
                      </ActionForm>
                    </Disclosure>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {can.appoint && (
          <div className="mt-4">
            <Disclosure label="تكليف بمهمة" variant="primary">
              <ActionForm action={appointAction.bind(null, member.id)} submitLabel="تكليف" success="تمّ التكليف.">
                <FieldGrid>
                  <Field label="المهمة" hint="مهامّ المجموعة تُسند ضمن مجموعة ينتمي إليها العضو.">
                    <select name="position" required className={inputClass}>
                      {options.appointOptions.flatMap((p) =>
                        p.level === "GROUP"
                          ? p.groups.map((g) => (
                              <option key={`${p.positionId}|${g.id}`} value={`${p.positionId}|${g.id}`}>
                                {p.title} — {g.name}
                              </option>
                            ))
                          : [
                              <option key={p.positionId} value={`${p.positionId}|`}>
                                {p.title}
                                {p.level === "TROOP" ? " (الفوج)" : ""}
                              </option>,
                            ],
                      )}
                    </select>
                  </Field>
                  <DateField name="startDate" label="تاريخ البدء" today={today} />
                  <Field label="الجهة المكلِّفة (اختياري)">
                    <input name="appointingAuthority" maxLength={200} className={inputClass} />
                  </Field>
                  <Field label="رقم قرار التكليف (اختياري)">
                    <input name="appointmentRef" maxLength={200} className={inputClass} />
                  </Field>
                  <NotesField />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <Section title="السجلّ" description="كلّ انتساب ومهمة بتواريخها. لا يُحذف شيء من السجلّ.">
        {history.unitPeriods.length === 0 && history.groupPeriods.length === 0 && history.appointments.length === 0 ? (
          <Empty>لا يوجد سجلّ بعد.</Empty>
        ) : (
          <Table head={["", "الاسم", "من", "إلى", "ملاحظة"]}>
            {history.unitPeriods.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2 text-xs text-brand-ink/55">وحدة</td>
                <td className="px-2 py-2">{p.unitTitle}</td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(p.startDate)}
                </td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(p.endDate) || "—"}
                </td>
                <td className="px-2 py-2">
                  <span className="block">{p.endReason}</span>
                  {!p.current && can.setFormerVisibility && (
                    <ActionForm
                      action={setFormerVisibilityAction.bind(null, p.id, member.id, !p.formerUnitMayView)}
                      submitLabel={p.formerUnitMayView ? "إخفاؤه عن هذه الوحدة" : "السماح لهذه الوحدة برؤيته"}
                      variant="secondary"
                      success="تمّ الحفظ."
                      className="mt-1"
                    />
                  )}
                  {!p.current && !can.setFormerVisibility && p.formerUnitMayView && (
                    <span className="text-xs text-brand-ink/55">ما زالت الوحدة تراه</span>
                  )}
                </td>
              </tr>
            ))}
            {history.groupPeriods.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2 text-xs text-brand-ink/55">مجموعة</td>
                <td className="px-2 py-2">{p.groupName}</td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(p.startDate)}
                </td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(p.endDate) || "—"}
                </td>
                <td className="px-2 py-2">{p.endReason}</td>
              </tr>
            ))}
            {history.appointments.map((a) => (
              <tr key={a.id}>
                <td className="px-2 py-2 text-xs text-brand-ink/55">مهمة</td>
                <td className="px-2 py-2">
                  {a.title}
                  {a.groupName ? ` (${a.groupName})` : ""}
                  {/* An ended appointment's documents (current ones are listed above). */}
                  {can.viewDocuments && !a.current && (
                    <div className="mt-1">
                      <RecordDocuments
                        memberId={member.id}
                        kind="APPOINTMENT"
                        id={a.id}
                        documents={appointmentDocuments[a.id]}
                        canUpload={can.uploadAppointmentDocumentIds.includes(a.id)}
                      />
                    </div>
                  )}
                </td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(a.startDate)}
                </td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(a.endDate) || "—"}
                </td>
                <td className="px-2 py-2">{a.endReason}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {can.manageAccount && (
        <Section title="الحساب" description="حساب العضو لدخوله إلى البوابة (يرى فيه ملفّه). الحساب لا يمنح أيّ دور بذاته.">
          {account ? (
            <p className="text-sm">
              مرتبط بالحساب{" "}
              <Link href={`/admin/users/${account.id}`} className="font-semibold text-brand-purple hover:underline" dir="ltr">
                {account.username}
              </Link>{" "}
              {!account.isActive && <Badge tone="gray">موقوف</Badge>}
            </p>
          ) : can.createAccount ? (
            <Disclosure label="إنشاء حساب للعضو" variant="primary">
              <ActionForm
                action={createAccountForMemberAction.bind(null, member.id)}
                submitLabel="إنشاء الحساب"
                success="أُنشئ الحساب. أصدر له رابط التفعيل من صفحة الحساب."
                redirectTo="/admin/users/"
              >
                <FieldGrid>
                  <Field label="اسم المستخدم" hint="أحرف لاتينية صغيرة وأرقام و . _ - (3 أحرف على الأقل). يمكنه أيضًا الدخول برقم العضوية.">
                    <input name="username" required dir="ltr" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,63}" className={inputClass} />
                  </Field>
                  <Field label="الاسم الظاهر">
                    <input name="displayName" required maxLength={100} defaultValue={member.fullName} className={inputClass} />
                  </Field>
                  <Field label="البريد الإلكتروني (اختياري)">
                    <input name="email" type="email" dir="ltr" maxLength={200} className={inputClass} />
                  </Field>
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          ) : (
            <Empty>لا حساب لهذا العضو.</Empty>
          )}
        </Section>
      )}
    </div>
  );
}
