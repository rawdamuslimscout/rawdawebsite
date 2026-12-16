import Link from "next/link";
import type { getMeeting } from "@/modules/registry";
import { MEETING_ITEM_LABELS, type MeetingItemKindKey } from "@/modules/registry/meeting-rules";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Text } from "../_registry/ltr-text";
import { Day } from "../_registry/register-parts";
import { Badge, Empty, Field, FieldGrid, inputClass, Section } from "../_registry/ui";
import { addItemsAction, createActivityFromItemAction, removeItemAction, updateItemAction } from "./actions";
import { DoneControls, FollowUpFacts } from "./follow-up";

/** The lines of the minutes (increment 12b2): topics, decisions, tasks and planned activities. */

type Data = Awaited<ReturnType<typeof getMeeting>>;
type Item = Data["items"][number];

const iso = (d: Date) => d.toISOString().slice(0, 10);

const ADD: Record<MeetingItemKindKey, { button: string; label: string; hint?: string; success: string }> = {
  TOPIC: { button: "إضافة مواضيع", label: "المواضيع", hint: "كلّ سطر موضوع.", success: "أُضيفت المواضيع." },
  DECISION: { button: "إضافة مقرّرات", label: "المقرّرات", hint: "كلّ سطر مقرّر. من ينفّذه والموعد يُكتبان للمقرّرات التي تضيفها معًا.", success: "أُضيفت المقرّرات." },
  TASK: { button: "إضافة تكليفات", label: "التكليفات", hint: "كلّ سطر تكليف. المكلَّف والموعد يُكتبان للتكليفات التي تضيفها معًا.", success: "أُضيفت التكليفات." },
  ACTIVITY: { button: "إضافة نشاط", label: "النشاط", success: "أُضيف النشاط." },
};

