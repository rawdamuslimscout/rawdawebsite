import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getActivitiesScreen } from "@/modules/registry";
import { formatDay } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Badge, Empty, Field, inputClass, PageHeader, Pager, Section, Table } from "../_registry/ui";
import { buttonClass } from "../_registry/buttons";
import { createActivityAction } from "./actions";
import { ActivityFields, placeLabel, whenLabel } from "./fields";

export const dynamic = "force-dynamic";

type Summary = Awaited<ReturnType<typeof getActivitiesScreen>>["upcoming"][number];

function ActivityTable({ rows }: { rows: Summary[] }) {
  return (
    <Table head={["التاريخ", "النشاط", "النوع", "لمن", ""]}>
      {rows.map((a) => (
        <tr key={a.id} className={a.cancelled ? "opacity-60" : undefined}>
          <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
            {whenLabel(a)}
          </td>
          <td className="px-2 py-2.5">
            <Link href={`/admin/scouting-activities/${a.id}`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
              {a.title}
            </Link>
            {a.location && <span className="ms-2 text-xs text-brand-ink/55">{a.location}</span>}
          </td>
          <td className="px-2 py-2.5">{a.typeLabel}</td>
          <td className="px-2 py-2.5">{placeLabel(a)}</td>
          <td className="px-2 py-2.5">{a.cancelled && <Badge tone="gray">ملغى</Badge>}</td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * «الأنشطة والحضور» (increment 7a): the activities the reader may see,
 * upcoming first, then past ones by period, unit and type. The secretaries
 * create them here; attendance is taken on each activity's page, day by day.
 */
export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const filter = { from: sp.from, to: sp.to, unitId: sp.unit, typeId: sp.type, page: Number(sp.page) || 1 };
  const { today, upcoming, past, types, units, can } = await load(() => getActivitiesScreen(actor, filter));
  const todayKey = formatDay(today);
  const query = (page: number) =>
    `/admin/scouting-activities?${new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), ...(sp.unit ? { unit: sp.unit } : {}), ...(sp.type ? { type: sp.type } : {}), page: String(page) })}`;

  return (
    <div>
      <PageHeader
        title="الأنشطة والحضور"
        subtitle="أنشطة الفوج ووحداته ومجموعاته. افتح نشاطًا لتسجيل الحضور يومًا بيوم. لا تظهر إلا الأنشطة والأعضاء الذين يشملهم دورك."
      >
        <Link href="/admin/scouting-activities/summary" className={buttonClass("secondary")}>
          ملخّص الحضور
        </Link>
        {can.manageTypes && (
          <Link href="/admin/scouting-activities/types" className={buttonClass("secondary")}>
            أنواع الأنشطة
          </Link>
        )}
      </PageHeader>

      {can.create && (
        <div className="mb-6">
          <Disclosure label="نشاط جديد" variant="primary">
            <ActionForm action={createActivityAction} submitLabel="إنشاء النشاط" success="أُنشئ النشاط." redirectTo="/admin/scouting-activities/">
              <Field label="لمن النشاط" hint="الاجتماع الأسبوعي نشاطٌ لوحدته، يُنشأ لكلّ أسبوع.">
                <select name="place" required defaultValue="" className={inputClass}>
                  <option value="" disabled>
                    اختر
                  </option>
                  {can.create.troop && <option value="TROOP">الفوج</option>}
                  {can.create.units.length > 0 && (
                    <optgroup label="الوحدات">
                      {can.create.units.map((u) => (
                        <option key={u.id} value={`UNIT:${u.id}`}>
                          {u.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {can.create.groups.length > 0 && (
                    <optgroup label="المجموعات">
                      {can.create.groups.map((g) => (
                        <option key={g.id} value={`GROUP:${g.id}`}>
                          {g.name} ({g.unitTitle})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </Field>
              <ActivityFields
                types={types.filter((t) => t.isActive)}
                units={can.create.troop ? { all: can.create.units, checked: [] } : null}
                today={todayKey}
              />
            </ActionForm>
          </Disclosure>
        </div>
      )}

      <Section title="القادمة والجارية" description="الأنشطة التي لم ينتهِ آخر أيامها بعد.">
        {upcoming.length === 0 ? <Empty>لا أنشطة قادمة.</Empty> : <ActivityTable rows={upcoming} />}
      </Section>

      <Section title="السابقة">
        <Form action="" className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="من">
            <input name="from" type="date" defaultValue={sp.from ?? ""} className={inputClass} />
          </Field>
          <Field label="إلى">
            <input name="to" type="date" defaultValue={sp.to ?? ""} className={inputClass} />
          </Field>
          <Field label="الوحدة">
            <select name="unit" defaultValue={sp.unit ?? ""} className={inputClass}>
              <option value="">الكلّ</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="النوع">
            <select name="type" defaultValue={sp.type ?? ""} className={inputClass}>
              <option value="">الكلّ</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.labelAr}
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" className={buttonClass("secondary")}>
            عرض
          </button>
        </Form>
        {past.rows.length === 0 ? <Empty>لا أنشطة سابقة بهذه الشروط.</Empty> : <ActivityTable rows={past.rows} />}
        <Pager page={past.page} pageSize={past.pageSize} total={past.total} href={query} />
      </Section>
    </div>
  );
}
