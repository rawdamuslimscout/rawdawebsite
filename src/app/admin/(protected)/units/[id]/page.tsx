import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getUnitScreen } from "@/modules/registry";
import { GENDER_LABELS, POSITION_CATEGORY_LABELS, POSITION_LEVEL_LABELS, formatDay } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { buttonClass } from "../../_registry/buttons";
import { PositionFields } from "../../_registry/PositionFields";
import { Badge, Empty, Facts, Field, FieldGrid, PageHeader, Section, Table, inputClass } from "../../_registry/ui";
import {
  archiveGroupAction,
  archivePositionAction,
  createGroupAction,
  createPositionAction,
  deletePositionAction,
  renameGroupAction,
  restoreGroupAction,
  setUnitGenderAction,
  updatePositionAction,
} from "../../positions/actions";
import { setUnitBadgeGuideAction } from "../../badges/actions";

export const dynamic = "force-dynamic";

/** One unit: its groups, its own positions and who holds which position now. */
export default async function UnitPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { unit, badgeGuide, badgeGuides, groups, positions, appointments, stages, can } = await load(() => getUnitScreen(actor, id));
  const groupTerm = unit.groupTerm ?? "مجموعة";

  return (
    <div>
      <PageHeader
        title={unit.title}
        back={{ href: "/admin/units", label: "الوحدات والمجموعات" }}
        subtitle={[unit.term, unit.stage].filter(Boolean).join(" — ") || undefined}
      >
        <Link href={`/admin/members?unit=${unit.id}`} className={buttonClass("secondary")}>
          أعضاء الوحدة
        </Link>
        <Link href={`/admin/units/${unit.id}/badges`} className={buttonClass("secondary")}>
          سجلّ التقدّم الشخصي
        </Link>
        {can.readLetters && (
          <Link href={`/admin/letters/unit-${unit.id}`} className={buttonClass("secondary")}>
            الصادر والوارد
          </Link>
        )}
        {can.readMeetings && (
          <Link href={`/admin/meetings/unit-${unit.id}`} className={buttonClass("secondary")}>
            محاضر المجلس
          </Link>
        )}
        {can.setOffices && (
          <Link href={`/admin/offices?place=unit:${unit.id}`} className={buttonClass("secondary")}>
            صلاحيات المهامّ
          </Link>
        )}
      </PageHeader>

      <Section title="الوحدة">
        <Facts
          items={[
            { label: "المرحلة", value: unit.stage },
            { label: "اسم الوحدة في مرحلتها", value: unit.term },
            { label: "جنس الأعضاء", value: unit.gender ? GENDER_LABELS[unit.gender] : "مختلطة / غير محدّد" },
            {
              label: "دليل الشارات",
              value: badgeGuide && (
                <>
                  <Link href={`/admin/badges/${badgeGuide.key}`} className="font-semibold text-brand-turquoise-dark hover:underline">
                    {badgeGuide.titleAr}
                  </Link>
                  <span className="text-brand-ink/55">{badgeGuide.own ? " (محدَّد للوحدة)" : " (دليل المرحلة)"}</span>
                </>
              ),
            },
          ]}
        />
        {can.setGender && (
          <div className="mt-4">
            <Disclosure label="تحديد جنس الوحدة">
              <ActionForm action={setUnitGenderAction.bind(null, unit.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                <Field label="الجنس" hint="تُقترح به الوحدة عند قبول طلب انتساب، ويُنبَّه به عند تنسيب عضو من الجنس الآخر. لا يمنع شيئًا.">
                  <select name="gender" defaultValue={unit.gender ?? ""} className={inputClass}>
                    <option value="">مختلطة / غير محدّد</option>
                    <option value="MALE">ذكور</option>
                    <option value="FEMALE">إناث</option>
                  </select>
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
        {can.setBadgeGuide && (
          <div className="mt-4">
            <Disclosure label="تحديد دليل الشارات">
              <ActionForm action={setUnitBadgeGuideAction.bind(null, unit.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                <Field label="الدليل" hint="يختار أعضاء الوحدة شاراتهم من هذا الدليل. وحدة المتقدّم: دليل الكشاف المتقدم.">
                  <select name="guideId" defaultValue={badgeGuide?.own ? badgeGuide.id : ""} className={inputClass}>
                    <option value="">دليل المرحلة</option>
                    {badgeGuides.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.titleAr}
                      </option>
                    ))}
                  </select>
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <Section
        title={`المجموعات (${groupTerm})`}
        actions={
          can.manageGroups && (
            <Disclosure label={`إضافة ${groupTerm}`} variant="primary">
              <ActionForm action={createGroupAction.bind(null, unit.id)} submitLabel="إضافة" success="أُضيفت المجموعة.">
                <FieldGrid>
                  <Field label="الاسم">
                    <input name="name" required maxLength={80} className={inputClass} />
                  </Field>
                  <Field label="الوصف (اختياري)">
                    <input name="description" maxLength={500} className={inputClass} />
                  </Field>
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          )
        }
      >
        {groups.length === 0 ? (
          <Empty>لا توجد مجموعات بعد.</Empty>
        ) : (
          <ul className="space-y-3">
            {groups.map((g) => (
              <li key={g.id} className={`rounded-xl border border-brand-purple/10 p-3 ${g.isActive ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link href={`/admin/members?unit=${unit.id}&group=${g.id}`} className="font-semibold text-brand-purple hover:underline">
                      {g.name}
                    </Link>{" "}
                    <Badge tone="gray">{g.members} أعضاء</Badge> {!g.isActive && <Badge tone="gray">مؤرشفة</Badge>}
                    {g.description && <p className="mt-1 text-xs text-brand-ink/55">{g.description}</p>}
                  </div>
                  {can.manageGroups && (
                    <div className="flex flex-wrap gap-2">
                      <Disclosure label="تعديل">
                        <ActionForm action={renameGroupAction.bind(null, g.id, unit.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <FieldGrid>
                            <Field label="الاسم">
                              <input name="name" required maxLength={80} defaultValue={g.name} className={inputClass} />
                            </Field>
                            <Field label="الوصف">
                              <input name="description" maxLength={500} defaultValue={g.description} className={inputClass} />
                            </Field>
                          </FieldGrid>
                        </ActionForm>
                      </Disclosure>
                      {g.isActive ? (
                        <ActionForm
                          action={archiveGroupAction.bind(null, g.id, unit.id)}
                          submitLabel="أرشفة"
                          variant="secondary"
                          confirm="تُؤرشف المجموعة (يجب أن تكون فارغة) ويبقى سجلّها. متابعة؟"
                          success="أُرشفت المجموعة."
                          className=""
                        />
                      ) : (
                        <ActionForm
                          action={restoreGroupAction.bind(null, g.id, unit.id)}
                          submitLabel="استعادة"
                          variant="secondary"
                          success="استُعيدت المجموعة."
                          className=""
                        />
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="من يشغل المهامّ الآن">
        {appointments.length === 0 ? (
          <Empty>لا توجد تكليفات حالية في هذه الوحدة.</Empty>
        ) : (
          <Table head={["المهمة", "العضو", "المجموعة", "منذ"]}>
            {appointments.map((a) => (
              <tr key={a.id}>
                <td className="px-2 py-2">{a.title}</td>
                <td className="px-2 py-2">
                  <Link href={`/admin/members/${a.member.id}`} className="font-semibold text-brand-purple hover:underline">
                    {a.member.fullName}
                  </Link>
                </td>
                <td className="px-2 py-2">{a.groupName ?? "—"}</td>
                <td className="px-2 py-2" dir="ltr">
                  {formatDay(a.startDate)}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section
        title="مهامّ خاصّة بالوحدة"
        description="إضافة إلى مهامّ الفوج المتاحة في كلّ الوحدات (تُدار من صفحة «المهامّ والمراحل»)."
        actions={
          can.managePositions && (
            <Disclosure label="إضافة مهمة للوحدة" variant="primary">
              <ActionForm action={createPositionAction.bind(null, unit.id)} submitLabel="إضافة" success="أُضيفت المهمة.">
                <PositionFields stages={stages} levels={["UNIT", "GROUP"]} />
              </ActionForm>
            </Disclosure>
          )
        }
      >
        {positions.length === 0 ? (
          <Empty>لا توجد مهامّ خاصّة بهذه الوحدة.</Empty>
        ) : (
          <ul className="space-y-3">
            {positions.map((p) => (
              <li key={p.id} className={`rounded-xl border border-brand-purple/10 p-3 ${p.isActive ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <strong>{p.displayTitle}</strong>
                  <Badge tone="gray">{POSITION_LEVEL_LABELS[p.level]}</Badge>
                  <Badge tone="gray">{POSITION_CATEGORY_LABELS[p.category]}</Badge>
                  {p.maxHolders !== null && <Badge tone="gray">حتى {p.maxHolders}</Badge>}
                  {!p.isActive && <Badge tone="gray">مؤرشفة</Badge>}
                </div>
                {can.managePositions && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Disclosure label="تعديل">
                      <ActionForm
                        action={updatePositionAction.bind(null, p.id, unit.id)}
                        submitLabel="حفظ"
                        success="تمّ الحفظ."
                        reset={false}
                      >
                        <PositionFields stages={stages} position={p} />
                      </ActionForm>
                    </Disclosure>
                    {p.isActive && (
                      <ActionForm
                        action={archivePositionAction.bind(null, p.id, unit.id)}
                        submitLabel="أرشفة"
                        variant="secondary"
                        confirm="لن يُكلَّف أحد بهذه المهمة بعد الآن، وتبقى التكليفات الحالية والسابقة. متابعة؟"
                        success="أُرشفت المهمة."
                        className=""
                      />
                    )}
                    {!p.used && (
                      <ActionForm
                        action={deletePositionAction.bind(null, p.id, unit.id)}
                        submitLabel="حذف"
                        variant="danger"
                        confirm="تُحذف هذه المهمة نهائيًا (لم يُكلَّف بها أحد). متابعة؟"
                        success="حُذفت المهمة."
                        className=""
                      />
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
