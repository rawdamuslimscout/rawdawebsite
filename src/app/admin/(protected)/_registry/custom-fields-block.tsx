import type { CustomFieldView } from "@/modules/registry";
import { ANSWER_LABELS, FILE_FIELD_STATE_LABELS, formatDateTime } from "@/modules/registry/labels";
import { setCustomValuesAction } from "../members/[id]/extra/actions";
import { ActionForm, Disclosure } from "./forms";
import { Badge, Facts, Field, FieldGrid, inputClass } from "./ui";

/**
 * The troop's own fields of one section (increment 4d), on whichever member
 * page shows that section: their values, and one form for those the reader
 * may change. Fields hidden by their conditions are not sent by the server;
 * after a save the page shows the fields the new answers open. File fields
 * (increment 5b, the identity PDF included) show their documents' state and
 * lead to the documents page, where they are uploaded and reviewed.
 */

const FILE_TONE = { none: "gray", pending: "amber", verified: "green", rejected: "red" } as const;

/** A file field: its state, the date of its latest document, and the way to its documents. */
function fileValue(field: CustomFieldView, memberId?: string): React.ReactNode {
  const file = field.file;
  if (!file) return null;
  const latest = file.documents[0];
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={FILE_TONE[file.state]}>{FILE_FIELD_STATE_LABELS[file.state]}</Badge>
      {latest && <span className="text-xs text-brand-ink/55">رُفعت {formatDateTime(latest.uploadedAt)}</span>}
      {memberId && (
        // A full page load, never a client navigation: only the documents page may send files to storage (its security policy).
        <a href={`/admin/members/${memberId}/documents?field=${encodeURIComponent(field.key)}`} className="text-xs font-semibold text-brand-purple underline">
          الوثائق
        </a>
      )}
    </span>
  );
}

const Ltr = ({ children }: { children: React.ReactNode }) => <span dir="ltr">{children}</span>;

/** How a stored value reads. */
export function customValueText(field: CustomFieldView): React.ReactNode {
  const [first] = field.value;
  if (first === undefined) return null;
  switch (field.dataType) {
    case "SINGLE_SELECT":
    case "MULTI_SELECT":
      return field.value.map((k) => field.options.find((o) => o.key === k)?.labelAr ?? k).join("، ");
    case "ANSWER":
      return ANSWER_LABELS[first as keyof typeof ANSWER_LABELS] ?? first;
    case "DATE":
    case "INTEGER":
    case "DECIMAL":
    case "PHONE":
    case "EMAIL":
    case "URL":
      return <Ltr>{first}</Ltr>;
    case "DATETIME":
      return <Ltr>{first.replace("T", " ")}</Ltr>;
    default:
      return first;
  }
}

export const customFacts = (fields: CustomFieldView[], memberId?: string) =>
  fields.map((f) => ({ label: `${f.labelAr}${f.isRequired ? " *" : ""}`, value: f.file ? fileValue(f, memberId) : customValueText(f) }));

