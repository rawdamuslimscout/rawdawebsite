import { requireActor } from "@/lib/session";
import { getMemberExtraScreen } from "@/modules/registry";
import { load } from "../../../_registry/load";
import { CustomFieldsBlock, customFacts } from "../../../_registry/custom-fields-block";
import { Badge, Empty, Facts, MemberTabs, PageHeader, Section } from "../../../_registry/ui";

export const dynamic = "force-dynamic";

/**
 * The sections the troop added to the profile (increment 4d), and the values
 * kept for fields since disabled (read-only). A section not asked of this
 * member (outside its categories, 13c) shows only what it holds, read only. Each field appears only to
 * readers its sensitivity and access rules allow; health values stay on the
 * health page, where every opening is audited.
 */
export default async function MemberExtraPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, sections, disabled, can } = await load(() => getMemberExtraScreen(actor, id));

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <Badge>
            <span dir="ltr">{member.memberCode}</span>
          </Badge>
        }
      />
      <MemberTabs memberId={member.id} current="extra" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      {sections.length === 0 && disabled.length === 0 && <Empty>لا توجد أقسام إضافية في الاستمارة حاليًا.</Empty>}

      {sections.map((s) => (
        <Section
          key={s.key}
          title={s.labelAr}
          description={s.asked ? s.descriptionAr || undefined : "لا يُطلب هذا القسم من هذا العضو بحسب فئته (مرحلة وحدته، أو كونه قائدًا): تبقى قيمه المحفوظة للاطّلاع، ولا تُعدَّل."}
        >
          {s.fields.length === 0 ? <Empty>لا تظهر حقول هذا القسم لأدوارك.</Empty> : <CustomFieldsBlock memberId={member.id} sectionKey={s.key} fields={s.fields} form={s.form} />}
        </Section>
      ))}

      {disabled.length > 0 && (
        <Section title="قيم محفوظة لحقول معطّلة" description="عُطّلت هذه الحقول في الاستمارة؛ تبقى قيمها محفوظة للاطّلاع ولا تُعدَّل.">
          {disabled.map((s) => (
            <div key={s.key} className="mb-4">
              <p className="mb-2 text-xs font-bold text-brand-purple">{s.labelAr}</p>
              <Facts items={customFacts(s.fields)} />
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
