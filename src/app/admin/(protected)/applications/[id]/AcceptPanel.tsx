"use client";

import { useState } from "react";
import { AlertTriangle, Sparkles } from "lucide-react";
import { ageText } from "@/modules/registry/join-age";
import { suggestUnit, type StageAges, type UnitChoice } from "@/modules/registry/stage-ages";
import { ActionForm } from "../../_registry/forms";
import type { ActionResult } from "../../_registry/types";
import { Field, FieldGrid, inputClass } from "../../_registry/ui";

type Stage = StageAges & { agesText: string };

const GENDER_UNIT = { MALE: "ذكور", FEMALE: "إناث" } as const;

/**
 * «قبول الطلب»: the joining day and the unit. The unit is suggested by the
 * stage of the child's age on the joining day and the unit's gender
 * (stage-ages.ts, as the server computes it) and recomputed when the day
 * changes, until the person accepting picks a unit themselves; any unit may
 * be chosen. The server checks the step, the permissions and the unit again.
 */
export function AcceptPanel({
  action,
  firstName,
  child,
  stages,
  units,
  today,
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  firstName: string;
  child: { gender: "MALE" | "FEMALE"; dateOfBirth: string | null };
  stages: Stage[];
  units: UnitChoice[];
  today: string;
}) {
  const [joinedOn, setJoinedOn] = useState(today);
  const [unitId, setUnitId] = useState(() => suggestUnit(stages, units, child, today).suggested?.id ?? "");
  const [picked, setPicked] = useState(false);

  const suggestion = suggestUnit(stages, units, child, joinedOn);
  const unit = units.find((u) => u.id === unitId) ?? null;
  const female = child.gender === "FEMALE";
  const his = female ? "ها" : "ه";

  const changeDay = (day: string) => {
    setJoinedOn(day);
    // The suggestion follows the day until a unit is picked by hand.
    if (!picked) setUnitId(suggestUnit(stages, units, child, day).suggested?.id ?? "");
  };

  // The units in the menu: those for the child first, then each stage's, then those of no stage.
  const offered = new Set(suggestion.matches.map((u) => u.id));
  const groups = [
    ...stages.map((s) => ({ key: s.id, label: `${s.labelAr} (${s.agesText})`, units: units.filter((u) => u.stageId === s.id && !offered.has(u.id)) })),
    { key: "none", label: "وحدات بلا مرحلة", units: units.filter((u) => u.stageId === null && !offered.has(u.id)) },
  ].filter((g) => g.units.length > 0);
  const option = (u: UnitChoice) => (
    <option key={u.id} value={u.id}>
      {u.title}
      {u.gender ? ` (${GENDER_UNIT[u.gender]})` : ""}
    </option>
  );

  const stageOf = suggestion.stage;
  const ofStage = stageOf ? units.filter((u) => u.stageId === stageOf.id) : [];
  const notSet = ofStage.length > 0 && ofStage.every((u) => u.gender === null);
  let advice: string;
  if (suggestion.age === null) advice = "لا تاريخ ميلاد صالحًا في الطلب ولا يوم انتساب: اختر الوحدة.";
  else if (!stageOf) advice = `عمر${his} يوم الانتساب ${ageText(suggestion.age)}: خارج أعمار مراحل الفوج. اختر الوحدة.`;
  else {
    const base = `عمر${his} يوم الانتساب ${ageText(suggestion.age)}: مرحلة ${stageOf.labelAr} (${stageOf.agesText}).`;
    if (suggestion.suggested) advice = `${base} الوحدة المقترحة: ${suggestion.suggested.title}.`;
    else if (suggestion.matches.length > 1)
      advice = notSet
        ? `${base} لم يُحدَّد جنس وحدات هذه المرحلة بعد (من صفحة كلّ وحدة): اختر إحداها.`
        : `${base} في المرحلة أكثر من وحدة ل${female ? "لإناث" : "لذكور"}: اختر إحداها.`;
    else advice = `${base} لا وحدة في هذه المرحلة ل${female ? "لإناث" : "لذكور"}: اختر الوحدة.`;
  }

  const otherGender = !!unit?.gender && unit.gender !== child.gender;
  const otherStage = !!unit && !!stageOf && unit.stageId !== stageOf.id;
  const confirm = unit
    ? `سيُسجَّل ${firstName} عضوًا في «${unit.title}» من ${joinedOn}، ويصبح الطلب «مقبول». لا رجوع عن القبول. هل تريد المتابعة؟`
    : undefined;

  return (
    <ActionForm action={action} submitLabel="قبول الطلب وتسجيل العضو" success="قُبل الطلب وسُجّل العضو." confirm={confirm} reset={false} redirectTo="/admin/members/">
      <FieldGrid>
        <Field label="يوم الانتساب" hint="يُحسب العمر في هذا اليوم، ومنه يبدأ التنسيب في الوحدة.">
          <input name="joinedOn" type="date" required value={joinedOn} onChange={(e) => changeDay(e.target.value)} className={inputClass} />
        </Field>
        <Field label="الوحدة" hint="يمكن اختيار أيّ وحدة غير المقترحة.">
          <select
            name="unitId"
            required
            value={unitId}
            onChange={(e) => {
              setUnitId(e.target.value);
              setPicked(true);
            }}
            className={inputClass}
          >
            <option value="">اختر الوحدة</option>
            {suggestion.matches.length > 0 && <optgroup label={`لعمر${his} وجنس${his}`}>{suggestion.matches.map(option)}</optgroup>}
            {groups.map((g) => (
              <optgroup key={g.key} label={g.label}>
                {g.units.map(option)}
              </optgroup>
            ))}
          </select>
        </Field>
      </FieldGrid>

      <p className="flex items-start gap-2 rounded-xl bg-brand-purple-tint/50 px-3.5 py-2.5 text-sm leading-6 text-brand-ink" aria-live="polite">
        <Sparkles className="mt-1 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
        <span>{advice}</span>
      </p>
      {(otherGender || otherStage) && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm leading-6 text-amber-900">
          <AlertTriangle className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {otherGender && `هذه الوحدة لل${GENDER_UNIT[unit!.gender!]}. `}
            {otherStage && `هذه الوحدة من مرحلة غير مرحلة عمر${his}. `}
            يُحفظ القبول مع ذلك{otherGender ? "، مع تنبيه في السجلّ" : ""}.
          </span>
        </p>
      )}
    </ActionForm>
  );
}
