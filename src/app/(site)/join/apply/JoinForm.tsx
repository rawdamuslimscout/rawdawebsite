"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { ageOn, ageText, daysText } from "@/modules/registry/join-age";
import { submitJoinAction } from "./actions";

/*
 * The join form (increment 9a, 09 §7), in three steps: the children, the
 * family, then a review and the declaration. Every field stays in the one
 * form while its step is hidden, so nothing typed is lost going back and
 * forth; each step is checked before the next, in Arabic, beside the field.
 * The server checks everything again.
 */

const inputClass =
  "w-full rounded-xl border border-brand-purple/15 bg-white px-4 py-3 text-base text-brand-ink outline-none transition placeholder:text-brand-ink/35 focus:border-brand-purple focus:ring-4 focus:ring-brand-purple/10 aria-[invalid=true]:border-red-500 aria-[invalid=true]:ring-red-500/10 sm:text-sm";
const labelClass = "mb-1.5 block text-sm font-semibold text-brand-ink/85";
const hintClass = "mt-1.5 text-xs leading-5 text-brand-ink/55";

type Option = { id: string; labelAr: string };
type Errors = Record<string, string>;

const STEPS = ["المنتسب", "العائلة", "المراجعة"] as const;

const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيّار", "حزيران", "تمّوز", "آب", "أيلول", "تشرين الأوّل", "تشرين الثاني", "كانون الأوّل"];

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

const HEARD_FROM = ["الأهل أو الأصدقاء", "مدرسة روضة الفيحاء", "إنستغرام", "فيسبوك"];
const HEARD_OTHER = "__other";

const toLatinDigits = (s: string) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
const isRealDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso;
const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);
const dayText = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

function ErrorText({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold leading-5 text-red-700">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

function Field({
  id,
  label,
  hint,
  optional,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  optional?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
        {optional && <span className="ms-1.5 text-xs font-normal text-brand-ink/45">اختياري</span>}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className={hintClass}>
          {hint}
        </p>
      )}
      <ErrorText id={`${id}-error`} message={error} />
    </div>
  );
}

