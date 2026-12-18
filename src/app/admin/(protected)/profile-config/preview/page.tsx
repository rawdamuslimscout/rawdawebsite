import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getConfigPreview } from "@/modules/registry";
import { ANSWER_LABELS, FIELD_TYPE_LABELS, OPERATOR_LABELS, SENSITIVITY_LABELS, formCategoriesLabel } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { Badge, PageHeader, Section, inputClass } from "../../_registry/ui";
import { buttonClass } from "../../_registry/buttons";

export const dynamic = "force-dynamic";

type Preview = Awaited<ReturnType<typeof getConfigPreview>>;
type PreviewField = Preview["sections"][number]["fields"][number];

/** A field as an empty form would show it; nothing can be saved here. */
function Sample({ field: f }: { field: PreviewField }) {
  if (f.dataType === "FILE") return <p className="text-xs text-brand-ink/55">ملف: يُرفع من صفحة الوثائق في ملفّ العضو، ويتحقّق منه شخص آخر.</p>;
  if (f.source === "CORE") return <p className="text-xs text-brand-ink/55">حقل أساسي: يُعبَّأ في صفحته من ملفّ العضو.</p>;
  switch (f.dataType) {
    case "LONG_TEXT":
      return <textarea disabled rows={2} className={inputClass} />;
    case "SINGLE_SELECT":
    case "MULTI_SELECT":
      return (
        <div className="flex flex-wrap gap-3 text-sm">
          {f.options.filter((o) => o.isActive).map((o) => (
            <label key={o.key} className="flex items-center gap-1.5">
              <input type={f.dataType === "MULTI_SELECT" ? "checkbox" : "radio"} disabled className="h-4 w-4" />
              {o.labelAr}
            </label>
          ))}
        </div>
      );
    case "ANSWER":
      return (
        <select disabled className={inputClass}>
          <option>نعم / لا / لا أعرف</option>
        </select>
      );
    case "DATE":
      return <input type="date" disabled className={inputClass} />;
    case "DATETIME":
      return <input type="datetime-local" disabled className={inputClass} />;
    default:
      return <input disabled className={inputClass} />;
  }
}

/**
 * The form of a member's profile under the draft (or the published version):
 * every enabled section and field with its rules, for a check before
 * publishing. Nothing is saved from this page.
 */
export default async function ProfileConfigPreviewPage({ searchParams }: { searchParams: Promise<{ which?: string }> }) {
  const actor = await requireActor();
  const which = (await searchParams).which === "draft" ? "draft" : "published";
  const preview = await load(() => getConfigPreview(actor, which));
  return (
    <div>
      <PageHeader
        title={`معاينة الاستمارة: ${which === "draft" ? `المسودّة رقم ${preview.number}` : `النسخة المنشورة رقم ${preview.number}`}`}
        back={{ href: "/admin/profile-config", label: "استمارة الملف" }}
        subtitle="الأقسام والحقول المفعّلة كما تظهر في ملفّ عضو فارغ. الحقل الذي له شرط يظهر للعضو عند تحقّق شرطه فقط، والقسم أو الحقل المحدّد بفئات يُطلب ممّن ينتمي إليها فقط."
      >
        <Link href={which === "draft" ? "/admin/profile-config/preview" : "/admin/profile-config/preview?which=draft"} className={buttonClass("secondary")}>
          {which === "draft" ? "معاينة المنشورة" : "معاينة المسودّة"}
        </Link>
      </PageHeader>
      {preview.sections.map((s) => (
        <Section
          key={s.key}
          title={s.labelAr}
          description={s.descriptionAr || undefined}
          actions={s.categories.length > 0 ? <Badge tone="amber">يُطلب من: {formCategoriesLabel(s.categories, preview.stages)}</Badge> : null}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {s.fields.map((f) => (
              <div key={f.key}>
                <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-brand-ink/80">
                  {f.labelAr}
                  {f.isRequired && <Badge tone="green">مطلوب</Badge>}
                  <Badge tone="gray">{FIELD_TYPE_LABELS[f.dataType]}</Badge>
                  <Badge tone="gray">{SENSITIVITY_LABELS[f.sensitivity]}</Badge>
                  {f.categories.length > 0 && <Badge tone="amber">يُطلب من: {formCategoriesLabel(f.categories, preview.stages)}</Badge>}
                </p>
                <Sample field={f} />
                {f.helpAr && <p className="mt-1 text-xs text-brand-ink/55">{f.helpAr}</p>}
                {f.defaultValue !== null && (
                  <p className="mt-1 text-xs text-brand-ink/60">
                    القيمة الافتراضية:{" "}
                    {f.dataType === "SINGLE_SELECT" || f.dataType === "MULTI_SELECT"
                      ? f.defaultValue
                          .split(",")
                          .map((k) => f.options.find((o) => o.key === k)?.labelAr ?? k)
                          .join("، ")
                      : f.dataType === "ANSWER"
                        ? ANSWER_LABELS[f.defaultValue as keyof typeof ANSWER_LABELS]
                        : f.defaultValue}
                  </p>
                )}
                {f.conditions.length > 0 && (
                  <p className="mt-1 text-xs text-amber-800">
                    يظهر عندما: {f.conditions.map((c) => `${c.dependsOnKey} ${OPERATOR_LABELS[c.operator]} ${c.values.join(" أو ")}`).join("، و")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Section>
      ))}
    </div>
  );
}
