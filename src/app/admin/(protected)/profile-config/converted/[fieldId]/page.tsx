import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getConvertedValuesScreen } from "@/modules/registry";
import { FIELD_TYPE_LABELS } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm } from "../../../_registry/forms";
import { Badge, Empty, Facts, PageHeader, Section, Table } from "../../../_registry/ui";
import { convertValuesAction } from "../../actions";

export const dynamic = "force-dynamic";

/**
 * Changing a custom field's type, step 2 (increment 13d): once the new field
 * is published, each member's content of the old field, converted, moves
 * into it. Shown first, value by value; only members whose old value the
 * reader may read and whose new field they may write; a new field already
 * filled is never overwritten; what doesn't convert is listed by member, to
 * be entered by hand. Can be run again.
 */
export default async function ConvertedValuesPage({ params }: { params: Promise<{ fieldId: string }> }) {
  const actor = await requireActor();
  const { fieldId } = await params;
  const screen = await load(() => getConvertedValuesScreen(actor, fieldId));
  const { source, target, counts } = screen;
  const toMove = counts.values + counts.responses;

  return (
    <div>
      <PageHeader
        title={`نقل القيم إلى «${target.labelAr}»`}
        back={{ href: "/admin/profile-config", label: "استمارة الملف" }}
        subtitle={`من «${source.labelAr}» (${FIELD_TYPE_LABELS[source.dataType]}) إلى «${target.labelAr}» (${FIELD_TYPE_LABELS[target.dataType]})، في قسم «${target.section}». تبقى القيم الأصلية في الحقل القديم كما هي.`}
      />

      <Section title="الحال الآن" description="لمن تطّلع على قيمته القديمة وتعدّل الحقل الجديد في ملفّه فقط.">
        <Facts
          items={[
            { label: "قيم تُنقل", value: String(counts.values) },
            { label: "إجابات صريحة تُنقل («غير معروف»، «لا ينطبق»)", value: String(counts.responses) },
            { label: "لا تتحوّل (تُدخل باليد)", value: String(counts.unconvertible) },
            { label: "في الحقل الجديد قيمة أو إجابة من قبل (لا تُستبدل)", value: String(counts.filled) },
            { label: "ليست لك (لا تطّلع على القديم أو لا تعدّل الجديد)", value: String(counts.notYours) },
          ]}
        />
      </Section>

      {toMove > 0 && (
        <Section title="ما يُنقل" description="كلّ محتوى محفوظ وما يصير إليه، مع عدد الأعضاء. تُقرأ التواريخ باليوم أوّلًا (12/3/2015 هو 12 آذار 2015).">
          <Table head={["في الحقل القديم", "في الحقل الجديد", "الأعضاء"]}>
            {screen.preview.map((p, i) => (
              <tr key={i} className="border-b border-brand-purple/5">
                <td className="px-2 py-2">{p.from}</td>
                <td className="px-2 py-2">{p.to}</td>
                <td className="px-2 py-2">{p.members}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      <Section title="النقل">
        {!screen.ready ? (
          <Empty>تُنقل القيم بعد نشر الاستمارة التي يُطلب فيها الحقل الجديد ولا يُطلب القديم.</Empty>
        ) : !screen.protectedEnough ? (
          <Empty>
            الحقل الجديد أقلّ حماية من القديم (حساسيته، أو الأدوار التي تطّلع عليه أو تعدّله): اجعل حمايته مثل القديم على الأقل في مسودّة وانشرها، ثم انقل القيم.
          </Empty>
        ) : toMove === 0 ? (
          <Empty>لا شيء يُنقل الآن.</Empty>
        ) : (
          <ActionForm
            action={convertValuesAction.bind(null, target.id)}
            submitLabel={`نقل ${toMove} قيمة`}
            success="نُقلت القيم. ما لا يتحوّل باقٍ أدناه."
            confirm={`تُحفظ ${toMove} قيمة في الحقل الجديد، كلّ واحدة تعديلًا لقسم العضو باسمك (يعود القسم الموثّق إلى المراجعة). تبقى القيم القديمة كما هي. متابعة؟`}
          />
        )}
      </Section>

      <Section title="ما لا يتحوّل" description="يُدخله شخص بيده في ملفّ العضو، بعد قراءة القيمة القديمة.">
        {screen.unconvertible.length === 0 ? (
          <Empty>لا شيء.</Empty>
        ) : (
          <Table head={["العضو", "الرقم", "في الحقل القديم", ""]}>
            {screen.unconvertible.map((u) => (
              <tr key={u.memberId} className="border-b border-brand-purple/5">
                <td className="px-2 py-2">{u.fullName}</td>
                <td className="px-2 py-2" dir="ltr">
                  {u.memberCode}
                </td>
                <td className="px-2 py-2">{u.value}</td>
                <td className="px-2 py-2">
                  <Link href={`/admin/members/${u.memberId}/${target.page}`} className="text-brand-purple underline">
                    فتح الملف
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
        )}
        {counts.unconvertible > 0 && (
          <p className="mt-2 text-xs text-brand-ink/60">
            <Badge tone="gray">{counts.unconvertible}</Badge> يبقى كلّ منها في الحقل القديم، ويظهر للاطّلاع في صفحة «معلومات إضافية» للعضو.
          </p>
        )}
      </Section>
    </div>
  );
}