/** Radio buttons shown as large chips: easy to tap, the choice visible at a glance. */
function Chips({
  name,
  legend,
  options,
  error,
  onChange,
}: {
  name: string;
  legend: string;
  options: { value: string; label: string }[];
  error?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <fieldset aria-invalid={!!error || undefined} aria-describedby={error ? `${name}-error` : undefined}>
      <legend className={labelClass}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o, i) => (
          <label
            key={o.value}
            className={`group relative flex min-h-[46px] cursor-pointer items-center gap-2 rounded-xl border bg-white px-4 text-sm font-semibold text-brand-ink/80 transition has-[:checked]:border-brand-purple has-[:checked]:bg-brand-purple has-[:checked]:text-white has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-purple/20 ${
              error ? "border-red-400" : "border-brand-purple/15 hover:border-brand-purple/40"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              data-field={i === 0 ? name : undefined}
              onChange={(e) => onChange?.(e.target.value)}
              className="sr-only"
            />
            <Check className="hidden h-4 w-4 group-has-[:checked]:block" aria-hidden="true" />
            {o.label}
          </label>
        ))}
      </div>
      <ErrorText id={`${name}-error`} message={error} />
    </fieldset>
  );
}

/** The date of birth as day, month and year: clearer than a calendar to scroll back years, and the same on every phone. */
function BirthDate({ p, today, error }: { p: string; today: string; error?: string }) {
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const value = day && month && year ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
  const valid = value && isRealDate(value) && value <= today;
  const age = valid ? ageOn(utcDay(value), utcDay(today)) : null;
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 81 }, (_, i) => thisYear - i);
  // Less padding, and widths that keep «اليوم», «السنة», a chosen year and the longest month's name whole on a
  // 360px phone; below that the year moves under the others rather than being cut.
  const select = `${inputClass.replace("px-4", "ps-2 pe-1")} min-w-0`;
  const errorId = `${p}dateOfBirth-error`;
  return (
    <fieldset aria-describedby={error ? errorId : undefined}>
      <legend className={labelClass}>تاريخ الميلاد</legend>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="اليوم"
          name={`${p}dobDay`}
          value={day}
          onChange={(e) => setDay(e.target.value)}
          data-field={`${p}dateOfBirth`}
          aria-invalid={!!error || undefined}
          className={`${select} flex-[1_1_4.5rem]`}
        >
          <option value="">اليوم</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i + 1} value={String(i + 1)}>
              {i + 1}
            </option>
          ))}
        </select>
        <select aria-label="الشهر" name={`${p}dobMonth`} value={month} onChange={(e) => setMonth(e.target.value)} aria-invalid={!!error || undefined} className={`${select} flex-[2_1_7.25rem]`}>
          <option value="">الشهر</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={String(i + 1)}>
              {m} ({i + 1})
            </option>
          ))}
        </select>
        <select aria-label="السنة" name={`${p}dobYear`} value={year} onChange={(e) => setYear(e.target.value)} aria-invalid={!!error || undefined} className={`${select} flex-[1_1_4.5rem]`}>
          <option value="">السنة</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </select>
      </div>
      <input type="hidden" name={`${p}dateOfBirth`} value={value} />
      {age !== null && !error && (
        <p className="mt-1.5 text-xs font-semibold text-brand-turquoise-dark">العمر اليوم: {ageText(age)}</p>
      )}
      <ErrorText id={errorId} message={error} />
    </fieldset>
  );
}

/** One child's block: the data the troop needs to place them (09 §2). */
function ChildBlock({
  fieldKey,
  index,
  today,
  errors,
  onRemove,
}: {
  /** Stable for the block's life, so removing a block keeps what the others hold. */
  fieldKey: number;
  /** Its position now: the heading. */
  index: number;
  today: string;
  errors: Errors;
  onRemove?: () => void;
}) {
  const p = `k${fieldKey}_`;
  const [pupil, setPupil] = useState("");
  const err = (f: string) => errors[`${p}${f}`];
  return (
    <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 font-display text-lg font-bold text-brand-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-purple-tint text-sm text-brand-purple">{index + 1}</span>
          {index === 0 ? "بيانات المنتسب" : `المنتسب ${index + 1}`}
        </h3>
        {onRemove && (
          <button type="button" onClick={onRemove} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-red-700 hover:bg-red-50">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            إزالة
          </button>
        )}
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id={`${p}fullName`} label="الاسم الثلاثي" hint="الاسم، واسم الأب، واسم العائلة." error={err("fullName")}>
            <input
              id={`${p}fullName`}
              name={`${p}fullName`}
              data-field={`${p}fullName`}
              maxLength={150}
              autoComplete="off"
              aria-invalid={!!err("fullName") || undefined}
              aria-describedby={err("fullName") ? `${p}fullName-error` : `${p}fullName-hint`}
              className={inputClass}
            />
          </Field>
        </div>
        <Chips
          name={`${p}gender`}
          legend="الجنس"
          error={err("gender")}
          options={[
            { value: "MALE", label: "ذكر" },
            { value: "FEMALE", label: "أنثى" },
          ]}
        />
        <BirthDate p={p} today={today} error={err("dateOfBirth")} />
        <div className="sm:col-span-2">
          <Chips
            name={`${p}isRawdaPupil`}
            legend="هل هو من تلامذة مدرسة روضة الفيحاء؟"
            error={err("isRawdaPupil")}
            onChange={setPupil}
            options={[
              { value: "yes", label: "نعم" },
              { value: "no", label: "لا" },
            ]}
          />
        </div>
        {pupil === "no" && (
          <Field id={`${p}school`} label="المدرسة" optional error={err("school")}>
            <input id={`${p}school`} name={`${p}school`} maxLength={150} aria-invalid={!!err("school") || undefined} className={inputClass} />
          </Field>
        )}
        <Field id={`${p}schoolClass`} label="الصفّ هذه السنة" optional error={err("schoolClass")}>
          <input id={`${p}schoolClass`} name={`${p}schoolClass`} maxLength={60} placeholder="مثال: الخامس" aria-invalid={!!err("schoolClass") || undefined} className={inputClass} />
        </Field>
        <div className="sm:col-span-2">
          <Field id={`${p}relativesInTroop`} label="أقارب أو أصدقاء في الفوج" optional hint="إن كان له إخوة أو أقارب أو أصدقاء في الفوج، اذكروا أسماءهم." error={err("relativesInTroop")}>
            <input
              id={`${p}relativesInTroop`}
              name={`${p}relativesInTroop`}
              maxLength={300}
              aria-invalid={!!err("relativesInTroop") || undefined}
              aria-describedby={`${p}relativesInTroop-hint`}
              className={inputClass}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}

function Stepper({ step, reached, onGo }: { step: number; reached: number; onGo: (step: number) => void }) {
  return (
    <ol className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="خطوات الطلب">
      {STEPS.map((label, i) => {
        const current = i === step;
        const done = i < step || (i <= reached && i !== step);
        return (
          <li key={label}>
            <button
              type="button"
              onClick={() => onGo(i)}
              disabled={i > reached}
              aria-current={current ? "step" : undefined}
              className="group w-full text-start disabled:cursor-default"
            >
              <span className={`block h-1.5 rounded-full transition-colors ${i <= step ? "bg-brand-purple" : done ? "bg-brand-purple/40" : "bg-brand-purple/10"}`} />
              <span className={`mt-2.5 flex items-center gap-2 text-xs font-bold sm:text-sm ${current ? "text-brand-purple" : i <= reached ? "text-brand-ink/70" : "text-brand-ink/40"}`}>
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] ${
                    current ? "bg-brand-purple text-white" : i < step ? "bg-brand-purple/15 text-brand-purple" : "bg-brand-purple/5 text-brand-ink/50"
                  }`}
                >
                  {i < step ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                </span>
                <span className="truncate">
                  {label}
                  {i === 2 && <span className="hidden sm:inline"> والإرسال</span>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

type Snapshot = {
  children: {
    fullName: string;
    gender: string;
    dateOfBirth: string;
    isRawdaPupil: string;
    school: string;
    schoolClass: string;
    relativesInTroop: string;
  }[];
  family: { label: string; value: string; ltr?: boolean }[];
};

function ReviewCard({ title, onEdit, rows }: { title: string; onEdit: () => void; rows: { label: string; value: string; ltr?: boolean }[] }) {
  return (
    <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-bold text-brand-ink">{title}</h3>
        <button type="button" onClick={onEdit} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-purple hover:bg-brand-purple-tint">
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          تعديل
        </button>
      </div>
      <dl className="mt-3 divide-y divide-brand-purple/5 text-sm">
        {rows
          .filter((r) => r.value)
          .map((r) => (
            <div key={r.label} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
              <dt className="text-brand-ink/55">{r.label}</dt>
              <dd className="font-semibold text-brand-ink" dir={r.ltr ? "ltr" : undefined}>
                {r.value}
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

function SidePanel({ maxChildren, replyDays, whatsappHref, telHref, phone }: { maxChildren: number; replyDays: number; whatsappHref: string; telHref: string; phone: string }) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
        <h2 className="font-display text-base font-bold text-brand-ink">قبل أن تبدأوا</h2>
        <ul className="mt-3 space-y-3 text-sm text-brand-ink/75">
          <li className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
            يستغرق الطلب نحو ثلاث دقائق.
          </li>
          <li className="flex items-start gap-2.5">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
            تحتاجون تاريخ ميلاد كلّ منتسب.
          </li>
          <li className="flex items-start gap-2.5">
            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
            ورقم هاتف الأب أو الأمّ.
          </li>
          <li className="flex items-start gap-2.5">
            <Users className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
            يمكن تسجيل حتى {maxChildren} إخوة في طلب واحد.
          </li>
        </ul>
      </div>
      <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
        <h2 className="font-display text-base font-bold text-brand-ink">بعد الإرسال</h2>
        <ol className="mt-3 space-y-3 text-sm text-brand-ink/75">
          {["يصل الطلب إلى أمانة سرّ الفوج.", `نتواصل معكم خلال ${daysText(replyDays)}.`, "نتّفق معكم على الخطوات التالية."].map((t, i) => (
            <li key={t} className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-purple-tint text-[11px] font-bold text-brand-purple">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </div>
      <div className="rounded-2xl bg-brand-purple-tint p-5">
        <p className="flex items-start gap-2.5 text-sm leading-6 text-brand-ink/75">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />
          تصل بياناتكم إلى أمانة سرّ الفوج وحدها، ولا تُنشر. لا نطلب أيّ مستند أو معلومات صحية.
        </p>
        <p className="mt-4 text-sm font-semibold text-brand-ink">لديكم سؤال؟</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-brand-purple hover:bg-brand-purple hover:text-white">
            <FaWhatsapp className="h-4 w-4" aria-hidden="true" />
            واتساب
          </a>
          <a href={telHref} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-brand-purple hover:bg-brand-purple hover:text-white">
            <Phone className="h-4 w-4" aria-hidden="true" />
            <span dir="ltr">{phone}</span>
          </a>
        </div>
      </div>
    </div>
  );
}

function Success({ reference, replyDays, names, whatsappHref }: { reference: string; replyDays: number; names: string[]; whatsappHref: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="mx-auto max-w-2xl rounded-3xl border border-brand-purple/10 bg-white p-6 text-center shadow-sm sm:p-10">
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
        <CheckCircle2 className="h-9 w-9 text-emerald-600" aria-hidden="true" />
      </span>
      <h2 className="mt-5 font-display text-2xl font-bold text-brand-ink sm:text-3xl">وصل طلبكم، شكرًا لكم</h2>
      {names.length > 0 && <p className="mt-2 text-sm text-brand-ink/65">طلب انتساب {names.join(" و")}</p>}
      <p className="mt-6 text-sm font-semibold text-brand-ink/70">رقم الطلب</p>
      <div className="mt-2 inline-flex max-w-full flex-wrap items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-brand-purple/25 bg-brand-purple-tint px-5 py-3">
        {/* One line on every phone: broken at the hyphen, the reference reads backwards. */}
        <span dir="ltr" className="whitespace-nowrap font-display text-2xl font-bold tracking-wider text-brand-purple sm:text-3xl">
          {reference}
        </span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(reference).then(() => setCopied(true));
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-bold text-brand-purple hover:bg-brand-purple hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          {copied ? "نُسخ" : "نسخ"}
        </button>
      </div>
      <p className="mt-2 text-xs text-brand-ink/55">احتفظوا به واذكروه عند التواصل معنا.</p>

      <ol className="mx-auto mt-8 max-w-sm space-y-4 text-start text-sm">
        {[
          { text: "وصل الطلب إلى أمانة سرّ الفوج.", done: true },
          { text: `نتواصل معكم خلال ${daysText(replyDays)}.`, done: false },
          { text: "نتّفق معكم على الخطوات التالية.", done: false },
        ].map((s, i) => (
          <li key={s.text} className="flex items-center gap-3">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                s.done ? "bg-emerald-600 text-white" : "bg-brand-purple-tint text-brand-purple"
              }`}
            >
              {s.done ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
            </span>
            <span className={s.done ? "font-semibold text-brand-ink" : "text-brand-ink/70"}>{s.text}</span>
          </li>
        ))}
      </ol>

      <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row">
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-purple">
          <FaWhatsapp className="h-[18px] w-[18px]" aria-hidden="true" />
          لأيّ استفسار: واتساب
        </a>
        <Link href="/" className="btn border border-brand-purple/20 bg-white text-brand-purple hover:bg-brand-purple-tint">
          الصفحة الرئيسية
        </Link>
      </div>
    </div>
  );
}

export default function JoinForm({
  token: firstToken,
  governorates,
  today,
  maxChildren,
  declaration,
  replyDays,
  whatsappHref,
  telHref,
  phone,
}: {
  token: string;
  governorates: Option[];
  today: string;
  maxChildren: number;
  declaration: string;
  replyDays: number;
  whatsappHref: string;
  telHref: string;
  phone: string;
}) {
  // Each block keeps its own key, so removing one keeps what the others hold.
  const [blocks, setBlocks] = useState<number[]>([0]);
  const nextKey = useRef(1);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [relation, setRelation] = useState("");
  const [heard, setHeard] = useState("");
  const [token, setToken] = useState(firstToken);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [done, setDone] = useState<{ reference: string; replyDays: number; names: string[] } | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const headingRefs = useRef<(HTMLHeadingElement | null)[]>([]);

  if (done) {
    return <Success reference={done.reference} replyDays={done.replyDays} names={done.names} whatsappHref={whatsappHref} />;
  }

  const values = () => new FormData(formRef.current ?? undefined);
  const get = (data: FormData, name: string) => {
    const v = data.get(name);
    return typeof v === "string" ? v.trim() : "";
  };

  /** The step's own checks, in Arabic; the server checks everything again. */
  const check = (which: number): Errors => {
    const data = values();
    const found: Errors = {};
    if (which === 0) {
      for (const key of blocks) {
        const p = `k${key}_`;
        if (get(data, `${p}fullName`).length < 2) found[`${p}fullName`] = "اكتبوا الاسم الثلاثي.";
        if (!get(data, `${p}gender`)) found[`${p}gender`] = "اختاروا الجنس.";
        const dob = get(data, `${p}dateOfBirth`);
        if (!dob) found[`${p}dateOfBirth`] = "اختاروا اليوم والشهر والسنة.";
        else if (!isRealDate(dob)) found[`${p}dateOfBirth`] = "هذا التاريخ غير موجود. تحقّقوا من اليوم والشهر.";
        else if (dob > today) found[`${p}dateOfBirth`] = "تاريخ الميلاد بعد اليوم.";
        if (!get(data, `${p}isRawdaPupil`)) found[`${p}isRawdaPupil`] = "اختاروا نعم أو لا.";
      }
    }
    if (which === 1) {
      const rel = get(data, "fillerRelation");
      if (!rel) found.fillerRelation = "اختاروا صلتكم بالمنتسب.";
      if (rel === "OTHER" && !get(data, "fillerRelationOther")) found.fillerRelationOther = "اكتبوا صلتكم بالمنتسب.";
      if (get(data, "fillerName").length < 2) found.fillerName = "اكتبوا اسمكم.";
      const digits = (name: string) => toLatinDigits(get(data, name)).replace(/\D/g, "").length;
      for (const name of ["fillerPhone", "fatherPhone", "motherPhone"]) {
        const n = digits(name);
        if (n > 0 && (n < 7 || n > 15)) found[name] = "رقم الهاتف غير مكتمل.";
      }
      if (!get(data, "fatherPhone") && !get(data, "motherPhone")) {
        found.fatherPhone = "اكتبوا هاتف الأب أو الأمّ، واحدًا على الأقلّ.";
      }
      if (heard === HEARD_OTHER && !get(data, "heardFrom")) found.heardFrom = "اكتبوا كيف عرفتم بالفوج، أو اختاروا جوابًا آخر.";
    }
    if (which === 2 && data.get("declaration") !== "on") found.declaration = "الموافقة على الإقرار مطلوبة لإرسال الطلب.";
    return found;
  };

  const focusFirst = (found: Errors) => {
    const first = Object.keys(found)[0];
    if (!first) return;
    requestAnimationFrame(() => {
      const el = formRef.current?.querySelector<HTMLElement>(`[data-field="${first}"], [name="${first}"]`);
      el?.focus();
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const show = (next: number) => {
    setStep(next);
    setReached((r) => Math.max(r, next));
    requestAnimationFrame(() => {
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      headingRefs.current[next]?.focus({ preventScroll: true });
    });
  };

  const takeSnapshot = () => {
    const data = values();
    const relationLabel = RELATIONS.find((r) => r.value === get(data, "fillerRelation"))?.label ?? "";
    const governorate = governorates.find((g) => g.id === get(data, "governorateId"))?.labelAr ?? "";
    setSnapshot({
      children: blocks.map((key) => {
        const p = `k${key}_`;
        return {
          fullName: get(data, `${p}fullName`),
          gender: get(data, `${p}gender`) === "MALE" ? "ذكر" : "أنثى",
          dateOfBirth: get(data, `${p}dateOfBirth`),
          isRawdaPupil: get(data, `${p}isRawdaPupil`) === "yes" ? "نعم" : "لا",
          school: get(data, `${p}school`),
          schoolClass: get(data, `${p}schoolClass`),
          relativesInTroop: get(data, `${p}relativesInTroop`),
        };
      }),
      family: [
        { label: "من يملأ الطلب", value: `${get(data, "fillerName")} (${get(data, "fillerRelation") === "OTHER" ? get(data, "fillerRelationOther") : relationLabel})` },
        { label: "رقم هاتفكم", value: get(data, "fillerPhone"), ltr: true },
        { label: "هاتف الأب", value: get(data, "fatherPhone"), ltr: true },
        { label: "هاتف الأمّ", value: get(data, "motherPhone"), ltr: true },
        { label: "السكن", value: [governorate, get(data, "district")].filter(Boolean).join("، ") },
        { label: "كيف عرفتم بالفوج", value: get(data, "heardFrom") },
        { label: "ملاحظات", value: get(data, "notes") },
      ],
    });
  };

  const goNext = () => {
    const found = check(step);
    setErrors(found);
    setNotice(null);
    if (Object.keys(found).length) {
      focusFirst(found);
      return;
    }
    if (step === 1) takeSnapshot();
    show(step + 1);
  };

  const goTo = (target: number) => {
    if (target > reached || target === step) return;
    if (target === 2) {
      // Going forward to the review again: the steps before it must still be complete.
      for (const s of [0, 1]) {
        const found = check(s);
        if (Object.keys(found).length) {
          setErrors(found);
          show(s);
          focusFirst(found);
          return;
        }
      }
      takeSnapshot();
    }
    setErrors({});
    show(target);
  };

  /** Server paths (children.1.dateOfBirth, fatherPhone) → the fields here, and the step that holds the first. */
  const fromServer = (paths: string[]): { found: Errors; step: number } => {
    const found: Errors = {};
    let first = 2;
    for (const path of paths) {
      const child = /^children\.(\d+)\.(\w+)/.exec(path);
      if (child) {
        const key = blocks[Number(child[1])];
        if (key !== undefined) found[`k${key}_${child[2]}`] = "تحقّقوا من هذا الحقل.";
        first = Math.min(first, 0);
      } else {
        const name = path.split(".")[0];
        found[name] = "تحقّقوا من هذا الحقل.";
        first = Math.min(first, name === "declaration" ? 2 : name === "children" ? 0 : 1);
      }
    }
    return { found, step: first };
  };

  const send = () => {
    const found = check(2);
    setErrors(found);
    if (Object.keys(found).length) {
      focusFirst(found);
      return;
    }
    const data = values();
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
    const names = blocks.map((key) => get(data, `k${key}_fullName`).split(/\s+/)[0]).filter(Boolean);
    start(async () => {
      try {
        const result = await submitJoinAction(ordered);
        if (result.ok) {
          setErrors({});
          setNotice(null);
          setDone({ reference: result.reference, replyDays: result.replyDays, names });
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (result.token) setToken(result.token);
        setNotice(result.error);
        if (result.fields?.length) {
          const mapped = fromServer(result.fields);
          setErrors(mapped.found);
          if (mapped.step !== step) show(mapped.step);
          focusFirst(mapped.found);
          return;
        }
      } catch {
        setNotice("تعذّر الاتصال. تحقّقوا من الإنترنت، ثمّ أعيدوا الإرسال.");
      }
      requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    });
  };

  /** A field changed: its message goes (the date's from any of its three lists; either parent's phone answers «one at least»). */
  const clearFor = (target: EventTarget) => {
    const name = (target as HTMLInputElement).name;
    if (!name) return;
    const key = name.replace(/_dob(Day|Month|Year)$/, "_dateOfBirth");
    const affected =
      key === "fatherPhone" || key === "motherPhone"
        ? ["fatherPhone", "motherPhone"]
        : key === "heardFromChoice"
          ? ["heardFrom"]
          : key === "fillerRelation"
            ? ["fillerRelation", "fillerRelationOther"]
            : [key];
    setErrors((prev) => {
      if (!affected.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of affected) delete next[k];
      return next;
    });
  };

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Enter in a field moves to the next step; only the last step sends.
    if (step < 2) goNext();
    else send();
  };

  const stepHeading = (i: number, title: string, subtitle: string) => (
    <div className="mb-5">
      <h2 id={`join-step-${i}`} ref={(el) => void (headingRefs.current[i] = el)} tabIndex={-1} className="font-display text-xl font-bold text-brand-ink outline-none sm:text-2xl">
        {title}
      </h2>
      <p className="mt-1 text-sm text-brand-ink/60">{subtitle}</p>
    </div>
  );

  const errorCount = Object.keys(errors).length;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
      <div ref={topRef} className="scroll-mt-28">
        <Stepper step={step} reached={reached} onGo={goTo} />

        <form ref={formRef} onSubmit={onSubmit} onChange={(e) => clearFor(e.target)} noValidate className="mt-8">
          {(notice || errorCount > 0) && (
            <div role="alert" className="mb-6 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-7 text-red-800">
              <AlertCircle className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice ?? (errorCount === 1 ? "تحقّقوا من الحقل المعلَّم أدناه." : "تحقّقوا من الحقول المعلَّمة أدناه.")}</span>
            </div>
          )}

          {/* Step 1: the children. */}
          <section hidden={step !== 0} aria-labelledby="join-step-0">
            {stepHeading(0, "من يرغب في الانتساب؟", "بيانات المنتسب كما في الهوية أو وثيقة الولادة.")}
            <div className="rounded-2xl border border-brand-purple/10 bg-brand-purple-tint/60 p-4 text-sm leading-6 text-brand-ink/75 lg:hidden">
              نحو ثلاث دقائق. تحتاجون تاريخ ميلاد كلّ منتسب، ورقم هاتف الأب أو الأمّ.
            </div>
            <div className="mt-4 grid gap-5 lg:mt-0">
              {blocks.map((key, i) => (
                <ChildBlock
                  key={key}
                  fieldKey={key}
                  index={i}
                  today={today}
                  errors={errors}
                  onRemove={
                    blocks.length > 1
                      ? () => {
                          if (window.confirm(`إزالة بيانات المنتسب ${i + 1} من الطلب؟`)) setBlocks((b) => b.filter((k) => k !== key));
                        }
                      : undefined
                  }
                />
              ))}
              {blocks.length < maxChildren && (
                <button
                  type="button"
                  onClick={() => setBlocks((b) => [...b, nextKey.current++])}
                  className="flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-purple/25 text-sm font-bold text-brand-purple transition hover:border-brand-purple/50 hover:bg-brand-purple-tint"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  إضافة أخ أو أخت في الطلب نفسه
                </button>
              )}
            </div>
          </section>

          {/* Step 2: the family. */}
          <section hidden={step !== 1} aria-labelledby="join-step-1">
            {stepHeading(1, "العائلة والتواصل", "نتواصل مع العائلة على هذه الأرقام لترتيب الخطوات التالية.")}
            <div className="grid gap-5">
              <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm sm:p-6">
                <h3 className="font-display text-base font-bold text-brand-ink">من يملأ الطلب؟</h3>
                <div className="mt-4 grid gap-5">
                  <Chips name="fillerRelation" legend="ما صلتكم بالمنتسب؟" options={RELATIONS} error={errors.fillerRelation} onChange={setRelation} />
                  {relation === "OTHER" && (
                    <Field id="fillerRelationOther" label="اكتبوا صلتكم بالمنتسب" error={errors.fillerRelationOther}>
                      <input
                        id="fillerRelationOther"
                        name="fillerRelationOther"
                        data-field="fillerRelationOther"
                        maxLength={60}
                        aria-invalid={!!errors.fillerRelationOther || undefined}
                        className={inputClass}
                      />
                    </Field>
                  )}
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id="fillerName" label="اسمكم" error={errors.fillerName}>
                      <input id="fillerName" name="fillerName" data-field="fillerName" maxLength={150} autoComplete="name" aria-invalid={!!errors.fillerName || undefined} className={inputClass} />
                    </Field>
                    {relation !== "FATHER" && relation !== "MOTHER" && (
                      <Field id="fillerPhone" label="رقم هاتفكم" optional error={errors.fillerPhone}>
                        <input
                          id="fillerPhone"
                          name="fillerPhone"
                          data-field="fillerPhone"
                          type="tel"
                          inputMode="tel"
                          maxLength={40}
                          dir="ltr"
                          autoComplete="tel"
                          placeholder="70 123 456"
                          aria-invalid={!!errors.fillerPhone || undefined}
                          className={`${inputClass} text-end`}
                        />
                      </Field>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm sm:p-6">
                <h3 className="font-display text-base font-bold text-brand-ink">هاتف الوالدين</h3>
                <p className="mt-1 text-xs leading-5 text-brand-ink/55">واحد على الأقلّ. ويمكن كتابة الرقم بأيّ شكل، مثل 03 123 456 أو ‎+961 70 123 456.</p>
                <div className="mt-4 grid gap-5 sm:grid-cols-2">
                  <Field id="fatherPhone" label={relation === "FATHER" ? "هاتف الأب (هاتفكم)" : "هاتف الأب"} error={errors.fatherPhone}>
                    <input
                      id="fatherPhone"
                      name="fatherPhone"
                      data-field="fatherPhone"
                      type="tel"
                      inputMode="tel"
                      maxLength={40}
                      dir="ltr"
                      autoComplete={relation === "FATHER" ? "tel" : "off"}
                      placeholder="70 123 456"
                      aria-invalid={!!errors.fatherPhone || undefined}
                      className={`${inputClass} text-end`}
                    />
                  </Field>
                  <Field id="motherPhone" label={relation === "MOTHER" ? "هاتف الأمّ (هاتفكم)" : "هاتف الأمّ"} error={errors.motherPhone}>
                    <input
                      id="motherPhone"
                      name="motherPhone"
                      data-field="motherPhone"
                      type="tel"
                      inputMode="tel"
                      maxLength={40}
                      dir="ltr"
                      autoComplete={relation === "MOTHER" ? "tel" : "off"}
                      placeholder="71 123 456"
                      aria-invalid={!!errors.motherPhone || undefined}
                      className={`${inputClass} text-end`}
                    />
                  </Field>
                </div>
              </div>

              <div className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm sm:p-6">
                <h3 className="font-display text-base font-bold text-brand-ink">
                  معلومات إضافية <span className="ms-1 text-xs font-normal text-brand-ink/45">اختيارية</span>
                </h3>
                <div className="mt-4 grid gap-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id="governorateId" label="المحافظة" error={errors.governorateId}>
                      <select id="governorateId" name="governorateId" defaultValue="" aria-invalid={!!errors.governorateId || undefined} className={inputClass}>
                        <option value="">اختاروا</option>
                        {governorates.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.labelAr}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field id="district" label="المنطقة" error={errors.district}>
                      <input id="district" name="district" maxLength={100} placeholder="مثال: أبي سمراء" aria-invalid={!!errors.district || undefined} className={inputClass} />
                    </Field>
                  </div>
                  <Chips
                    name="heardFromChoice"
                    legend="كيف عرفتم بالفوج؟"
                    options={[...HEARD_FROM.map((h) => ({ value: h, label: h })), { value: HEARD_OTHER, label: "غير ذلك" }]}
                    onChange={setHeard}
                  />
                  {heard === HEARD_OTHER ? (
                    <Field id="heardFrom" label="اكتبوا كيف عرفتم بالفوج" error={errors.heardFrom}>
                      <input id="heardFrom" name="heardFrom" data-field="heardFrom" maxLength={200} aria-invalid={!!errors.heardFrom || undefined} className={inputClass} />
                    </Field>
                  ) : (
                    <input type="hidden" name="heardFrom" value={heard} />
                  )}
                  <Field id="notes" label="ملاحظات" hint="ما تودّون أن تعرفه أمانة السرّ قبل التواصل معكم." error={errors.notes}>
                    <textarea id="notes" name="notes" rows={3} maxLength={1000} aria-invalid={!!errors.notes || undefined} aria-describedby="notes-hint" className={`${inputClass} resize-y leading-7`} />
                  </Field>
                </div>
              </div>
            </div>
          </section>

          {/* Step 3: review and send. */}
          <section hidden={step !== 2} aria-labelledby="join-step-2">
            {stepHeading(2, "راجعوا الطلب قبل الإرسال", "تأكّدوا من البيانات، ويمكن تعديل أيّ جزء منها.")}
            {snapshot && (
              <div className="grid gap-4">
                {snapshot.children.map((c, i) => (
                  <ReviewCard
                    key={i}
                    title={snapshot.children.length > 1 ? `المنتسب ${i + 1}` : "المنتسب"}
                    onEdit={() => goTo(0)}
                    rows={[
                      { label: "الاسم", value: c.fullName },
                      { label: "الجنس", value: c.gender },
                      {
                        label: "تاريخ الميلاد",
                        value: isRealDate(c.dateOfBirth) ? `${dayText(c.dateOfBirth)} (${ageText(ageOn(utcDay(c.dateOfBirth), utcDay(today)))})` : "",
                      },
                      { label: "تلميذ في روضة الفيحاء", value: c.isRawdaPupil },
                      { label: "المدرسة", value: c.school },
                      { label: "الصفّ", value: c.schoolClass },
                      { label: "أقارب أو أصدقاء في الفوج", value: c.relativesInTroop },
                    ]}
                  />
                ))}
                <ReviewCard title="العائلة" onEdit={() => goTo(1)} rows={snapshot.family} />
              </div>
            )}
            <label
              className={`mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border bg-white p-4 text-sm leading-7 text-brand-ink/80 shadow-sm has-[:checked]:border-brand-purple has-[:checked]:bg-brand-purple-tint/50 ${
                errors.declaration ? "border-red-500" : "border-brand-purple/15"
              }`}
            >
              <input
                type="checkbox"
                name="declaration"
                data-field="declaration"
                aria-invalid={!!errors.declaration || undefined}
                aria-describedby={errors.declaration ? "declaration-error" : undefined}
                className="mt-1.5 h-5 w-5 shrink-0 accent-brand-purple"
              />
              <span>{declaration}</span>
            </label>
            <ErrorText id="declaration-error" message={errors.declaration} />
          </section>

          {/* Left empty by people; automated senders fill it. Hidden from sight and from screen readers,
              clipped in place (an offset far to the left would widen a right-to-left page on phones). */}
          <div aria-hidden="true" className="sr-only">
            <label htmlFor="website">اتركوا هذا الحقل فارغًا</label>
            <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
          </div>

          <div className="sticky bottom-0 z-10 -mx-5 mt-8 border-t border-brand-purple/10 bg-white/95 px-5 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <div className="flex items-center gap-3">
              {step > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setErrors({});
                    setNotice(null);
                    show(step - 1);
                  }}
                  disabled={pending}
                  className="btn border border-brand-purple/20 bg-white px-5 text-brand-purple hover:bg-brand-purple-tint"
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  السابق
                </button>
              )}
              <button type="submit" disabled={pending} className="btn-purple flex-1 disabled:opacity-60 sm:flex-none">
                {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {step < 2 ? "التالي" : pending ? "جارٍ الإرسال…" : "إرسال الطلب"}
                {step < 2 && <ArrowLeft className="btn-arrow h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </form>
      </div>

      <aside className="hidden lg:sticky lg:top-28 lg:block">
        <SidePanel maxChildren={maxChildren} replyDays={replyDays} whatsappHref={whatsappHref} telHref={telHref} phone={phone} />
      </aside>
    </div>
  );
}
