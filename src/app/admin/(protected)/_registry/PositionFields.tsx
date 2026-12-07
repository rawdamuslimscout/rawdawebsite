import { POSITION_CATEGORY_LABELS, POSITION_LEVEL_LABELS } from "@/modules/registry/labels";
import { Field, FieldGrid, inputClass } from "./ui";

type Stage = { id: string; labelAr: string };
type Position = {
  titleAr: string;
  category: "LEADERSHIP" | "ADMINISTRATIVE";
  maxHolders: number | null;
  order: number;
  titles: { stageId: string; titleAr: string }[];
};

/**
 * The fields of a position form. Its level is chosen at creation only (the
 * appointments already given keep their meaning), so editing doesn't show it.
 */
export function PositionFields({
  stages,
  position,
  levels,
}: {
  stages: Stage[];
  position?: Position;
  /** At creation: the levels that may be chosen. */
  levels?: ("GROUP" | "UNIT" | "TROOP")[];
}) {
  return (
    <div className="space-y-4">
      <FieldGrid>
        <Field label="اسم المهمة">
          <input name="titleAr" required maxLength={80} defaultValue={position?.titleAr ?? ""} className={inputClass} />
        </Field>
        <Field label="النوع">
          <select name="category" defaultValue={position?.category ?? "LEADERSHIP"} className={inputClass}>
            {Object.entries(POSITION_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        {levels && (
          <Field label="المستوى" hint="لا يتغيّر بعد الإنشاء.">
            <select name="level" defaultValue={levels[0]} className={inputClass}>
              {levels.map((l) => (
                <option key={l} value={l}>
                  {POSITION_LEVEL_LABELS[l]}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="الحدّ الأقصى للمكلّفين" hint="فارغ = بلا حدّ. في كلّ مجموعة أو وحدة حسب المستوى.">
          <input name="maxHolders" type="number" min={1} max={50} defaultValue={position?.maxHolders ?? ""} className={inputClass} />
        </Field>
        <Field label="الترتيب" hint="الأصغر يظهر أوّلًا.">
          <input name="order" type="number" min={0} max={10000} defaultValue={position?.order ?? 500} className={inputClass} />
        </Field>
      </FieldGrid>
      {stages.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold text-brand-ink/80">الاسم في كلّ مرحلة (اختياري)</p>
          <FieldGrid>
            {stages.map((s) => (
              <Field key={s.id} label={s.labelAr}>
                <input
                  name={`title_${s.id}`}
                  maxLength={80}
                  defaultValue={position?.titles.find((t) => t.stageId === s.id)?.titleAr ?? ""}
                  className={inputClass}
                />
              </Field>
            ))}
          </FieldGrid>
        </div>
      )}
    </div>
  );
}
