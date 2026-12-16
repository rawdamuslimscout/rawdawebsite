import { requireActor } from "@/lib/session";
import { getMeetingForm } from "@/modules/registry";
import { ActionForm } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Field, FieldGrid, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { planMeetingAction } from "../../actions";
import { RecordForm } from "../../meeting-forms";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** ?kind=plan: the invitation to a meeting to come; otherwise the minutes of one already held, with their file (increment 12b2). */
export default async function NewMeetingPage({ params, searchParams }: { params: Promise<{ place: string }>; searchParams: Promise<{ kind?: string | string[] }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const plan = one((await searchParams).kind) === "plan";
  const { place, today, first, next, defaults, names } = await load(() => getMeetingForm(actor, { place: key }));
  const day = today.toISOString().slice(0, 10);
  const back = { href: `/admin/meetings/${place.key}`, label: place.title };

  if (plan)
    return (
      <div className="max-w-3xl">
        <PageHeader title="الدعوة إلى جلسة" back={back} subtitle="يُعدّ النظام نصّ الدعوة ولائحة المدعوّين لتنسخهما إلى واتساب. لا يُرسل شيئًا بنفسه." />
        <Section title="الجلسة">
          <ActionForm action={planMeetingAction.bind(null, place.key)} submitLabel="حفظ وإعداد الدعوة" success="حُفظت الجلسة. انسخ نصّ الدعوة من هذه الصفحة." redirectTo={`/admin/meetings/${place.key}/`}>
            <FieldGrid>
              <Field label="تاريخ الجلسة">
                <input type="date" name="date" required min={day} className={inputClass} />
              </Field>
              <Field label="الساعة">
                <input type="time" name="startTime" defaultValue={defaults.startTime} className={inputClass} />
              </Field>
            </FieldGrid>
            <Field label="المكان">
              <input name="location" maxLength={200} defaultValue={defaults.location} className={inputClass} />
            </Field>
            <Field label="المواضيع (اختياري)" hint="كلّ سطر موضوع. تظهر في الدعوة، ثمّ تُنقل إلى المحضر.">
              <textarea name="topics" rows={5} className={inputClass} />
            </Field>
          </ActionForm>
        </Section>
      </div>
    );

  return (
    <div className="max-w-3xl">
      <PageHeader title="تسجيل محضر" back={back} subtitle="محضر جلسة عُقدت. يمكن رفعه ملفًّا جاهزًا، أو كتابته في الصفحة التالية، أو الاثنان معًا." />
      <datalist id="body-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Section title="الجلسة">
        <RecordForm place={place.key} value={{ date: day, endTime: "", ...defaults }} today={day} next={next} first={first} />
      </Section>
    </div>
  );
}