export function Items({ data, kinds }: { data: Data; kinds: readonly MeetingItemKindKey[] }) {
  const { place, meeting: m, items, can } = data;
  const changes = can.write || (can.edit && m.state === "PLANNED");
  return kinds.map((kind) => {
    const lines = items.filter((i) => i.kind === kind);
    // What was not written is not said: a file may hold it.
    if (!lines.length && !changes) return null;
    return (
      <Section key={kind} title={m.state === "PLANNED" ? "المواضيع" : MEETING_ITEM_LABELS[kind]} description={kind === "TASK" && changes ? "تُتابَع بعد إقفال المحضر في «المتابعة»، حتى يُسجَّل تنفيذها." : undefined}>
        {lines.length === 0 ? (
          <Empty>لم يُكتب شيء هنا بعد.</Empty>
        ) : (
          <ol className="space-y-3">
            {lines.map((i, n) => (
              <li key={i.id} className="rounded-xl border border-brand-purple/10 p-3">
                <div className="flex gap-2 text-sm leading-6 text-brand-ink">
                  <span className="font-semibold text-brand-purple">{n + 1}.</span>
                  <div className="min-w-0 grow">
                    <p className="whitespace-pre-line break-words">
                      <Text value={i.text} />
                    </p>
                    <ItemFacts item={i} closed={!changes} />
                  </div>
                </div>
                {changes && (
                  // A link under the line, not a button: minutes have many lines.
                  <details className="ms-5">
                    <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center text-xs font-semibold text-brand-turquoise-dark hover:underline [&::-webkit-details-marker]:hidden">تعديل</summary>
                    <div className="mt-1 rounded-2xl border border-brand-purple/10 bg-brand-cream/60 p-4">
                      <ActionForm action={updateItemAction.bind(null, place.key, m.id, i.id)} submitLabel="حفظ" success="حُفظ التعديل." reset={false}>
                        <LineFields kind={kind} item={i} />
                      </ActionForm>
                      {!i.doneOn && !i.activity && (
                        <div className="mt-4 border-t border-brand-purple/10 pt-4">
                          <ActionForm action={removeItemAction.bind(null, place.key, m.id, i.id)} submitLabel="حذف من المحضر" variant="danger" success="حُذف البند." confirm="حذف هذا البند من المحضر؟" />
                        </div>
                      )}
                    </div>
                  </details>
                )}
                {can.followUp && i.followUp && (
                  <div className="mt-2">
                    <DoneControls place={place.key} meetingId={m.id} item={i} from={m.date} today={data.today} />
                  </div>
                )}
                {can.createActivity && i.kind === "ACTIVITY" && !i.activity && (
                  <div className="mt-2">
                    <CreateActivity data={data} item={i} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {changes && (
          <div className="mt-4">
            <Disclosure label={ADD[kind].button} variant={lines.length ? "secondary" : "primary"}>
              <ActionForm action={addItemsAction.bind(null, place.key, m.id, kind)} submitLabel="إضافة" success={ADD[kind].success}>
                <LineFields kind={kind} />
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>
    );
  });
}

function ItemFacts({ item: i, closed }: { item: Item; closed: boolean }) {
  const row = "mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brand-ink/65";
  if (i.kind === "ACTIVITY")
    return (
      <p className={row}>
        {i.location && <span>المكان: {i.location}</span>}
        {i.dueDate && (
          <span>
            التاريخ: <Day value={i.dueDate} />
          </span>
        )}
        {i.activity && (
          <span>
            <Badge tone={i.activity.cancelledAt ? "red" : "green"}>{i.activity.cancelledAt ? "أُلغي في الأنشطة" : "أُنشئ في الأنشطة"}</Badge>{" "}
            <Link href={`/admin/scouting-activities/${i.activity.id}`} className="font-semibold text-brand-turquoise-dark hover:underline">
              {i.activity.title}
            </Link>
          </span>
        )}
      </p>
    );
  if (i.kind === "TOPIC" || !(i.assignee || i.dueDate || i.doneOn || i.followUp)) return null;
  return (
    <div className={row}>
      <FollowUpFacts item={closed ? i : { ...i, state: "OPEN" }} kind={false} />
      {!closed && i.kind === "DECISION" && i.followUp && <Badge tone="gray">يُتابَع</Badge>}
      {closed && i.followUp && i.state === "OPEN" && <Badge tone="gray">لم يُنفَّذ بعد</Badge>}
    </div>
  );
}

function LineFields({ kind, item }: { kind: MeetingItemKindKey; item?: Item }) {
  const add = ADD[kind];
  return (
    <>
      <Field label={item ? "النصّ" : add.label} hint={item ? undefined : add.hint}>
        {kind === "ACTIVITY" ? (
          <input name="text" required maxLength={200} defaultValue={item?.text} className={inputClass} />
        ) : (
          <textarea name="text" required rows={item ? 3 : 4} maxLength={item ? 2000 : undefined} defaultValue={item?.text} className={inputClass} />
        )}
      </Field>
      {kind === "ACTIVITY" && (
        <FieldGrid>
          <Field label="المكان">
            <input name="location" maxLength={200} defaultValue={item?.location} className={inputClass} />
          </Field>
          <Field label="التاريخ">
            <input type="date" name="dueDate" defaultValue={item?.dueDate ? iso(item.dueDate) : ""} className={inputClass} />
          </Field>
        </FieldGrid>
      )}
      {(kind === "DECISION" || kind === "TASK") && (
        <FieldGrid>
          <Field label={kind === "TASK" ? "المكلَّف" : "من ينفّذه (اختياري)"}>
            <input name="assignee" maxLength={200} defaultValue={item?.assignee} list="body-names" className={inputClass} />
          </Field>
          <Field label="الموعد (اختياري)">
            <input type="date" name="dueDate" defaultValue={item?.dueDate ? iso(item.dueDate) : ""} className={inputClass} />
          </Field>
        </FieldGrid>
      )}
      {kind === "DECISION" && (
        <label className="flex items-start gap-2 text-sm leading-6 text-brand-ink">
          <input type="checkbox" name="followUp" defaultChecked={item ? item.followUp : true} className="mt-1.5 h-4 w-4 accent-brand-purple" />
          <span>
            يُتابَع حتى يُنفَّذ
            <span className="block text-xs text-brand-ink/60">أزِل العلامة عن مقرّر لا يحتاج إلى تنفيذ، مثل الموافقة على أمر.</span>
          </span>
        </label>
      )}
    </>
  );
}

function CreateActivity({ data: { place, meeting: m, activityTypes }, item: i }: { data: Data; item: Item }) {
  return (
    <Disclosure label="إنشاؤه في الأنشطة" variant="primary">
      <ActionForm action={createActivityFromItemAction.bind(null, place.key, m.id, i.id)} submitLabel="إنشاء النشاط" success="أُنشئ النشاط في «الأنشطة والحضور».">
        <FieldGrid>
          <Field label="نوع النشاط">
            <select name="typeId" required defaultValue="" className={inputClass}>
              <option value="" disabled>
                اختر النوع
              </option>
              {activityTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.labelAr}
                </option>
              ))}
            </select>
          </Field>
          <Field label="اسم النشاط">
            <input name="title" required maxLength={200} defaultValue={i.text.slice(0, 200)} className={inputClass} />
          </Field>
          <Field label="التاريخ">
            <input type="date" name="startDate" required defaultValue={i.dueDate ? iso(i.dueDate) : ""} className={inputClass} />
          </Field>
          <Field label="المكان">
            <input name="location" maxLength={200} defaultValue={i.location} className={inputClass} />
          </Field>
        </FieldGrid>
      </ActionForm>
    </Disclosure>
  );
}
