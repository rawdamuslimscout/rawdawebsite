import { requireActor } from "@/lib/session";
import { getLoanForm } from "@/modules/registry";
import { load } from "../../../../_registry/load";
import { Empty, PageHeader, Section } from "../../../../_registry/ui";
import { createLoanAction } from "../../../actions";
import { LoanForm } from "../../../loan-form";
import { day } from "../../../parts";

export const dynamic = "force-dynamic";

/** Lending from a store (increment 12d). */
export default async function NewLoanPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const form = await load(() => getLoanForm(actor, key));
  const { place } = form;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-3xl">
      <PageHeader title="إعارة" back={{ href: `${base}/loans`, label: "الإعارات" }} subtitle="يأخذ كلّ صنف حالته اليوم. يُسجَّل رجوعه من صفحة الإعارة، وما لم يرجع يُحسب مفقودًا." />
      <Section title={`من مخزن ${place.title}`}>
        {form.items.length === 0 ? (
          <Empty>لا شيء في المخزن يُعار الآن.</Empty>
        ) : (
          <LoanForm
            action={createLoanAction.bind(null, place.key)}
            redirectTo={`${base}/loans/`}
            items={form.items}
            members={form.members}
            stores={form.stores}
            today={day(form.today)}
            minDate={form.minDate ? day(form.minDate) : undefined}
          />
        )}
      </Section>
    </div>
  );
}
