import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getEquipmentItem } from "@/modules/registry";
import { CONDITION_LABELS, LEAVE_REASON_LABELS, MOVEMENT_LABELS, SOURCE_LABELS } from "@/modules/registry/equipment-rules";
import { centsToDecimal } from "@/modules/registry/fund-rules";
import { formatDateTime } from "@/modules/registry/labels";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Day } from "../../../_registry/register-parts";
import { Badge, Facts, Field, FieldGrid, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { Money } from "../../../funds/parts";
import { cancelEquipmentItemAction, cancelMovementAction, recordMovementAction, updateEquipmentItemAction } from "../../actions";
import { FirstSerial, SourceFields, ValueFields } from "../../fields";
import { MovementForm } from "../../movement-form";
import { Borrower, Condition, day, piecesLabel } from "../../parts";

export const dynamic = "force-dynamic";

type Data = Awaited<ReturnType<typeof getEquipmentItem>>;

/** One line of a store (increment 12d): what it came with, what it holds now, what left it, its loans and stocktakes. */
export default async function EquipmentItemPage({ params }: { params: Promise<{ place: string; id: string }> }) {
  const actor = await requireActor();
  const { place: key, id } = await params;
  const data = await load(() => getEquipmentItem(actor, key, id));
  const { place, item: i, holding, can } = data;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`الصنف ${i.serial}`}
        back={{ href: base, label: `مخزن ${place.title}` }}
        subtitle={
          <span className={`text-base font-semibold text-brand-ink ${i.cancelledAt ? "line-through" : ""}`}>
            <Text value={i.name} />
          </span>
        }
      />

      {i.cancelledAt && (
        <p className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger">
          ألغاه حساب «{i.cancelledBy}» في {formatDateTime(i.cancelledAt)}. السبب: <Text value={i.cancelReason} />
          <span className="block text-xs text-danger/75">يبقى في السجلّ بمتسلسله، ولا يدخل في أيّ مجموع.</span>
        </p>
      )}

      <Section title="الصنف">
        <Facts
          items={[
            { label: "الاسم", value: <Text value={i.name} /> },
            { label: "النوع", value: i.kind && <Text value={i.kind} /> },
            { label: "الحالة", value: <Condition value={i.condition} /> },
            { label: "الكمّية عند الدخول", value: i.quantity },
            { label: "تاريخ الدخول", value: <Day value={i.date} /> },
            {
              label: "المصدر",
              value: (
                <>
                  {SOURCE_LABELS[i.source]}
                  {i.sourceNote && (
                    <>
                      : <Text value={i.sourceNote} />
                    </>
                  )}
                </>
              ),
            },
            { label: "قيمة القطعة", value: i.unitValue !== null && i.currency && <Money cents={i.unitValue} currency={i.currency} /> },
            { label: "المتسلسل", value: i.serial },
            {
              label: "أصله",
              value: data.from && (
                <>
                  {data.from.kind === "MOVED" ? "نُقل من " : data.from.stocktake ? "وجده الجرد بحالة أخرى في " : "تغيّرت حالته من "}
                  <Link href={`/admin/equipment/${data.from.placeKey}/${data.from.id}`} className="font-semibold hover:underline">
                    الصنف {data.from.serial}
                  </Link>
                  {data.from.kind === "MOVED" && ` في مخزن ${data.from.place}`}
                </>
              ),
            },
            { label: "ملاحظات", value: i.notes && <Text value={i.notes} /> },
          ]}
        />
        <p className="mt-4 text-xs leading-5 text-brand-ink/60">
          سجّله حساب «{i.createdBy}» في {formatDateTime(i.createdAt)}
          {i.updatedAt && `، وآخر تغيير من حساب «${i.updatedBy}» في ${formatDateTime(i.updatedAt)}`}.
        </p>
        {can.change && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <Disclosure label="تعديل البيانات">
              <EditForm data={data} />
            </Disclosure>
            {can.cancel && (
              <Disclosure label="إلغاء الصنف" variant="danger">
                <ActionForm action={cancelEquipmentItemAction.bind(null, place.key, i.id)} submitLabel="تأكيد الإلغاء" variant="danger" success="أُلغي الصنف، وبقي في السجلّ بمتسلسله.">
                  <p className="text-sm leading-6 text-brand-ink/75">
                    لصنف سُجّل خطأً، أو بكمّية أو حالة أو تاريخ خطأ. يبقى في السجلّ مشطوبًا بمتسلسله. ثمّ سجّل الصحيح إن وُجد. ما خرج فعلًا يُسجَّل خروجًا، لا إلغاءً.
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

      {!i.cancelledAt && (
        <Section title="ما فيه الآن" description="ما دخل، ناقص ما خرج، وما لم يرجع من إعارة، وما لم يجده الجرد.">
          <Facts
            items={[
              { label: "في المخزن", value: piecesLabel(holding.inStore) },
              { label: "معار", value: holding.onLoan ? piecesLabel(holding.onLoan) : "لا شيء" },
              { label: "المجموع", value: holding.held ? piecesLabel(holding.held) : "لم يبقَ منه شيء" },
            ]}
          />
          {can.move && (
            <div className="mt-4">
              <Disclosure label="خروج أو نقل أو تغيّر حالة">
                <MovementForm
                  action={recordMovementAction.bind(null, place.key, i.id)}
                  inStore={holding.inStore}
                  condition={i.condition}
                  stores={data.stores}
                  today={day(data.today)}
                  minDate={day(data.minDate)}
                />
              </Disclosure>
            </div>
          )}
        </Section>
      )}

      <Movements data={data} />
      <Loans data={data} />

      {data.stocktakes.length > 0 && (
        <Section title="في الجرد">
          <ul className="divide-y divide-brand-purple/5 text-sm">
            {data.stocktakes.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
                <Link href={`${base}/stocktakes/${s.id}`} className="font-semibold text-brand-ink hover:underline">
                  جرد <Day value={s.date} />
                </Link>
                <span>
                  وُجد {s.counted} من {s.expected}
                </span>
                {s.onLoan > 0 && <span className="text-brand-ink/65">ومعار {s.onLoan}</span>}
                {s.counted > 0 && s.conditionFound !== s.condition && <span className="text-brand-ink/65">بحالة {CONDITION_LABELS[s.conditionFound]}</span>}
                {s.expected > s.counted && <Badge tone="red">ناقص {s.expected - s.counted}</Badge>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function EditForm({ data }: { data: Data }) {
  const { place, item: i, can } = data;
  return (
    <ActionForm action={updateEquipmentItemAction.bind(null, place.key, i.id)} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
      <p className="text-sm leading-6 text-brand-ink/75">لا تتغيّر الكمّية ولا الحالة ولا تاريخ الدخول: ما يخرج أو تتغيّر حالته حركة، وما سُجّل خطأً يُلغى ويُسجَّل من جديد.</p>
      <FieldGrid>
        <Field label="الاسم">
          <input name="name" required maxLength={120} defaultValue={i.name} className={inputClass} />
        </Field>
        <Field label="النوع (اختياري)">
          <input name="kind" maxLength={60} defaultValue={i.kind} className={inputClass} />
        </Field>
      </FieldGrid>
      <SourceFields source={i.source} note={i.sourceNote} />
      <ValueFields value={i.unitValue !== null ? centsToDecimal(i.unitValue).replace(/\.00$/, "") : ""} currency={i.currency} />
      <Field label="ملاحظات (اختيارية)">
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={i.notes} className={inputClass} />
      </Field>
      {can.renumber && <FirstSerial serial={i.serial} />}
    </ActionForm>
  );
}

function Movements({ data }: { data: Data }) {
  const { place, item: i, movements } = data;
  if (!movements.length) return null;
  return (
    <Section title="ما خرج منه" description="لا تُحذف حركة. ما سُجّل خطأً يُلغى ما لم يُستعمل ما صنعته ولم يأتِ بعده جرد.">
      <ul className="divide-y divide-brand-purple/5 text-sm">
        {movements.map((m) => (
          <li key={m.id} className="py-3">
            <span className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 ${m.cancelledAt ? "text-brand-ink/60 line-through" : "text-brand-ink"}`}>
              <span className="font-semibold">
                {MOVEMENT_LABELS[m.kind]}: {m.quantity}
              </span>
              <Day value={m.date} />
              {m.reason && <span>{LEAVE_REASON_LABELS[m.reason]}</span>}
              {m.to && (
                <span>
                  {m.kind === "MOVED" ? `إلى مخزن ${m.to.place}، ` : `بحالة ${CONDITION_LABELS[m.to.condition]}، `}
                  <Link href={`/admin/equipment/${m.to.placeKey}/${m.to.id}`} className="hover:underline">
                    الصنف {m.to.serial}
                  </Link>
                </span>
              )}
              {m.stocktake && <Badge tone="gray">من الجرد</Badge>}
              {m.cancelledAt && <Badge tone="red">ملغاة</Badge>}
            </span>
            {m.note && (
              <span className="mt-1 block text-brand-ink/75">
                <Text value={m.note} />
              </span>
            )}
            <span className="mt-1 block text-xs text-brand-ink/60">
              سجّلها حساب «{m.createdBy}»
              {m.cancelledAt && (
                <>
                  ، وألغاها حساب «{m.cancelledBy}» في {formatDateTime(m.cancelledAt)}: <Text value={m.cancelReason} />
                </>
              )}
            </span>
            {m.mayCancel && (
              <div className="mt-2">
                <Disclosure label="إلغاء الحركة" variant="danger">
                  <ActionForm action={cancelMovementAction.bind(null, place.key, i.id, m.id)} submitLabel="تأكيد الإلغاء" variant="danger" success="أُلغيت الحركة.">
                    <p className="text-sm leading-6 text-brand-ink/75">{m.to ? "يُلغى معها الصنف الذي صنعته، ويرجع ما فيها إلى هذا الصنف." : "يرجع ما فيها إلى هذا الصنف."}</p>
                    <Field label="السبب">
                      <input name="reason" required maxLength={500} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Loans({ data }: { data: Data }) {
  const { place, loans } = data;
  if (!loans.length) return null;
  return (
    <Section title="إعاراته">
      <ul className="divide-y divide-brand-purple/5 text-sm">
          {loans.map((l) => (
            <li key={l.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5 ${l.cancelled ? "text-brand-ink/60 line-through" : ""}`}>
              <Link href={`/admin/equipment/${place.key}/loans/${l.id}`} className="font-semibold text-brand-ink hover:underline">
                الإعارة {l.serial}
              </Link>
              <Borrower borrower={l.borrower} />
              <span>{l.quantity}</span>
              <span className="text-brand-ink/65">
                أُعير <Day value={l.lentOn} />، {l.returnedOn ? "رجع" : "موعده"} <Day value={l.returnedOn ?? l.dueOn} />
              </span>
              {l.returnedOn && l.returnedQuantity !== null && l.returnedQuantity < l.quantity && <Badge tone="red">لم يرجع {l.quantity - l.returnedQuantity}</Badge>}
              {l.overdue && <Badge tone="amber">متأخرة</Badge>}
              {!l.returnedOn && !l.cancelled && !l.overdue && <Badge tone="purple">معارة</Badge>}
            </li>
          ))}
      </ul>
    </Section>
  );
}
