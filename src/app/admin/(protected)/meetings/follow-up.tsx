import { ActionForm, Disclosure } from "../_registry/forms";
import { Text } from "../_registry/ltr-text";
import { Day } from "../_registry/register-parts";
import { Badge, Field, FieldGrid, inputClass } from "../_registry/ui";
import { markDoneAction, undoDoneAction } from "./actions";
import type { FollowUpState, MeetingItemKindKey } from "@/modules/registry/meeting-rules";

/** A decision or a task, followed up (increment 12b2): on its minutes' page and on «المتابعة». */

export type Followed = {
  id: string;
  kind: MeetingItemKindKey;
  assignee: string;
  dueDate: Date | null;
  followUp: boolean;
  doneOn: Date | null;
  doneNote: string;
  state: FollowUpState;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Who carries it out, until when, and where it stands. */
export function FollowUpFacts({ item: i, kind = true }: { item: Followed; kind?: boolean }) {
  return (
    <>
      {kind && <Badge>{i.kind === "TASK" ? "تكليف" : "مقرّر"}</Badge>}
      {i.assignee && (
        <span>
          {i.kind === "TASK" ? "المكلَّف" : "ينفّذه"}: <span className="font-semibold text-brand-ink">{i.assignee}</span>
        </span>
      )}
      {i.dueDate && (
        <span>
          حتى <Day value={i.dueDate} />
        </span>
      )}
      {i.state === "DONE" && (
        <span>
          <Badge tone="green">نُفّذ</Badge> في <Day value={i.doneOn!} />
          {i.doneNote && (
            <>
              : <Text value={i.doneNote} />
            </>
          )}
        </span>
      )}
      {i.state === "LATE" && <Badge tone="red">متأخّر</Badge>}
    </>
  );
}

/** The secretary writes down that it was carried out, or takes it back. */
export function DoneControls({ place, meetingId, item: i, from, today }: { place: string; meetingId: string; item: Followed; from: Date; today: Date }) {
  return (
    <Disclosure label={i.doneOn ? "تصحيح التنفيذ" : "تسجيل التنفيذ"}>
      <ActionForm action={markDoneAction.bind(null, place, meetingId, i.id)} submitLabel="حفظ" success="سُجّل التنفيذ." reset={false}>
        <FieldGrid>
          <Field label="تاريخ التنفيذ">
            <input type="date" name="doneOn" required defaultValue={iso(i.doneOn ?? today)} min={iso(from)} max={iso(today)} className={inputClass} />
          </Field>
          <Field label="ملاحظة (اختياري)">
            <input name="doneNote" maxLength={1000} defaultValue={i.doneNote} className={inputClass} />
          </Field>
        </FieldGrid>
      </ActionForm>
      {i.doneOn && (
        <div className="mt-4 border-t border-brand-purple/10 pt-4">
          <ActionForm action={undoDoneAction.bind(null, place, meetingId, i.id)} submitLabel="لم يُنفَّذ بعد" variant="danger" success="عاد إلى المفتوحة." />
        </div>
      )}
    </Disclosure>
  );
}
