import { requireActor } from "@/lib/session";
import { getVersionChanges } from "@/modules/registry";
import { SCHEMA_STATUS_LABELS, formatDateTime } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { Badge, Empty, PageHeader, Section } from "../../../_registry/ui";
import { ChangesList } from "../../changes";

export const dynamic = "force-dynamic";

/**
 * What a version of the form changed from the one before it (increment 13d,
 * 13 §4): names, order, fields asked or hidden, required rules, options,
 * conditions, access, categories, defaults, and the fields that replace
 * another with a new type. The form's configuration only, never a member's value.
 */
export default async function VersionChangesPage({ params }: { params: Promise<{ number: string }> }) {
  const actor = await requireActor();
  const { number } = await params;
  const v = await load(() => getVersionChanges(actor, Number(number)));
  const when = v.publishedAt ? `نُشرت ${formatDateTime(v.publishedAt)}` : `أُنشئت ${formatDateTime(v.createdAt)}`;

  return (
    <div>
      <PageHeader
        title={`ما الذي تغيّر في النسخة رقم ${v.number}`}
        back={{ href: "/admin/profile-config", label: "استمارة الملف" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={v.status === "PUBLISHED" ? "green" : v.status === "DRAFT" ? "amber" : "gray"}>{SCHEMA_STATUS_LABELS[v.status]}</Badge>
            <span>{when}.</span>
            {v.previous !== null && <span>مقارنة بالنسخة رقم {v.previous}.</span>}
          </span>
        }
      />
      {v.notes && (
        <Section title="ملاحظة النسخة">
          <p className="text-sm">{v.notes}</p>
        </Section>
      )}
      <Section title="التغييرات">
        {v.previous === null ? (
          <Empty>هذه أوّل نسخة من الاستمارة: لا نسخة قبلها للمقارنة.</Empty>
        ) : (
          <ChangesList sections={v.sections} empty="لا تغيير في الاستمارة عن النسخة السابقة." />
        )}
      </Section>
    </div>
  );
}
