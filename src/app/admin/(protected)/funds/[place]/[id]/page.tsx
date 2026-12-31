import { Lock } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getFundEntry } from "@/modules/registry";
import { periodLabel } from "@/modules/registry/dues-rules";
import { FUND_CURRENCY_LABELS, FUND_DIRECTION_LABELS, FUND_KIND_LABELS } from "@/modules/registry/fund-rules";
import { formatDateTime } from "@/modules/registry/labels";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { AddFiles } from "../../../_registry/register-files";
import { Day, FileLinks, FileName } from "../../../_registry/register-parts";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section, todayInBeirut } from "../../../_registry/ui";
import { cancelFundEntryAction, finishFundFileAction, startFundFileAction, updateFundEntryAction, withdrawFundFileAction } from "../../actions";
import { ActivityField, FirstSerial, KindField } from "../../entry-form";
import { Money } from "../../parts";

export const dynamic = "force-dynamic";

type Entry = Awaited<ReturnType<typeof getFundEntry>>;

const day = (d: Date) => d.toISOString().slice(0, 10);
const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/** One entry of a cash book (increment 12c1): what the book says of it, its invoices, and its corrections. */
export default async function FundEntryPage({ params }: { params: Promise<{ place: string; id: string }> }) {
  const actor = await requireActor();
  const { place: key, id } = await params;
  const data = await load(() => getFundEntry(actor, key, id));
  const { place, entry: e, can } = data;
  const base = `/admin/funds/${place.key}`;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`القيد ${e.serial}`}
        back={{ href: `${base}?month=${monthOf(e.date)}`, label: `صندوق ${place.title}` }}
        subtitle={
          <span className={`text-base font-semibold text-brand-ink ${e.cancelledAt ? "line-through" : ""}`}>
            <Text value={e.description} />
          </span>
        }
      />

      {e.cancelledAt && (
        <p className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger">
          ألغاه حساب «{e.cancelledBy}» في {formatDateTime(e.cancelledAt)}. السبب: <Text value={e.cancelReason} />
          <span className="block text-xs text-danger/75">يبقى في السجلّ بمتسلسله، ولا يدخل في أيّ مجموع أو رصيد.</span>
        </p>
      )}
      {data.auditedThrough && (
        <p className="mb-5 flex items-start gap-2 rounded-xl bg-brand-cream px-4 py-3 text-sm leading-6 text-brand-ink/80">
          <Lock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            دقّق أمين صندوق الفوج هذا الصندوق حتى <Day value={data.auditedThrough} />: لا يتغيّر هذا القيد ولا فواتيره. التصحيح قيد جديد بتاريخ بعد التدقيق.
          </span>
        </p>
      )}

      <Section title="القيد">
        <Facts
          items={[
            { label: "المبلغ", value: <Money cents={e.amount} currency={e.currency} className="font-semibold" /> },
            { label: "العملة", value: FUND_CURRENCY_LABELS[e.currency] },
            { label: "داخل أو خارج", value: FUND_DIRECTION_LABELS[e.direction] },
            { label: "النوع", value: FUND_KIND_LABELS[e.kind] },
            { label: "التاريخ", value: <Day value={e.date} /> },
            { label: "المتسلسل", value: e.serial },
            {
              label: "النشاط",
              value: e.activity && (
                <>
                  {e.activity.title}، {e.activity.where}، <Day value={e.activity.date} />
                  {e.activity.cancelled && (
                    <>
                      {" "}
                      <Badge tone="red">ملغى</Badge>
                    </>
                  )}
                </>
              ),
            },
            { label: "ملاحظات", value: e.notes && <Text value={e.notes} /> },
          ]}
        />
        <p className="mt-4 text-xs leading-5 text-brand-ink/60">
          سجّله حساب «{e.createdBy}» في {formatDateTime(e.createdAt)}
          {e.updatedAt && `، وآخر تغيير من حساب «${e.updatedBy}» في ${formatDateTime(e.updatedAt)}`}.
        </p>
        {can.change && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <Disclosure label="تعديل">
              <EditForm data={data} />
            </Disclosure>
            {can.cancel && (
              <Disclosure label="إلغاء القيد" variant="danger">
                <ActionForm action={cancelFundEntryAction.bind(null, place.key, e.id)} submitLabel="تأكيد الإلغاء" variant="danger" success="أُلغي القيد، وبقي في السجلّ بمتسلسله.">
                  <p className="text-sm leading-6 text-brand-ink/75">
                    لقيد سُجّل خطأً، أو بمبلغ أو عملة خطأ. يبقى في السجلّ مشطوبًا بمتسلسله، ولا يدخل في الرصيد. ثمّ سجّل القيد الصحيح إن وُجد.
                  </p>
                  <Field label="السبب">
                    <input name="reason" required maxLength={500} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
            )}
          </div>
        )}
      </Section>

      {data.link && <Linked data={data} />}

      <Section title="الفواتير والإيصالات" description="محفوظة في مخزن خاصّ. يُسجَّل كلّ فتح لها باسم من فتحها.">
        <Files data={data} />
        {can.addFiles && (
          <div className="mt-4">
            <Disclosure label="إضافة فاتورة">
              <AddFiles start={startFundFileAction.bind(null, e.id)} finish={finishFundFileAction.bind(null, place.key, e.id)} hint="صورة الفاتورة أو الإيصال:" />
            </Disclosure>
          </div>
        )}
      </Section>
    </div>
  );
}

