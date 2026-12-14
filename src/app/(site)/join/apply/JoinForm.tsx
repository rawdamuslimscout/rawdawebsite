"use client";

import { useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { submitJoinAction } from "./actions";

const inputClass =
  "w-full rounded-xl border border-brand-purple/15 bg-white px-4 py-3 text-base text-brand-ink placeholder:text-brand-ink/40 transition-colors focus:border-brand-purple aria-[invalid=true]:border-red-500 sm:text-sm";
const labelClass = "mb-1.5 block text-sm font-semibold text-brand-ink/80";
const hintClass = "mt-1 text-xs leading-5 text-brand-ink/55";

type Option = { id: string; labelAr: string };
type TroopOption = Option & { isOther: boolean; isNone: boolean };

const RELATIONS: { value: string; label: string }[] = [
  { value: "FATHER", label: "الأب" },
  { value: "MOTHER", label: "الأمّ" },
  { value: "GUARDIAN", label: "الوصيّ" },
  { value: "SELF", label: "المنتسب نفسه" },
  { value: "SIBLING", label: "أخ أو أخت" },
  { value: "RELATIVE", label: "قريب" },
  { value: "FRIEND", label: "صديق" },
  { value: "OTHER", label: "غير ذلك" },
];

function Field({
  id,
  label,
  hint,
  optional,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
        {optional && <span className="ms-1 text-xs font-normal text-brand-ink/50">(اختياري)</span>}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className={hintClass}>
          {hint}
        </p>
      )}
    </div>
  );
}

