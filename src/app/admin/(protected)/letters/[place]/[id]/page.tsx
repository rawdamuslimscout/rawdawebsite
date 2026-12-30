import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getLetter } from "@/modules/registry";
import { formatDateTime } from "@/modules/registry/labels";
import { LETTER_DECISION_LABELS } from "@/modules/registry/letter-rules";
import { buttonClass } from "../../../_registry/buttons";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { AddFiles } from "../../../_registry/register-files";
import { Day, FileLinks, FileName } from "../../../_registry/register-parts";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section, todayInBeirut } from "../../../_registry/ui";
import { cancelLetterAction, decideLetterAction, finishLetterFileAction, startLetterFileAction, updateLetterAction, withdrawLetterFileAction } from "../../actions";
import { DecisionFields, FirstNumbers, ReplyField } from "../../letter-form";
import { DecisionBadge, LetterNo } from "../../parts";

export const dynamic = "force-dynamic";

type Letter = Awaited<ReturnType<typeof getLetter>>;

const link = "font-semibold text-brand-turquoise-dark hover:underline";

/** One letter (increment 12b1): what the register says of it, its files, its decision, and the letters it answers. */
export default async function LetterPage({ params }: { params: Promise<{ place: string; id: string }> }) {
  const actor = await requireActor();
  const { place: key, id } = await params;
  const data = await load(() => getLetter(actor, key, id));
  const { place, letter: l, source, received, can } = data;
  const incoming = l.direction === "INCOMING";
  const base = `/admin/letters/${place.key}`;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`كتاب ${incoming ? "وارد" : "صادر"} رقم ${l.number}`}
        back={{ href: `${base}?dir=${incoming ? "in" : "out"}&year=${data.numbers.year}`, label: `${incoming ? "الوارد" : "الصادر"}: ${place.title}` }}
        subtitle={
          <span className={`text-base font-semibold text-brand-ink ${l.cancelledAt ? "line-through" : ""}`}>
            <Text value={l.subject} />
          </span>
        }
      >
        {can.reply && (
          <a href={`${base}/new?dir=${incoming ? "out" : "in"}&reply=${l.id}`} className={buttonClass("secondary")}>
            {incoming ? "تسجيل ردّنا عليه" : "تسجيل الردّ عليه"}
          </a>
        )}
      </PageHeader>

      {l.cancelledAt && (
        <p className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger">
          ألغاه حساب «{l.cancelledBy}» في {formatDateTime(l.cancelledAt)}. السبب: <Text value={l.cancelReason} />
          <span className="block text-xs text-danger/75">يبقى في السجلّ برقمه، ولا يُعطى رقمه لكتاب آخر.</span>
        </p>
      )}
      {source?.cancelledAt && (
        <p className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger">
          ألغى المرسِل هذا الكتاب في {formatDateTime(source.cancelledAt)}. السبب: <Text value={source.cancelReason} />
        </p>
      )}

      <Section title="الكتاب">
        <Facts
          items={[
            { label: incoming ? "المرسِل" : "المرسَل إليه", value: <Text value={l.party} /> },
            ...(source ? [{ label: "تاريخ الإرسال", value: <Day value={source.date} /> }] : []),
            { label: incoming ? "تاريخ الوصول" : "تاريخ الإرسال", value: <Day value={l.date} /> },
            ...(incoming ? [{ label: "رقم صادرها", value: l.senderNumber && <SenderNumber value={l.senderNumber} href={source?.href ?? null} /> }] : []),
            { label: "المتسلسل", value: l.serial },
            ...(data.sentInside && (received || !l.cancelledAt) ? [{ label: "لدى المرسَل إليه", value: <Received received={received} /> }] : []),
            ...(data.replyTo ? [{ label: "جوابًا على", value: <LetterLink base={base} line={data.replyTo} /> }] : []),
            ...(data.replies.length
              ? [
                  {
                    label: incoming ? "ردّنا عليه" : "الردّ عليه",
                    value: data.replies.map((r) => (
                      <span key={r.id} className="block">
                        <LetterLink base={base} line={r} />
                      </span>
                    )),
                  },
                ]
              : []),
            { label: "ملاحظات", value: l.notes && <Text value={l.notes} /> },
          ]}
        />
        <p className="mt-4 text-xs leading-5 text-brand-ink/60">
          سجّله حساب «{l.createdBy}» في {formatDateTime(l.createdAt)}
          {l.updatedAt && `، وآخر تغيير من حساب «${l.updatedBy}» في ${formatDateTime(l.updatedAt)}`}.
        </p>
        {can.change && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <Disclosure label="تعديل">
              <EditForm data={data} />
            </Disclosure>
            <Disclosure label="إلغاء الكتاب" variant="danger">
              <ActionForm action={cancelLetterAction.bind(null, place.key, l.id)} submitLabel="تأكيد الإلغاء" variant="danger" success="أُلغي الكتاب، وبقي في السجلّ برقمه.">
                <p className="text-sm leading-6 text-brand-ink/75">
                  لكتاب سُجّل خطأً. يبقى في السجلّ مشطوبًا برقمه، ولا يُحذف شيء.
                  {source && " ويعود إلى ما ينتظر التسجيل في هذا الوارد."}
                  {data.sentInside && (received ? " ويظهر لدى المرسَل إليه أنّه أُلغي." : " ولا يعود يظهر لدى المرسَل إليه.")}
                </p>
                <Field label="السبب">
                  <input name="reason" required maxLength={500} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      {incoming && (
        <Section title="القرار">
          <p className="flex flex-wrap items-center gap-2 text-sm leading-6 text-brand-ink">
            {l.decision || !l.cancelledAt ? <DecisionBadge value={l.decision} /> : "لم يُسجَّل له قرار."}
            {l.decisionNote && <Text value={l.decisionNote} />}
          </p>
          {l.decidedAt && (
            <p className="mt-2 text-xs text-brand-ink/60">
              سجّله حساب «{l.decidedBy}» في {formatDateTime(l.decidedAt)}.
            </p>
          )}
          {can.change && (
            <div className="mt-4">
              <Disclosure label={l.decision ? "تغيير القرار" : "تسجيل القرار"} variant={l.decision ? "secondary" : "primary"}>
                <ActionForm action={decideLetterAction.bind(null, place.key, l.id)} submitLabel="حفظ القرار" success="حُفظ القرار." reset={false}>
                  <DecisionFields decision={l.decision} note={l.decisionNote} />
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </Section>
      )}

      <Section title="الملفّات" description="محفوظة في مخزن خاصّ. يُسجَّل كلّ فتح لها باسم من فتحها.">
        <Files data={data} />
        {can.addFiles && (
          <div className="mt-4">
            <Disclosure label="إضافة ملفّ">
              <AddFiles start={startLetterFileAction.bind(null, l.id)} finish={finishLetterFileAction.bind(null, place.key, l.id)} hint="صورة الكتاب الموقّع أو نسخته:" />
            </Disclosure>
          </div>
        )}
      </Section>
    </div>
  );
}

function SenderNumber({ value, href }: { value: string; href: string | null }) {
  return href ? (
    <Link href={href} className={link}>
      <LetterNo value={value} />
    </Link>
  ) : (
    <LetterNo value={value} />
  );
}

function LetterLink({ base, line }: { base: string; line: { id: string; number: string; subject: string; cancelled: boolean } }) {
  return (
    <>
      <a href={`${base}/${line.id}`} className={link}>
        <LetterNo value={line.number} />: <Text value={line.subject} />
      </a>
      {line.cancelled && (
        <>
          {" "}
          <Badge tone="red">ملغى</Badge>
        </>
      )}
    </>
  );
}

/** A letter sent inside the troop: its number at the receiver, once their secretary recorded it. */
function Received({ received: r }: { received: Letter["received"] }) {
  if (!r) return <Badge tone="amber">لم يُسجَّل في واردهم بعد</Badge>;
  return (
    <span className="leading-6">
      سُجّل برقم <SenderNumber value={r.number} href={r.href} /> في <Day value={r.date} />
      {r.decision ? `، القرار: ${LETTER_DECISION_LABELS[r.decision]}` : "، ولم يُسجَّل له قرار بعد"}
    </span>
  );
}

function EditForm({ data }: { data: Letter }) {
  const { place, letter: l, can, source, sentInside, received, numbers } = data;
  const incoming = l.direction === "INCOMING";
  return (
    <ActionForm action={updateLetterAction.bind(null, place.key, l.id)} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
      {received && <p className="text-sm leading-6 text-brand-ink/75">سجّله المرسَل إليه في وارده، فلا يتغيّر موضوعه ولا تاريخه ولا ملفّاته.</p>}
      {source && <p className="text-sm leading-6 text-brand-ink/75">الموضوع والمرسِل ورقم صادرها كما سجّلها المرسِل.</p>}
      {can.changeSent && (
        <>
          <Field label="الموضوع">
            <input name="subject" required maxLength={300} defaultValue={l.subject} className={inputClass} />
          </Field>
          {!sentInside && (
            <FieldGrid>
              <Field label={incoming ? "المرسِل" : "المرسَل إليه"}>
                <input name="party" required maxLength={200} defaultValue={l.party} className={inputClass} />
              </Field>
              {incoming && (
                <Field label="رقم صادرها (اختياري)">
                  <input name="senderNumber" maxLength={60} defaultValue={l.senderNumber} className={inputClass} />
                </Field>
              )}
            </FieldGrid>
          )}
        </>
      )}
      <FieldGrid>
        {!received && (
          <Field label={incoming ? "تاريخ الوصول" : "تاريخ الإرسال"} hint={`يبقى في سنة ${numbers.year}، لأنّ رقم الكتاب منها.`}>
            <input type="date" name="date" required defaultValue={l.date.toISOString().slice(0, 10)} max={todayInBeirut()} className={inputClass} />
          </Field>
        )}
        <ReplyField options={data.replyOptions} value={data.replyToId} incoming={incoming} />
      </FieldGrid>
      <Field label="ملاحظات (اختياري)">
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={l.notes} className={inputClass} />
      </Field>
      {can.renumber && <FirstNumbers year={numbers.year} serial={numbers.serial} number={numbers.number} />}
    </ActionForm>
  );
}

function Files({ data: { place, letter, files, source, can } }: { data: Letter }) {
  const row = "flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-purple/10 p-3";
  const live = files.filter((f) => !f.withdrawnAt);
  const withdrawn = files.filter((f) => f.withdrawnAt);
  return (
    <>
      {live.length === 0 && !source?.files.length && <Empty>لا ملفّات لهذا الكتاب.</Empty>}
      <ul className="space-y-3">
        {source?.files.map((f) => (
          <li key={f.id} className={row}>
            <span className="min-w-0">
              <FileName name={f.originalName} size={f.sizeBytes} />
              <span className="block text-xs text-brand-ink/60">من المرسِل</span>
            </span>
            <FileLinks href={`/admin/letters/files/${f.id}`} name={f.originalName} />
          </li>
        ))}
        {live.map((f) => (
          <li key={f.id} className={row}>
            <span className="min-w-0">
              <FileName name={f.originalName} size={f.sizeBytes} />
              <span className="block text-xs text-brand-ink/60">
                أضافه حساب «{f.uploadedBy}» في {formatDateTime(f.uploadedAt)}
              </span>
            </span>
            <span className="flex flex-wrap items-start gap-2">
              <FileLinks href={`/admin/letters/files/${f.id}`} name={f.originalName} />
              {can.withdrawFiles && (
                <Disclosure label="سحب" variant="danger">
                  <ActionForm action={withdrawLetterFileAction.bind(null, place.key, letter.id, f.id)} submitLabel="سحب الملفّ" variant="danger" success="سُحب الملفّ.">
                    <Field label="السبب" hint="لملفّ رُفع خطأً. لا يعود يفتحه إلّا من يسجّل كتب هذا المستوى.">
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
            {can.openWithdrawn && <FileLinks href={`/admin/letters/files/${f.id}`} name={f.originalName} />}
          </li>
        ))}
      </ul>
      {!!source?.withdrawnFiles && <p className="mt-3 text-xs text-brand-ink/60">سحب المرسِل من هذا الكتاب: {source.withdrawnFiles === 1 ? "ملفًّا واحدًا" : `${source.withdrawnFiles} ملفّات`}.</p>}
    </>
  );
}
