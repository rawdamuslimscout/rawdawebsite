import { requireActor } from "@/lib/session";
import { getDraftReview } from "@/modules/registry";
import { load } from "../../_registry/load";
import { ActionForm } from "../../_registry/forms";
import { TextField } from "../../_registry/profile-fields";
import { Badge, Empty, Facts, PageHeader, Section } from "../../_registry/ui";
import { publishDraftAction } from "../actions";
import { ChangesList } from "../changes";

export const dynamic = "force-dynamic";

/**
 * Review before publishing (03 §4): the draft's problems (publishing is
 * refused while there are any) and its impact on the members, computed on the
 * real data without changing anything, and (13d) what it changes in the form.
 * Publishing needs profile-config.publish.
 */
export default async function ProfileConfigPublishPage() {
  const actor = await requireActor();
  const review = await load(() => getDraftReview(actor));
  const { impact } = review;
  const newly = impact.newlyIncomplete.reduce((n, s) => n + s.members, 0);
  return (
    <div>
      <PageHeader
        title={`مراجعة المسودّة رقم ${review.draft.number} ونشرها`}
        back={{ href: "/admin/profile-config", label: "استمارة الملف" }}
        subtitle={`تحلّ محلّ النسخة المنشورة رقم ${review.published.number}. لا تتغيّر أيّ قيمة محفوظة لعضو عند النشر.`}
      />

      <Section title="المشكلات" description="يُمنع النشر ما دامت هناك مشكلات.">
        {review.problems.length === 0 ? (
          <p className="text-sm text-emerald-700">لا مشكلات.</p>
        ) : (
          <ul className="list-disc space-y-1 ps-5 text-sm text-red-700">
            {review.problems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="ما الذي يتغيّر" description={`في الاستمارة، مقارنة بالنسخة المنشورة رقم ${review.published.number}.`}>
        <ChangesList sections={review.changes} empty="لا تغيير في الاستمارة بعد." />
      </Section>

      <Section title="الأثر على الأعضاء" description={`محسوب على بيانات ${impact.members} عضوًا الآن، دون أيّ تعديل.`}>
        <Facts
          items={[
            { label: "أعضاء تنقصهم حقول مطلوبة جديدة", value: String(newly) },
            { label: "أقسام موثّقة صار فيها نقص (تبقى موثّقة)", value: String(impact.verifiedNowIncomplete) },
            { label: "قيم محفوظة لن تظهر (حقل معطّل، خيار معطّل، أو شرط)", value: String(impact.hiddenValues) },
            { label: "ملفّات موثّقة تعود إلى المراجعة (قسم جديد، أو قسم عاد يُطلب فيه حقل)", value: String(impact.filesBackToReview) },
          ]}
        />
        {impact.newlyIncomplete.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {impact.newlyIncomplete.map((s) => (
              <li key={s.section}>
                <Badge tone="amber">{s.section}</Badge> {s.members} عضوًا
              </li>
            ))}
          </ul>
        )}
        {impact.notAsked.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-semibold text-brand-ink">حقول أساسية لن تُطلب بعد النشر (تبقى قيمها المحفوظة ظاهرة للاطّلاع فقط):</p>
            <ul className="mt-1 space-y-1 text-sm">
              {impact.notAsked.map((n) => (
                <li key={n.key}>
                  <Badge tone="gray">{n.field}</Badge> {n.members ? `قيم محفوظة لـ${n.members} عضوًا` : "لا قيم محفوظة"}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title="النشر">
        {!review.can.publish ? (
          <Empty>النشر لمن يملك صلاحية «نشر استمارة الملف».</Empty>
        ) : review.problems.length > 0 ? (
          <Empty>أصلح المشكلات أولًا.</Empty>
        ) : (
          <ActionForm
            action={publishDraftAction}
            submitLabel={`نشر النسخة رقم ${review.draft.number}`}
            success="نُشرت الاستمارة الجديدة."
            confirm="تصبح هذه المسودّة الاستمارة المعتمدة لكلّ الأعضاء، وتُحفظ النسخة السابقة في السجلّ. متابعة؟"
          >
            <TextField name="notes" label="ملاحظة على هذه النسخة (اختيارية)" max={500} />
          </ActionForm>
        )}
      </Section>
    </div>
  );
}
