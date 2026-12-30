import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getLoan } from "@/modules/registry";
import { CONDITION_LABELS } from "@/modules/registry/equipment-rules";
import { formatDateTime } from "@/modules/registry/labels";
import { ActionForm, Disclosure } from "../../../../_registry/forms";
import { load } from "../../../../_registry/load";
import { Text } from "../../../../_registry/ltr-text";
import { Day } from "../../../../_registry/register-parts";
import { Badge, Facts, Field, FieldGrid, inputClass, PageHeader, Section } from "../../../../_registry/ui";
import { cancelLoanAction, returnLoanAction, updateLoanAction } from "../../../actions";
import { ConditionField } from "../../../fields";
import { Borrower, Condition, day, LoanBadge } from "../../../parts";

export const dynamic = "force-dynamic";

type Data = Awaited<ReturnType<typeof getLoan>>;

/** One loan (increment 12d): to whom, until when, its lines and what came back of each. */
export default async function LoanPage({ params }: { params: Promise<{ place: string; loan: string }> }) {
  const actor = await requireActor();
  const { place: key, loan: id } = await params;
  const data = await load(() => getLoan(actor, key, id));
  const { place, loan: l, state, can } = data;
  const base = `/admin/equipment/${place.key}`;
  const out = data.lines.filter((x) => !x.returnedOn);

  return (
    <div className="max-w-4xl">
      <PageHeader title={`الإعارة ${l.serial}`} back={{ href: `${base}/loans`, label: "الإعارات" }} subtitle={<LoanBadge state={state} cancelled={!!l.cancelledAt} />} />

      {l.cancelledAt && (
        <p className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger">
          ألغاها حساب «{l.cancelledBy}» في {formatDateTime(l.cancelledAt)}. السبب: <Text value={l.cancelReason} />
        </p>
      )}

      <Section title="الإعارة">
        <Facts
          items={[
            { label: "المستعير", value: <Borrower borrower={l.borrower} /> },
            { label: "يوم الإعارة", value: <Day value={l.lentOn} /> },
            {
              label: "موعد الإرجاع",
              value: (
                <>
                  <Day value={l.dueOn} /> {state.overdue && <Badge tone="amber">متأخرة</Badge>}
                </>
              ),
            },
            { label: "من مخزن", value: place.title },
            { label: "ملاحظات", value: l.notes && <Text value={l.notes} /> },
          ]}
        />
        <p className="mt-4 text-xs leading-5 text-brand-ink/60">
          سجّلها حساب «{l.createdBy}» في {formatDateTime(l.createdAt)}
          {l.updatedAt && `، وآخر تغيير من حساب «${l.updatedBy}» في ${formatDateTime(l.updatedAt)}`}.
        </p>
        {(can.change || can.cancel) && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            {can.change && (
              <Disclosure label="تمديد أو ملاحظة">
                <ActionForm action={updateLoanAction.bind(null, place.key, l.id)} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
                  <p className="text-sm leading-6 text-brand-ink/75">لا يتغيّر المستعير ولا يوم الإعارة: ما سُجّل خطأً يُلغى ويُسجَّل من جديد.</p>
                  <Field label="موعد الإرجاع">
                    <input type="date" name="dueOn" required defaultValue={day(l.dueOn)} min={day(l.lentOn)} className={inputClass} />
                  </Field>
                  <Field label="ملاحظات (اختيارية)">
                    <textarea name="notes" rows={2} maxLength={2000} defaultValue={l.notes} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
            )}
            {can.cancel && (
              <Disclosure label="إلغاء الإعارة" variant="danger">
                <ActionForm action={cancelLoanAction.bind(null, place.key, l.id)} submitLabel="تأكيد الإلغاء" variant="danger" success="أُلغيت الإعارة.">
                  <p className="text-sm leading-6 text-brand-ink/75">لإعارة سُجّلت خطأً ولم يرجع منها شيء. تبقى في السجلّ مشطوبة برقمها، ويعود ما فيها إلى المخزن.</p>
                  <Field label="السبب">
                    <input name="reason" required maxLength={500} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
            )}
          </div>
        )}
      </Section>

      <Section title="ما أُعير">
        <ul className="divide-y divide-brand-purple/5 text-sm">
          {data.lines.map((x) => (
            <li key={x.id} className="py-3">
              <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link href={`${base}/${x.item.id}`} className="font-semibold text-brand-ink hover:underline">
                  <span className="me-1 text-brand-purple">{x.item.serial}</span> <Text value={x.item.name} />
                </Link>
                <span>{x.quantity}</span>
                <Condition value={x.condition} />
                {x.returnedOn ? (
                  <span className="text-brand-ink/70">
                    رجع {x.returnedQuantity} في <Day value={x.returnedOn} />
                    {x.returnCondition && x.returnCondition !== x.condition && `، بحالة ${CONDITION_LABELS[x.returnCondition]}`}
                  </span>
                ) : (
                  !l.cancelledAt && <Badge tone={state.overdue ? "amber" : "purple"}>لم يرجع بعد</Badge>
                )}
                {x.returnedOn && x.returnedQuantity !== null && x.returnedQuantity < x.quantity && <Badge tone="red">لم يرجع {x.quantity - x.returnedQuantity}</Badge>}
              </span>
              {x.returnNote && (
                <span className="mt-1 block text-brand-ink/75">
                  <Text value={x.returnNote} />
                </span>
              )}
              {x.returnedBy && <span className="mt-1 block text-xs text-brand-ink/60">سجّل رجوعه حساب «{x.returnedBy}»</span>}
            </li>
          ))}
        </ul>
        {can.return && out.length > 0 && (
          <div className="mt-4">
            <Disclosure label="تسجيل الرجوع" variant="primary">
              <ReturnForm data={data} />
            </Disclosure>
          </div>
        )}
      </Section>
    </div>
  );
}

