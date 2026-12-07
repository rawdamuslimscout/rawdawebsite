import { requireActor } from "@/lib/session";
import { getMembersScreen } from "@/modules/registry";
import { load } from "../../_registry/load";
import { ActionForm } from "../../_registry/forms";
import { Field, FieldGrid, PageHeader, Section, inputClass } from "../../_registry/ui";
import { NO_ACCESS_PATH } from "@/lib/session";
import { redirect } from "next/navigation";
import { createMemberAction } from "../actions";

export const dynamic = "force-dynamic";

/** Registers a member: a random member code is generated; placing them in a unit comes next, on their page. */
export default async function NewMemberPage() {
  const actor = await requireActor();
  const screen = await load(() => getMembersScreen(actor, { page: 1 }));
  if (!screen.can.create) redirect(NO_ACCESS_PATH);

  return (
    <div>
      <PageHeader
        title="تسجيل عضو جديد"
        subtitle="يُعطى العضو رقم عضوية عشوائيًا (مثل RF-1234-5678) لا يتغيّر. بعد الحفظ تنتقل إلى صفحته لتنسيبه إلى وحدة."
        back={{ href: "/admin/members", label: "الأعضاء" }}
      />
      <Section title="البيانات الأساسية">
        <ActionForm action={createMemberAction} submitLabel="تسجيل العضو" success="تمّ تسجيل العضو." redirectTo="/admin/members/">
          <FieldGrid>
            <Field label="الاسم الكامل">
              <input name="fullName" required maxLength={150} className={inputClass} />
            </Field>
            <Field label="الجنس">
              <select name="gender" defaultValue="" className={inputClass}>
                <option value="">غير محدّد</option>
                <option value="MALE">ذكر</option>
                <option value="FEMALE">أنثى</option>
              </select>
            </Field>
            {screen.can.createWithBirthDate && (
              <Field label="تاريخ الميلاد" hint="من البيانات الشخصية: لا يراه إلّا المخوّلون.">
                <input name="dateOfBirth" type="date" className={inputClass} />
              </Field>
            )}
            <Field label="رقم الجمعية" hint="إن وُجد. يختلف عن رقم العضوية في الفوج.">
              <input name="associationNumber" maxLength={50} className={inputClass} />
            </Field>
            <Field label="حالة النشاط">
              <select name="activityStatus" defaultValue="ACTIVE" className={inputClass}>
                <option value="ACTIVE">ناشط</option>
                <option value="INACTIVE">غير ناشط</option>
                <option value="AWAY">مسافر</option>
              </select>
            </Field>
          </FieldGrid>
        </ActionForm>
      </Section>
    </div>
  );
}
