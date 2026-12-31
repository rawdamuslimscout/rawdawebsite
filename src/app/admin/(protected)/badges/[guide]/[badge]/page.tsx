import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getBadgeHolders, getBadgeScreen } from "@/modules/registry";
import { formatDay } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Check, TextField } from "../../../_registry/profile-fields";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { addBadgeRequirementAction, updateBadgeAction, updateBadgeRequirementAction } from "../../actions";
import { BadgePicture, ruleText } from "../../parts";

export const dynamic = "force-dynamic";

type Screen = Awaited<ReturnType<typeof getBadgeScreen>>;
type Requirement = Screen["requirements"][number];

/** The fields of a requirement, new or corrected. */
function RequirementFields({ value, badges }: { value?: Requirement; badges: Screen["options"]["badges"] }) {
  // The badge it asks for stays selectable even if it is from another guide.
  const current = value?.requiresBadge;
  const options = current && !badges.some((b) => b.id === current.id) ? [{ id: current.id, nameAr: current.nameAr, isActive: current.isActive }, ...badges] : badges;
  return (
    <>
      <Field label="النصّ">
        <textarea name="textAr" required maxLength={1000} rows={3} defaultValue={value?.textAr ?? ""} className={inputClass} />
      </Field>
      <Field label="البنود (اختيارية)" hint="بندٌ في كلّ سطر، بالترتيب.">
        <textarea name="items" rows={3} defaultValue={value?.items.join("\n") ?? ""} className={inputClass} />
      </Field>
      <Field label="يطلب شارة (اختياري)" hint="مثل «يحصل على شارة سباح». يُعلَّم المتطلب يدويًّا كغيره، وتظهر الشارة المطلوبة بجانبه.">
        <select name="requiresBadgeId" defaultValue={current?.id ?? ""} className={inputClass}>
          <option value="">لا</option>
          {options.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nameAr}
              {b.isActive ? "" : " (مخفيّة)"}
            </option>
          ))}
        </select>
      </Field>
      <Check name="isCompulsory" label="إلزامي: من ضمن العدد المطلوب للحصول على الشارة" checked={value?.isCompulsory} />
    </>
  );
}