function ReturnForm({ data }: { data: Data }) {
  const { place, loan: l } = data;
  const out = data.lines.filter((x) => !x.returnedOn);
  return (
    <ActionForm action={returnLoanAction.bind(null, place.key, l.id)} submitLabel="تسجيل الرجوع" success="سُجّل الرجوع.">
      <p className="text-sm leading-6 text-brand-ink/75">
        يُسجَّل رجوع كلّ صنف مرّة واحدة: ما لم يرجع منه يُحسب مفقودًا في الإعارة. ما رجع بحالة أخرى يصير سطرًا جديدًا بحالته في المخزن. اترك صنفًا غير محدَّد إن لم يرجع بعد.
      </p>
      <Field label="يوم الرجوع">
        <input type="date" name="returnedOn" required defaultValue={day(data.today)} max={day(data.today)} min={day(data.minReturn)} className={inputClass} />
      </Field>
      {out.map((x) => (
        <fieldset key={x.id} className="grid gap-3 rounded-xl border border-brand-purple/10 bg-surface p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
            <input type="checkbox" name="back" value={x.id} defaultChecked className="accent-primary" />
            <span className="text-brand-purple">{x.item.serial}</span> <Text value={x.item.name} />: أُعير {x.quantity}، {CONDITION_LABELS[x.condition]}
          </label>
          <FieldGrid>
            <Field label="كم رجع" hint="صفر إن لم يرجع منه شيء.">
              <input name={`count-${x.id}`} required inputMode="numeric" autoComplete="off" dir="ltr" maxLength={7} defaultValue={String(x.quantity)} className={inputClass} />
            </Field>
            <ConditionField name={`condition-${x.id}`} label="حالة ما رجع" value={x.condition} />
          </FieldGrid>
          <Field label="ملاحظة (اختيارية)">
            <input name={`note-${x.id}`} maxLength={1000} className={inputClass} />
          </Field>
        </fieldset>
      ))}
    </ActionForm>
  );
}
