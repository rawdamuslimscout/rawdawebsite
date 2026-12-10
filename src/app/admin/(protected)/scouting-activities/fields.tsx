import { formatDay } from "@/modules/registry/labels";
import { Check, TextField } from "../_registry/profile-fields";
import { Field, FieldGrid, inputClass } from "../_registry/ui";

/**
 * The fields of an activity, shared by the new and edit forms (server
 * components: plain inputs, read by the actions).
 */

type Type = { id: string; labelAr: string; isActive: boolean };

type ActivitySummary = {
  level: "TROOP" | "UNIT" | "GROUP";
  unit: { title: string } | null;
  group: { name: string } | null;
  units: { title: string }[];
  startDate: Date;
  endDate: Date | null;
  startTime: string;
  endTime: string;
};

/** Where an activity is: the troop (and its units), a unit, or a group of a unit. */
export function placeLabel(a: Pick<ActivitySummary, "level" | "unit" | "group" | "units">) {
  if (a.level === "GROUP") return `${a.group?.name ?? ""} (${a.unit?.title ?? ""})`;
  if (a.level === "UNIT") return a.unit?.title ?? "";
  return a.units.length ? `الفوج: ${a.units.map((u) => u.title).join("، ")}` : "الفوج";
}

/** The dates of an activity, with its times when set. */
export function whenLabel(a: Pick<ActivitySummary, "startDate" | "endDate" | "startTime" | "endTime">) {
  const days = a.endDate && a.endDate.getTime() !== a.startDate.getTime() ? `${formatDay(a.startDate)} – ${formatDay(a.endDate)}` : formatDay(a.startDate);
  const times = a.startTime ? ` · ${a.startTime}${a.endTime ? `–${a.endTime}` : ""}` : "";
  return days + times;
}

type Unit = { id: string; title: string };

export function ActivityFields({
  types,
  units,
  value,
  today,
}: {
  types: Type[];
  /** The units a troop activity may concern (shown only for troop activities). */
  units?: { all: Unit[]; checked: string[] } | null;
  value?: {
    typeId: string;
    title: string;
    startDate: Date;
    endDate: Date | null;
    startTime: string;
    endTime: string;
    location: string;
    description: string;
  };
  today: string;
}) {
  return (
    <>
      <FieldGrid>
        <Field label="نوع النشاط">
          <select name="typeId" required defaultValue={value?.typeId ?? ""} className={inputClass}>
            <option value="" disabled>
              اختر النوع
            </option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.labelAr}
                {t.isActive ? "" : " (لم يعد معتمدًا)"}
              </option>
            ))}
          </select>
        </Field>
        <TextField name="title" label="العنوان" value={value?.title} max={200} hint="اختياري: يُستعمل اسم النوع إن تُرك فارغًا." />
        <Field label="تاريخ البدء">
          <input name="startDate" type="date" required defaultValue={value ? formatDay(value.startDate) : today} className={inputClass} />
        </Field>
        <Field label="تاريخ الانتهاء" hint="للأنشطة التي تمتدّ أيامًا، كالمخيّم: يُسجَّل الحضور لكلّ يوم.">
          <input name="endDate" type="date" defaultValue={formatDay(value?.endDate)} className={inputClass} />
        </Field>
        <Field label="وقت البدء">
          <input name="startTime" type="time" defaultValue={value?.startTime ?? ""} dir="ltr" className={inputClass} />
        </Field>
        <Field label="وقت الانتهاء">
          <input name="endTime" type="time" defaultValue={value?.endTime ?? ""} dir="ltr" className={inputClass} />
        </Field>
        <TextField name="location" label="المكان" value={value?.location} max={200} hint="للاجتماع الأسبوعي: يُستعمل مكان اجتماع الوحدة إن تُرك فارغًا." />
        <TextField name="description" label="الوصف (اختياري)" value={value?.description} max={1000} />
      </FieldGrid>
      {units && units.all.length > 0 && (
        <Field label="الوحدات المعنية" hint="لأنشطة الفوج فقط. تظهر في لائحة الحضور أسماء أعضاء هذه الوحدات. إن لم تُختر وحدة، يُضاف المشاركون بأسمائهم.">
          <input type="hidden" name="unitsShown" value="1" />
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
            {units.all.map((u) => (
              <Check key={u.id} name="unitIds" value={u.id} label={u.title} checked={units.checked.includes(u.id)} />
            ))}
          </div>
        </Field>
      )}
    </>
  );
}