/** One badge: picture, rule, requirements as printed; whoever keeps the catalogue corrects them here. */
export default async function BadgePage({ params }: { params: Promise<{ guide: string; badge: string }> }) {
  const actor = await requireActor();
  const { guide: guideKey, badge: slug } = await params;
  const { guide, badge, requirements, requiredBy, options, can } = await load(() => getBadgeScreen(actor, guideKey, slug));
  const holders = await load(() => getBadgeHolders(actor, badge.id));
  const path = [badge.id, guide.key, badge.slug] as const;
  const passOptions = Array.from({ length: Math.max(badge.activeRequirements, badge.passCount ?? 0) }, (_, i) => i + 1);

  return (
    <div>
      <PageHeader
        title={badge.nameAr}
        back={{ href: `/admin/badges/${guide.key}`, label: guide.titleAr }}
        subtitle={[badge.group?.labelAr, badge.page ? `ص ${badge.page} من الدليل` : null].filter(Boolean).join(" · ") || undefined}
      >
        {badge.origin === "TROOP" && <Badge tone="green">شارة الفوج</Badge>}
        {!badge.isActive && <Badge tone="gray">مخفيّة: لا تُختار</Badge>}
      </PageHeader>

      <Section title="الشارة">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <BadgePicture src={badge.pictureUrl} alt={badge.nameAr} size="lg" />
          <div className="min-w-0 flex-1 space-y-4">
            <Facts
              items={[
                { label: "الدليل", value: guide.titleAr },
                { label: "المجموعة", value: badge.group?.labelAr },
                { label: "القاعدة", value: ruleText(badge.passCount, badge.activeRequirements) },
                { label: "الإلزامية", value: badge.compulsory.length ? badge.compulsory.map((n) => `رقم ${n}`).join("، ") : null },
                ...(badge.group?.medal ? [{ label: "الوسام", value: `${badge.group.medal.nameAr}: بعد ${badge.group.medal.badgeCount} شارات من المجموعة` }] : []),
                { label: "المصدر", value: badge.origin === "TROOP" ? "الفوج" : `الدليل${badge.page ? `، ص ${badge.page}` : ""}` },
              ]}
            />
            {badge.introAr && <p className="text-sm leading-7 text-brand-ink/80">{badge.introAr}</p>}
            {badge.notesAr && (
              <p className="whitespace-pre-line rounded-xl bg-warn-soft px-4 py-3 text-sm leading-6 text-warn">{badge.notesAr}</p>
            )}
          </div>
        </div>
      </Section>

      <Section
        title="المتطلبات"
        description="كما في الدليل. «إلزامي»: من ضمن العدد المطلوب للحصول على الشارة."
        actions={
          can.manage && (
            <Disclosure label="متطلب جديد" variant="primary">
              <ActionForm action={addBadgeRequirementAction.bind(null, ...path)} submitLabel="إضافة" success="أُضيف المتطلب.">
                <RequirementFields badges={options.badges} />
              </ActionForm>
            </Disclosure>
          )
        }
      >
        {requirements.length === 0 ? (
          <Empty>لا متطلبات بعد.</Empty>
        ) : (
          <ol className="space-y-3">
            {requirements.map((r) => (
              <li key={r.id} className={`rounded-xl border p-4 ${r.isActive ? "border-brand-purple/10" : "border-quiet-line bg-quiet-soft/60"}`}>
                <div className="flex gap-3">
                  <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-brand-purple-tint px-2 text-xs font-bold text-brand-purple">
                    {r.printed || "•"}
                  </span>
                  <div className={`min-w-0 flex-1 ${r.isActive ? "" : "opacity-70"}`}>
                    <p className="text-sm leading-7 text-brand-ink">{r.textAr}</p>
                    {r.items.length > 0 && (
                      <ul className="mt-1 list-disc space-y-1 pr-5 text-sm leading-6 text-brand-ink/80">
                        {r.items.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {r.isCompulsory && <Badge tone="amber">إلزامي</Badge>}
                      {r.requiresBadge && (
                        <span className="text-xs text-brand-ink/65">
                          يطلب شارة{" "}
                          <Link href={`/admin/badges/${r.requiresBadge.guideKey}/${r.requiresBadge.slug}`} className="font-semibold text-brand-turquoise-dark hover:underline">
                            {r.requiresBadge.nameAr}
                          </Link>
                        </span>
                      )}
                      {!r.isActive && <Badge tone="gray">مخفيّ: لا يُحتسب</Badge>}
                    </div>
                  </div>
                </div>
                {can.manage && (
                  <div className="mt-3">
                    <Disclosure label="تعديل">
                      <ActionForm action={updateBadgeRequirementAction.bind(null, r.id, guide.key, badge.slug)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                        <RequirementFields value={r} badges={options.badges} />
                        <Field label="في الشارة">
                          <select name="isActive" defaultValue={String(r.isActive)} className={inputClass}>
                            <option value="true">يُحتسب</option>
                            <option value="false">مخفيّ: لا يُحتسب</option>
                          </select>
                        </Field>
                      </ActionForm>
                    </Disclosure>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>

      {requiredBy.length > 0 && (
        <Section title="تطلبها شارات أخرى" description="شارات أحد متطلباتها الحصول على هذه الشارة.">
          <ul className="flex flex-wrap gap-2">
            {requiredBy.map((b) => (
              <li key={`${b.guideKey}.${b.slug}`}>
                <Link href={`/admin/badges/${b.guideKey}/${b.slug}`} className="inline-flex rounded-full bg-brand-purple-tint px-3 py-1 text-sm font-semibold text-brand-purple hover:underline">
                  {b.nameAr}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {holders && (
        <Section
          title={`حصلوا عليها (${holders.earned.length})`}
          description={`بين الأعضاء الذين تطّلع على ملفاتهم.${holders.inProgress ? ` يعمل عليها الآن ${holders.inProgress}.` : ""}`}
        >
          {holders.earned.length === 0 ? (
            <Empty>لم يحصل عليها أحد بعد.</Empty>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {holders.earned.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-brand-purple/10 px-3 py-2 text-sm">
                  <Link href={`/admin/members/${m.id}/badges`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                    {m.fullName}
                  </Link>
                  <span className="text-xs text-brand-ink/60" dir="ltr">
                    {formatDay(m.earnedOn)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {can.manage && (
        <Section title="تعديل الشارة" description="لا تُحذف شارة: تُخفى فلا تُختار بعد ذلك. تصحيح النصّ يظهر في كلّ مكان.">
          <ActionForm action={updateBadgeAction.bind(null, ...path)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
            <FieldGrid>
              <TextField name="nameAr" label="الاسم" value={badge.nameAr} max={100} required />
              {options.groups.length > 0 && (
                <Field label="المجموعة">
                  <select name="groupId" defaultValue={badge.group?.id ?? ""} className={inputClass}>
                    <option value="">بلا مجموعة</option>
                    {options.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.labelAr}
                        {g.isActive ? "" : " (مخفيّة)"}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="القاعدة" hint="العدد المطلوب من المتطلبات المعتمدة، وفيها الإلزامية.">
                <select name="passCount" defaultValue={badge.passCount === null ? "all" : String(badge.passCount)} className={inputClass}>
                  <option value="all">كلّ المتطلبات</option>
                  {passOptions.map((n) => (
                    <option key={n} value={n}>
                      {n} من {badge.activeRequirements}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="الترتيب">
                <input name="order" type="number" min={0} max={100000} defaultValue={badge.order} dir="ltr" className={inputClass} />
              </Field>
              <Field label="في الدليل">
                <select name="isActive" defaultValue={String(badge.isActive)} className={inputClass}>
                  <option value="true">تُعرض وتُختار</option>
                  <option value="false">مخفيّة: لا تُختار</option>
                </select>
              </Field>
            </FieldGrid>
            <Field label="المقدّمة">
              <textarea name="introAr" maxLength={500} rows={2} defaultValue={badge.introAr} className={inputClass} />
            </Field>
            <Field label="ملاحظات الدليل">
              <textarea name="notesAr" maxLength={1000} rows={2} defaultValue={badge.notesAr} className={inputClass} />
            </Field>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