function Choice({ name, options, invalid, legend }: { name: string; options: { value: string; label: string }[]; invalid: boolean; legend: string }) {
  return (
    <fieldset aria-invalid={invalid || undefined}>
      <legend className={labelClass}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border bg-white px-4 text-sm text-brand-ink has-[:checked]:border-brand-purple has-[:checked]:bg-brand-purple-tint ${
              invalid ? "border-red-500" : "border-brand-purple/15"
            }`}
          >
            <input type="radio" name={name} value={o.value} required className="h-4 w-4 accent-brand-purple" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** One child's block: the data the troop needs to place them (09 §2). */
function ChildBlock({
  fieldKey,
  index,
  troops,
  today,
  invalid,
  onRemove,
}: {
  /** Stable for the block's life, so removing a block keeps what the others hold. */
  fieldKey: number;
  /** Its position now: the heading and the error paths (children.{index}.…). */
  index: number;
  troops: TroopOption[];
  today: string;
  invalid: (field: string) => boolean;
  onRemove?: () => void;
}) {
  const p = `k${fieldKey}_`;
  const [troopId, setTroopId] = useState("");
  const troop = troops.find((t) => t.id === troopId);
  const bad = (f: string) => invalid(`children.${index}.${f}`) || undefined;
  return (
    <fieldset className="rounded-2xl border border-brand-purple/10 bg-brand-cream/60 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <legend className="font-display text-lg font-bold text-brand-ink">{index === 0 ? "المنتسب" : `المنتسب ${index + 1}`}</legend>
        {onRemove && (
          <button type="button" onClick={onRemove} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-red-700 hover:underline">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            إزالة
          </button>
        )}
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id={`${p}fullName`} label="الاسم الثلاثي" hint="الاسم، واسم الأب، واسم العائلة.">
            <input
              id={`${p}fullName`}
              name={`${p}fullName`}
              required
              minLength={2}
              maxLength={150}
              autoComplete="off"
              aria-invalid={bad("fullName")}
              aria-describedby={`${p}fullName-hint`}
              className={inputClass}
            />
          </Field>
        </div>
        <Choice
          name={`${p}gender`}
          legend="الجنس"
          invalid={!!bad("gender")}
          options={[
            { value: "MALE", label: "ذكر" },
            { value: "FEMALE", label: "أنثى" },
          ]}
        />
        <Field id={`${p}dateOfBirth`} label="تاريخ الميلاد">
          <input
            id={`${p}dateOfBirth`}
            name={`${p}dateOfBirth`}
            type="date"
            required
            min="1900-01-01"
            max={today}
            dir="ltr"
            aria-invalid={bad("dateOfBirth")}
            className={`${inputClass} text-end`}
          />
        </Field>
        <div className="sm:col-span-2">
          <Choice
            name={`${p}isRawdaPupil`}
            legend="هل هو من تلامذة مدرسة روضة الفيحاء؟"
            invalid={!!bad("isRawdaPupil")}
            options={[
              { value: "yes", label: "نعم" },
              { value: "no", label: "لا" },
            ]}
          />
        </div>
        <Field id={`${p}school`} label="المدرسة" optional>
          <input id={`${p}school`} name={`${p}school`} maxLength={150} aria-invalid={bad("school")} className={inputClass} />
        </Field>
        <Field id={`${p}schoolClass`} label="الصفّ هذه السنة" optional>
          <input id={`${p}schoolClass`} name={`${p}schoolClass`} maxLength={60} aria-invalid={bad("schoolClass")} className={inputClass} />
        </Field>
        <Field id={`${p}previousTroopId`} label="هل سبق له الانتساب إلى الكشافة؟" optional>
          <select
            id={`${p}previousTroopId`}
            name={`${p}previousTroopId`}
            value={troopId}
            onChange={(e) => setTroopId(e.target.value)}
            aria-invalid={bad("previousTroopId")}
            className={inputClass}
          >
            <option value="">—</option>
            {troops.map((t) => (
              <option key={t.id} value={t.id}>
                {t.labelAr}
              </option>
            ))}
          </select>
        </Field>
        {troop && !troop.isNone && (
          <Field id={`${p}scoutingSinceYear`} label="منذ سنة" optional>
            <input
              id={`${p}scoutingSinceYear`}
              name={`${p}scoutingSinceYear`}
              type="number"
              inputMode="numeric"
              min={1950}
              max={Number(today.slice(0, 4))}
              dir="ltr"
              aria-invalid={bad("scoutingSinceYear")}
              className={`${inputClass} text-end`}
            />
          </Field>
        )}
        {troop?.isOther && (
          <Field id={`${p}previousTroopOther`} label="اسم الفوج">
            <input
              id={`${p}previousTroopOther`}
              name={`${p}previousTroopOther`}
              required
              maxLength={150}
              aria-invalid={bad("previousTroopOther")}
              className={inputClass}
            />
          </Field>
        )}
        <div className="sm:col-span-2">
          <Field id={`${p}relativesInTroop`} label="أقارب أو أصدقاء في الفوج" optional>
            <input
              id={`${p}relativesInTroop`}
              name={`${p}relativesInTroop`}
              maxLength={300}
              aria-invalid={bad("relativesInTroop")}
              className={inputClass}
            />
          </Field>
        </div>
      </div>
    </fieldset>
  );
}

/**
 * The join form (increment 9a, 09 §7): the children first, then the family,
 * then the declaration. Sent with a server action; nothing typed is lost when
 * something must be corrected. On success the form gives way to the
 * reference and what happens next.
 */
export default function JoinForm({
  token: firstToken,
  governorates,
  troops,
  today,
  maxChildren,
  declaration,
  whatsappHref,
}: {
  token: string;
  governorates: Option[];
  troops: TroopOption[];
  today: string;
  maxChildren: number;
  declaration: string;
  whatsappHref: string;
}) {
  // Each block keeps its own key, so removing one keeps what the others hold.
  const [blocks, setBlocks] = useState<number[]>([0]);
  const nextKey = useRef(1);
  const [relation, setRelation] = useState("");
  const [token, setToken] = useState(firstToken);
  const [error, setError] = useState<{ message: string; fields: string[] } | null>(null);
  const [done, setDone] = useState<{ reference: string; replyDays: number } | null>(null);
  const [pending, start] = useTransition();
  const errorRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const invalid = (field: string) => !!error?.fields.includes(field);

  if (done) {
    return (
      <div ref={topRef} role="status" className="rounded-2xl border border-emerald-600/20 bg-emerald-50 p-6 text-center sm:p-8">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden="true" />
        <h2 className="mt-4 font-display text-2xl font-bold text-brand-ink">وصل طلبكم</h2>
        <p className="mt-3 text-sm leading-7 text-brand-ink/75 sm:text-base">رقم الطلب، احتفظوا به واذكروه عند التواصل معنا:</p>
        <p dir="ltr" className="mt-2 font-display text-3xl font-bold tracking-wider text-brand-purple">
          {done.reference}
        </p>
        <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-brand-ink/75 sm:text-base">
          سنتواصل معكم خلال {done.replyDays === 1 ? "يوم واحد" : done.replyDays === 2 ? "يومين" : `${done.replyDays} ${done.replyDays <= 10 ? "أيّام" : "يومًا"}`} لترتيب
          الخطوات التالية.
        </p>
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-purple mt-6">
          <FaWhatsapp className="h-[18px] w-[18px]" aria-hidden="true" />
          لأيّ استفسار: واتساب
        </a>
      </div>
    );
  }

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    // The blocks in order, renamed c0…cN so the action reads them by position.
    const ordered = new FormData();
    for (const [name, value] of data.entries()) {
      if (!/^k\d+_/.test(name)) ordered.append(name, value);
    }
    blocks.forEach((key, i) => {
      for (const [name, value] of data.entries()) {
        const m = /^k(\d+)_(\w+)$/.exec(name);
        if (m && Number(m[1]) === key) ordered.append(`c${i}_${m[2]}`, value);
      }
    });
    ordered.set("childCount", String(blocks.length));
    ordered.set("t", token);
    start(async () => {
      try {
        const result = await submitJoinAction(ordered);
        if (result.ok) {
          setError(null);
          setDone({ reference: result.reference, replyDays: result.replyDays });
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (result.token) setToken(result.token);
        setError({ message: result.error, fields: result.fields ?? [] });
      } catch {
        setError({ message: "تعذّر الاتصال. تحقّقوا من الإنترنت، ثمّ أعيدوا الإرسال.", fields: [] });
      }
      requestAnimationFrame(() => errorRef.current?.focus());
    });
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-8">
      {error && (
        <div ref={errorRef} tabIndex={-1} role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-7 text-red-800 outline-none">
          {error.message}
        </div>
      )}

      <section aria-labelledby="children-h" className="grid gap-5">
        <h2 id="children-h" className="font-display text-xl font-bold text-brand-ink">
          من يرغب في الانتساب؟
        </h2>
        {blocks.map((key, i) => (
          <ChildBlock
            key={key}
            fieldKey={key}
            index={i}
            troops={troops}
            today={today}
            invalid={invalid}
            onRemove={blocks.length > 1 ? () => setBlocks((b) => b.filter((k) => k !== key)) : undefined}
          />
        ))}
        {blocks.length < maxChildren && (
          <button
            type="button"
            onClick={() => setBlocks((b) => [...b, nextKey.current++])}
            className="inline-flex min-h-[44px] items-center gap-2 justify-self-start rounded-xl border border-dashed border-brand-purple/30 px-4 text-sm font-bold text-brand-purple hover:bg-brand-purple-tint"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            إضافة أخ أو أخت
          </button>
        )}
      </section>

      <section aria-labelledby="family-h" className="grid gap-5 rounded-2xl border border-brand-purple/10 bg-white p-5 sm:p-6">
        <h2 id="family-h" className="font-display text-xl font-bold text-brand-ink">
          من يملأ الطلب، وكيف نتواصل معكم
        </h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="fillerName" label="اسمكم">
            <input id="fillerName" name="fillerName" required minLength={2} maxLength={150} autoComplete="name" aria-invalid={invalid("fillerName") || undefined} className={inputClass} />
          </Field>
          <Field id="fillerRelation" label="صلتكم بالمنتسب">
            <select
              id="fillerRelation"
              name="fillerRelation"
              required
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              aria-invalid={invalid("fillerRelation") || undefined}
              className={inputClass}
            >
              <option value="" disabled>
                اختاروا
              </option>
              {RELATIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          {relation === "OTHER" && (
            <Field id="fillerRelationOther" label="ما صلتكم بالمنتسب؟">
              <input id="fillerRelationOther" name="fillerRelationOther" required maxLength={60} aria-invalid={invalid("fillerRelationOther") || undefined} className={inputClass} />
            </Field>
          )}
          {relation !== "FATHER" && relation !== "MOTHER" && (
            <Field id="fillerPhone" label="رقم هاتفكم" optional>
              <input id="fillerPhone" name="fillerPhone" type="tel" inputMode="tel" maxLength={40} dir="ltr" autoComplete="tel" aria-invalid={invalid("fillerPhone") || undefined} className={`${inputClass} text-end`} />
            </Field>
          )}
          <Field id="fatherPhone" label="هاتف الأب" hint="هاتف الأب أو الأمّ، واحد على الأقلّ.">
            <input id="fatherPhone" name="fatherPhone" type="tel" inputMode="tel" maxLength={40} dir="ltr" aria-invalid={invalid("fatherPhone") || undefined} aria-describedby="fatherPhone-hint" className={`${inputClass} text-end`} />
          </Field>
          <Field id="motherPhone" label="هاتف الأمّ">
            <input id="motherPhone" name="motherPhone" type="tel" inputMode="tel" maxLength={40} dir="ltr" aria-invalid={invalid("motherPhone") || undefined} className={`${inputClass} text-end`} />
          </Field>
          <Field id="governorateId" label="المحافظة" optional>
            <select id="governorateId" name="governorateId" defaultValue="" aria-invalid={invalid("governorateId") || undefined} className={inputClass}>
              <option value="">—</option>
              {governorates.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.labelAr}
                </option>
              ))}
            </select>
          </Field>
          <Field id="district" label="القضاء أو المنطقة" optional>
            <input id="district" name="district" maxLength={100} aria-invalid={invalid("district") || undefined} className={inputClass} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="heardFrom" label="كيف عرفتم بالفوج؟" optional>
              <input id="heardFrom" name="heardFrom" maxLength={200} aria-invalid={invalid("heardFrom") || undefined} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="notes" label="ملاحظات" optional>
              <textarea id="notes" name="notes" rows={3} maxLength={1000} aria-invalid={invalid("notes") || undefined} className={`${inputClass} resize-y leading-7`} />
            </Field>
          </div>
        </div>
      </section>

      {/* Left empty by people; automated senders fill it. Hidden from sight and from screen readers,
          clipped in place (an offset far to the left would widen a right-to-left page on phones). */}
      <div aria-hidden="true" className="sr-only">
        <label htmlFor="website">اتركوا هذا الحقل فارغًا</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="grid gap-4">
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-2xl border bg-white p-4 text-sm leading-7 text-brand-ink/80 ${
            invalid("declaration") ? "border-red-500" : "border-brand-purple/15"
          }`}
        >
          <input type="checkbox" name="declaration" required className="mt-1.5 h-4 w-4 shrink-0 accent-brand-purple" />
          <span>{declaration}</span>
        </label>
        <div>
          <button type="submit" disabled={pending} className="btn-purple w-full disabled:opacity-60 sm:w-auto">
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            إرسال الطلب
          </button>
          <p className="mt-2 text-xs leading-6 text-brand-ink/60">
            تصل بياناتكم إلى أمانة سرّ الفوج وحدها، ولا تُنشر. لا نطلب في الموقع أيّ مستند أو معلومات صحية.
          </p>
        </div>
      </div>
    </form>
  );
}
