import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getHealthEditsScreen } from "@/modules/registry";
import { HEALTH_CHANGE_STATUS_LABELS, HEALTH_FIELD_LABELS, formatDateTime } from "@/modules/registry/labels";
import { fieldName } from "@/modules/registry/form-view";
import { load } from "../_registry/load";
import { ActionForm } from "../_registry/forms";
import { Badge, Empty, PageHeader, Section } from "../_registry/ui";
import { setHealthEditsAction } from "./actions";

export const dynamic = "force-dynamic";

type Screen = Awaited<ReturnType<typeof getHealthEditsScreen>>;
type Line = Screen["waiting"][number];

/** A proposal: whose, about which questions, by whom. Its answers are on the member's health page only, whose opening is logged. */
function Proposal({ line, action, name }: { line: Line; action: string; name: (field: Line["fields"][number]) => string }) {
  return (
    <li className="rounded-xl border border-brand-purple/10 p-3 text-sm leading-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-brand-ink">{line.member.fullName}</span>
        <bdi dir="ltr" className="whitespace-nowrap text-xs text-brand-ink/50">
          {line.member.memberCode}
        </bdi>
        {line.member.unit && <span className="text-brand-ink/65">{line.member.unit}</span>}
        {line.status !== "WAITING" && <Badge tone={line.status === "APPROVED" ? "green" : "red"}>{HEALTH_CHANGE_STATUS_LABELS[line.status]}</Badge>}
      </div>
      <p className="mt-1 text-brand-ink">{line.fields.map(name).join("، ")}</p>
      <p className="mt-1 text-xs leading-5 text-brand-ink/60">
        اقترحه {line.mine ? "حسابك" : `حساب «${line.by}»`} في {formatDateTime(line.proposedAt)}
        {line.closedAt && `، و${line.status === "APPROVED" ? "وافق عليه" : "رفضه"} حساب «${line.closedBy}» في ${formatDateTime(line.closedAt)}`}.
      </p>
      <Link href={`/admin/members/${line.member.id}/health`} className="mt-2 inline-block text-sm font-semibold text-brand-purple hover:underline">
        {action}
      </Link>
    </li>
  );
}

/**
 * «التعديلات الصحية» (increment 12a2; D115 question 8): the troop
 * secretary's setting, and the health edits the units' secretaries propose.
 * A unit's secretary sees their own members' ones.
 */
export default async function HealthEditsPage() {
  const actor = await requireActor();
  const { form, setting, waiting, closed, can } = await load(() => getHealthEditsScreen(actor));
  const name = (field: Line["fields"][number]) => fieldName(form, `health.${field}`, HEALTH_FIELD_LABELS[field]);

  return (
    <div>
      <PageHeader
        title="التعديلات الصحية"
        subtitle={
          can.decide
            ? "ما يقترحه أمناء سرّ الوحدات من تعديل على البيانات الصحية لأعضائهم. لا يتغيّر شيء في ملفّ العضو قبل موافقتك."
            : "ما اقتُرح من تعديل على البيانات الصحية لأعضاء وحدتك. لا يتغيّر شيء في ملفّ العضو قبل موافقة أمين سرّ الفوج."
        }
      />

      {can.decide ? (
        <Section title="أمناء سرّ الوحدات" description={setting.changedAt ? `آخر تغيير: ${formatDateTime(setting.changedAt)}، من حساب «${setting.changedBy}»` : undefined}>
          <p className="flex flex-wrap items-center gap-2 text-sm leading-6 text-brand-ink">
            <Badge tone={setting.on ? "green" : "gray"}>{setting.on ? "مسموح" : "غير مسموح"}</Badge>
            {setting.on
              ? "يستطيع أمين سرّ كلّ وحدة أن يقترح تعديل البيانات الصحية لأعضائها، وينتظر كلّ تعديل موافقتك."
              : "تعدّل أنت وحدك البيانات الصحية. إن سمحت، اقترح أمين سرّ كلّ وحدة تعديل بيانات أعضائها، وانتظر كلّ تعديل موافقتك."}
          </p>
          <div className="mt-4">
            <ActionForm
              action={setHealthEditsAction.bind(null, !setting.on)}
              submitLabel={setting.on ? "إيقاف السماح" : "السماح باقتراح التعديلات"}
              variant={setting.on ? "secondary" : "primary"}
              confirm={setting.on ? "إيقاف السماح؟ لا تُقبل اقتراحات جديدة، ويبقى ما ينتظر حتّى توافق عليه أو ترفضه." : undefined}
              success={setting.on ? "أُوقف السماح باقتراح التعديلات." : "صار بإمكان أمناء سرّ الوحدات اقتراح التعديلات."}
              className=""
            />
          </div>
        </Section>
      ) : (
        !setting.on && <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">أوقف أمين سرّ الفوج اقتراح التعديلات الآن. ما ينتظر منها يبقى حتّى يوافق عليه أو يرفضه.</p>
      )}

      <Section title="بانتظار الموافقة">
        {waiting.length === 0 ? (
          <Empty>لا تعديلات تنتظر.</Empty>
        ) : (
          <ul className="space-y-3">
            {waiting.map((w) => (
              <Proposal key={w.id} line={w} name={name} action={can.decide && !w.mine ? "فتح الملفّ الصحي للموافقة أو الرفض" : "فتح الملفّ الصحي"} />
            ))}
          </ul>
        )}
      </Section>

      {closed.length > 0 && (
        <Section title="آخر ما وُوفق عليه أو رُفض" description="سبب الرفض في الملفّ الصحي للعضو.">
          <ul className="space-y-3">
            {closed.map((c) => (
              <Proposal key={c.id} line={c} name={name} action="فتح الملفّ الصحي" />
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
