import { requireActor } from "@/lib/session";
import { getFundEntryForm } from "@/modules/registry";
import { load } from "../../../_registry/load";
import { PageHeader, Section } from "../../../_registry/ui";
import { FundEntryForm } from "../../entry-form";

export const dynamic = "force-dynamic";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Recording an entry in a fund's cash book (increment 12c1), with its invoice. */
export default async function NewFundEntryPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const form = await load(() => getFundEntryForm(actor, key));
  const { place } = form;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="تسجيل قيد"
        back={{ href: `/admin/funds/${place.key}`, label: `صندوق ${place.title}` }}
        subtitle={form.first ? undefined : "يأخذ القيد متسلسله عند الحفظ. لا يتغيّر مبلغه ولا عملته بعده: يُلغى ويُسجَّل من جديد."}
      />
      <Section title="بيانات القيد">
        <FundEntryForm
          place={place.key}
          today={day(form.today)}
          minDate={form.auditedThrough ? day(new Date(form.auditedThrough.getTime() + 86_400_000)) : undefined}
          first={form.first}
          openingsTaken={form.openingsTaken}
          activities={form.activities}
        />
      </Section>
    </div>
  );
}
