import { requireActor } from "@/lib/session";
import { getDocumentRetentionScreen } from "@/modules/registry";
import { DOCUMENT_CATEGORY_LABELS, formatDateTime } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Badge, Empty, Field, PageHeader, Section, Table, inputClass } from "../_registry/ui";
import { purgeDocumentAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Retention of medical documents (question 10): once a member's membership
 * has ended for 2 years, their medical documents may be purged. The file is
 * deleted from storage; the document's row stays, marked purged, with who,
 * when and why. Purging is a decision made here, never automatic. The list
 * names no file or title.
 */
export default async function DocumentRetentionPage() {
  const actor = await requireActor();
  const { rows, retentionYears, canReadHealth } = await load(() => getDocumentRetentionScreen(actor));

  return (
    <div>
      <PageHeader title="إتلاف الوثائق الطبية" back={{ href: "/admin", label: "الرئيسية" }} />
      <Section
        title={`وثائق انتهت مدّة حفظها (${retentionYears} سنتان بعد انتهاء العضوية)`}
        description="يُحذف الملف نهائيًا من التخزين، ويبقى سجلّ الوثيقة مع اسم من أتلفها وتاريخه والسبب. تبقى الوثائق الكشفية (الرتب والدرجات والدورات) محفوظة ولا تظهر هنا."
      >
        {!canReadHealth ? (
          <Empty>يتطلّب الإتلاف صلاحية «إتلاف الوثائق» وصلاحية «عرض البيانات الصحية» معًا على العضو، ولا تملك الثانية.</Empty>
        ) : rows.length === 0 ? (
          <Empty>لا توجد وثائق انتهت مدّة حفظها.</Empty>
        ) : (
          <Table head={["العضو", "انتهاء العضوية", "الوثيقة", "رُفعت", ""]}>
            {rows.map((r) => (
              <tr key={r.documentId} className="align-top">
                <td className="px-3 py-3">
                  {r.member.fullName}{" "}
                  <Badge>
                    <span dir="ltr">{r.member.memberCode}</span>
                  </Badge>
                </td>
                <td className="px-3 py-3" dir="ltr">
                  {r.endedOn}
                </td>
                <td className="px-3 py-3">{DOCUMENT_CATEGORY_LABELS[r.category]}</td>
                <td className="px-3 py-3">{formatDateTime(r.uploadedAt)}</td>
                <td className="px-3 py-3">
                  <Disclosure label="إتلاف" variant="danger">
                    <ActionForm
                      action={purgeDocumentAction.bind(null, r.member.id, r.documentId)}
                      submitLabel="إتلاف الملف نهائيًا"
                      variant="danger"
                      success="أُتلف الملف."
                      confirm="سيُحذف الملف نهائيًا ولا يمكن استرجاعه. متابعة؟"
                    >
                      <Field label="السبب">
                        <input name="reason" required maxLength={500} defaultValue="انتهت مدّة الحفظ" className={inputClass} />
                      </Field>
                    </ActionForm>
                  </Disclosure>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
