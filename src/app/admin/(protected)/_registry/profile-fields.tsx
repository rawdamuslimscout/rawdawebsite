import { formatDay } from "@/modules/registry/labels";
import { Disclosure } from "./forms";
import { RemovedNote } from "./profile-facts";
import { Facts, Field, inputClass } from "./ui";

/**
 * Form fields and the entry card shared by the member's profile pages
 * (profile, scouting). Server components: plain markup, no state.
 */

export type Option = { id: string; labelAr: string; isActive: boolean; isOther?: boolean };

export function OptionSelect({ name, options, value }: { name: string; options: Option[]; value: string | null }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={inputClass}>
      <option value="">غير محدّد</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.labelAr}
          {o.isActive ? "" : " (لم يعد معتمدًا)"}
        </option>
      ))}
    </select>
  );
}

export function EnumSelect<K extends string>({ name, labels, value, empty = "غير محدّد" }: { name: string; labels: Record<K, string>; value: K | null; empty?: string | null }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={inputClass}>
      {empty !== null && <option value="">{empty}</option>}
      {(Object.keys(labels) as K[]).map((k) => (
        <option key={k} value={k}>
          {labels[k]}
        </option>
      ))}
    </select>
  );
}

export function TextField({ name, label, value, max = 150, required = false, ltr = false, type = "text", hint }: {
  name: string;
  label: string;
  value?: string | null;
  max?: number;
  required?: boolean;
  ltr?: boolean;
  type?: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <input name={name} type={type} maxLength={max} required={required} defaultValue={value ?? ""} dir={ltr ? "ltr" : undefined} className={inputClass} />
    </Field>
  );
}

export const PhoneField = (p: { name: string; label: string; value?: string | null; required?: boolean }) => (
  <TextField {...p} type="tel" max={30} ltr hint="كما يُكتب، مع الصفر في أوّله." />
);

export function DateInput({ name, label, value }: { name: string; label: string; value?: Date | null }) {
  return (
    <Field label={label}>
      <input name={name} type="date" defaultValue={formatDay(value)} className={inputClass} />
    </Field>
  );
}

export function Check({ name, label, checked, value }: { name: string; label: string; checked?: boolean; value?: string }) {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink/80">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="h-4 w-4 accent-primary" />
      {label}
    </label>
  );
}

export function NotesInput({ value }: { value?: string }) {
  return <TextField name="notes" label="ملاحظات (اختيارية)" value={value} max={500} />;
}

/** One entry of a multi-row section, with its change and remove forms. */
export function Entry({
  title,
  badge,
  facts,
  removed,
  documents,
  edit,
  remove,
}: {
  title: string;
  badge?: React.ReactNode;
  facts: { label: string; value: React.ReactNode }[];
  removed: { at: Date; by: string | null; reason: string } | null;
  /** The entry's documents (increment 5c), when the reader may see them; also on a removed entry. */
  documents?: React.ReactNode;
  edit?: React.ReactNode;
  remove?: React.ReactNode;
}) {
  return (
    <li className={`rounded-xl border p-4 ${removed ? "border-danger-line bg-danger-soft/30 opacity-80" : "border-brand-purple/10"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className={`font-semibold text-brand-ink ${removed ? "line-through" : ""}`}>{title}</h3>
        {badge}
      </div>
      <Facts items={facts} />
      {documents && <div className="mt-3">{documents}</div>}
      {removed && <RemovedNote removed={removed} />}
      {!removed && (edit || remove) && (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          {edit && <Disclosure label="تعديل">{edit}</Disclosure>}
          {remove && (
            <Disclosure label="حذف بند خاطئ" variant="danger">
              {remove}
            </Disclosure>
          )}
        </div>
      )}
    </li>
  );
}