function EditForm({ data }: { data: Entry }) {
  const { place, entry: e, can, minDate } = data;
  return (
    <ActionForm action={updateFundEntryAction.bind(null, place.key, e.id)} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
      <p className="text-sm leading-6 text-brand-ink/75">لا يتغيّر المبلغ ولا العملة ولا كون القيد داخلًا أو خارجًا: ألغِ القيد وسجّله من جديد.</p>
      <Field label="البيان">
        <input name="description" required maxLength={300} defaultValue={e.description} className={inputClass} />
      </Field>
      <FieldGrid>
        {data.link ? (
          <Field label="النوع" hint="قيد جباية أو تسليم: نوعه ثابت.">
            <input type="hidden" name="kind" value={e.kind} />
            <span className="block py-2.5 text-sm text-brand-ink">{FUND_KIND_LABELS[e.kind]}</span>
          </Field>
        ) : (
          <KindField current={e.kind} direction={e.direction} openingAllowed={!data.openingsTaken.includes(e.currency)} />
        )}
        <Field label="التاريخ">
          <input type="date" name="date" required defaultValue={day(e.date)} max={todayInBeirut()} min={minDate ? day(minDate) : undefined} className={inputClass} />
        </Field>
      </FieldGrid>
      <ActivityField options={data.activities} value={e.activityId} />
      <Field label="ملاحظات (اختيارية)">
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={e.notes} className={inputClass} />
      </Field>
      {can.renumber && <FirstSerial serial={e.serial} />}
    </ActionForm>
  );
}

/** A collection of dues, or a side of a handover (increment 12c2): the entry is corrected there. */
function Linked({ data }: { data: Entry }) {
  const link = data.link!;
  const base = `/admin/funds/${data.place.key}`;
  if (link.kind === "dues") {
    const live = link.payments.filter((p) => !p.cancelled);
    return (
      <Section
        title={`جباية «${link.plan.name}»`}
        description="مبلغ هذا القيد مجموع دفعاته. لإلغاء دفعة خاطئة، افتح صفحة صاحبها في الاشتراك: يُلغى هذا القيد ويُسجَّل الباقي في قيد جديد بالتاريخ نفسه."
      >
        <ul className="divide-y divide-brand-purple/5 text-sm">
          {link.payments.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-baseline justify-between gap-2 py-2 ${p.cancelled ? "text-brand-ink/60 line-through" : ""}`}>
              <a href={`${base}/dues/${link.plan.id}/${p.member.id}`} className="font-semibold text-brand-ink hover:underline">
                {p.member.fullName}
              </a>
              <span>
                {periodLabel({ start: p.periodStart, frequency: p.frequency })}: <Money cents={p.amount} currency={data.entry.currency} />
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-brand-ink/60">
          الدفعات القائمة: {live.length}
          {live.length !== link.payments.length && `، والملغاة: ${link.payments.length - live.length}`}.
        </p>
      </Section>
    );
  }
  return (
    <Section title={link.outgoing ? `تسليم إلى صندوق ${link.to}` : `استلام من صندوق ${link.from}`} description="قيد تسليم: يُلغيه من سلّم ما لم يُستلم، فيُلغى قيده معه.">
      <Facts
        items={[
          { label: "من", value: `صندوق ${link.from}` },
          { label: "إلى", value: `صندوق ${link.to}` },
          { label: "عن اشتراك", value: link.plan && `«${link.plan}»` },
          {
            label: "الحال",
            value: link.cancelledAt ? (
              <Badge tone="red">ملغى</Badge>
            ) : link.receivedAt ? (
              <>استُلم في {formatDateTime(link.receivedAt)}</>
            ) : (
              <Badge tone="amber">لم يُستلم بعد</Badge>
            ),
          },
          {
            label: link.outgoing ? "قيد الاستلام" : "قيد التسليم",
            value: link.other && (
              <a href={`/admin/funds/${link.other.place}/${link.other.id}`} className="hover:underline">
                فتح القيد
              </a>
            ),
          },
        ]}
      />
    </Section>
  );
}

function Files({ data: { place, entry, files, can } }: { data: Entry }) {
  const row = "flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-purple/10 p-3";
  const live = files.filter((f) => !f.withdrawnAt);
  const withdrawn = files.filter((f) => f.withdrawnAt);
  return (
    <>
      {live.length === 0 && <Empty>لا فاتورة لهذا القيد.</Empty>}
      <ul className="space-y-3">
        {live.map((f) => (
          <li key={f.id} className={row}>
            <span className="min-w-0">
              <FileName name={f.originalName} size={f.sizeBytes} />
              <span className="block text-xs text-brand-ink/60">
                أضافه حساب «{f.uploadedBy}» في {formatDateTime(f.uploadedAt)}
              </span>
            </span>
            <span className="flex flex-wrap items-start gap-2">
              <FileLinks href={`/admin/funds/files/${f.id}`} name={f.originalName} />
              {can.withdrawFiles && (
                <Disclosure label="سحب" variant="danger">
                  <ActionForm action={withdrawFundFileAction.bind(null, place.key, entry.id, f.id)} submitLabel="سحب الملفّ" variant="danger" success="سُحب الملفّ.">
                    <Field label="السبب" hint="لملفّ رُفع خطأً. لا يعود يفتحه إلّا أمين هذا الصندوق.">
                      <input name="reason" required maxLength={500} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Disclosure>
              )}
            </span>
          </li>
        ))}
        {withdrawn.map((f) => (
          <li key={f.id} className={row}>
            <span className="min-w-0 text-sm">
              <bdi className="break-all line-through">{f.originalName}</bdi> <Badge tone="gray">سُحب</Badge>
              <span className="block text-xs text-brand-ink/60">
                سحبه حساب «{f.withdrawnBy}» في {formatDateTime(f.withdrawnAt)}. السبب: <Text value={f.withdrawReason} />
              </span>
            </span>
            {can.openWithdrawn && <FileLinks href={`/admin/funds/files/${f.id}`} name={f.originalName} />}
          </li>
        ))}
      </ul>
    </>
  );
}