function Input({ field }: { field: CustomFieldView }) {
  const name = `cf:${field.key}`;
  const value = field.value[0] ?? "";
  switch (field.dataType) {
    case "LONG_TEXT":
      return <textarea name={name} defaultValue={value} maxLength={field.limits.maxLength ?? 2000} rows={3} className={inputClass} />;
    case "INTEGER":
    case "DECIMAL":
      return (
        <input
          name={name}
          type="number"
          step={field.dataType === "INTEGER" ? "1" : "any"}
          min={field.limits.minNumber ?? undefined}
          max={field.limits.maxNumber ?? undefined}
          defaultValue={value}
          dir="ltr"
          className={inputClass}
        />
      );
    case "DATE":
      return <input name={name} type="date" defaultValue={value} className={inputClass} />;
    case "DATETIME":
      return <input name={name} type="datetime-local" defaultValue={value} className={inputClass} />;
    case "PHONE":
      return <input name={name} type="tel" maxLength={30} defaultValue={value} dir="ltr" className={inputClass} />;
    case "EMAIL":
      return <input name={name} type="email" maxLength={254} defaultValue={value} dir="ltr" className={inputClass} />;
    case "URL":
      return <input name={name} type="url" maxLength={500} defaultValue={value} dir="ltr" className={inputClass} />;
    case "ANSWER":
      return (
        <select name={name} defaultValue={value} className={inputClass}>
          <option value="">غير محدّد</option>
          {(Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[])
            .filter((k) => k !== "NOT_PROVIDED")
            .map((k) => (
              <option key={k} value={k}>
                {ANSWER_LABELS[k]}
              </option>
            ))}
        </select>
      );
    case "SINGLE_SELECT":
      return field.displayAs === "radio" ? (
        <div className="flex flex-wrap gap-4">
          {field.options.map((o) => (
            <label key={o.key} className="flex items-center gap-2 text-sm">
              <input type="radio" name={name} value={o.key} defaultChecked={value === o.key} className="h-4 w-4 accent-brand-purple" />
              {o.labelAr}
              {o.isActive ? "" : " (قديم)"}
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm text-brand-ink/60">
            <input type="radio" name={name} value="" defaultChecked={!value} className="h-4 w-4 accent-brand-purple" />
            بلا إجابة
          </label>
        </div>
      ) : (
        <select name={name} defaultValue={value} className={inputClass}>
          <option value="">غير محدّد</option>
          {field.options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.labelAr}
              {o.isActive ? "" : " (قديم)"}
            </option>
          ))}
        </select>
      );
    case "MULTI_SELECT":
      return (
        <div className="flex flex-wrap gap-4">
          {field.options.map((o) => (
            <label key={o.key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={name} value={o.key} defaultChecked={field.value.includes(o.key)} className="h-4 w-4 accent-brand-purple" />
              {o.labelAr}
              {o.isActive ? "" : " (قديم)"}
            </label>
          ))}
        </div>
      );
    default:
      return <input name={name} maxLength={field.limits.maxLength ?? 200} defaultValue={value} className={inputClass} />;
  }
}

/** The custom fields of a section: facts, and a form for the editable ones. */
export function CustomFieldsBlock({ memberId, sectionKey, fields }: { memberId: string; sectionKey: string; fields?: CustomFieldView[] }) {
  if (!fields?.length) return null;
  const editable = fields.filter((f) => f.canEdit && !f.file);
  return (
    <div className="mt-5 border-t border-brand-purple/10 pt-4">
      <p className="mb-3 text-xs font-bold text-brand-purple">{fields.every((f) => f.file) ? "الوثائق" : "معلومات إضافية"}</p>
      <Facts items={customFacts(fields, memberId)} />
      {editable.length > 0 && (
        <div className="mt-4">
          <Disclosure label="تعديل المعلومات الإضافية">
            <ActionForm
              action={setCustomValuesAction.bind(
                null,
                memberId,
                sectionKey,
                editable.map((f) => ({ key: f.key, multi: f.dataType === "MULTI_SELECT" })),
              )}
              submitLabel="حفظ"
              success="تمّ الحفظ."
              reset={false}
            >
              <FieldGrid>
                {editable.map((f) => {
                  const label = `${f.labelAr}${f.isRequired ? " (مطلوب)" : ""}`;
                  const group = f.dataType === "MULTI_SELECT" || (f.dataType === "SINGLE_SELECT" && f.displayAs === "radio");
                  return group ? (
                    <fieldset key={f.key}>
                      <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">{label}</legend>
                      <Input field={f} />
                      {f.helpAr && <span className="mt-1 block text-xs leading-5 text-brand-ink/55">{f.helpAr}</span>}
                    </fieldset>
                  ) : (
                    <Field key={f.key} label={label} hint={f.helpAr || undefined}>
                      <Input field={f} />
                    </Field>
                  );
                })}
              </FieldGrid>
            </ActionForm>
          </Disclosure>
        </div>
      )}
    </div>
  );
}
