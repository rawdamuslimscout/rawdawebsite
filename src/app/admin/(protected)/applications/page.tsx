import Form from "next/form";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ExternalLink, Globe, Hourglass, Inbox, Search, UserCheck, Users, X } from "lucide-react";
import { requireActor } from "@/lib/session";
import { SITE_URL } from "@/lib/site";
import { getJoinSettings, listJoinApplications, type JoinListFilter } from "@/modules/registry";
import { ageText, daysSince, daysText, sinceText } from "@/modules/registry/join-age";
import type { JoinStatus } from "@/modules/registry/join-rules";
import { formatDateTime, formatDay, JOIN_STATUS_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Badge, Field, FieldGrid, inputClass, PageHeader, Pager } from "../_registry/ui";
import { updateJoinSettingsAction } from "./actions";
import { STEP_TONE } from "./parts";

export const dynamic = "force-dynamic";

type Params = { filter?: string; q?: string; page?: string };

const STEPS = Object.keys(JOIN_STATUS_LABELS) as JoinStatus[];
const FILTERS = ["OPEN", ...STEPS, "UNPAID", "ALL"] as const;

type Screen = Awaited<ReturnType<typeof listJoinApplications>>;
type Row = Screen["rows"][number];
type Settings = Awaited<ReturnType<typeof getJoinSettings>>;

function Initial({ name, erased }: { name: string; erased: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold ${
        erased ? "bg-gray-100 text-gray-400" : "bg-brand-purple-tint text-brand-purple"
      }`}
    >
      {erased ? "—" : name.trim().charAt(0)}
    </span>
  );
}

function Received({ row }: { row: Row }) {
  return (
    <span title={formatDateTime(row.receivedAt)} className={row.late ? "font-semibold text-red-700" : "text-brand-ink/70"}>
      {sinceText(daysSince(row.receivedAt))}
    </span>
  );
}

function StepBadges({ row }: { row: Row }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={STEP_TONE[row.status]}>{JOIN_STATUS_LABELS[row.status]}</Badge>
      {row.late && <Badge tone="red">متأخّر</Badge>}
      {row.feePaid === false && <Badge tone="amber">الاشتراك غير مدفوع</Badge>}
    </span>
  );
}

/** The form's state on the website, and the switch that opens or closes it. */
function FormStatus({ settings }: { settings: Settings }) {
  const open = settings.isOpen;
  const hidden = (isOpen: boolean) => (
    <>
      <input type="hidden" name="isOpen" value={isOpen ? "true" : "false"} />
      <input type="hidden" name="replyDays" value={settings.replyDays} />
      <input type="hidden" name="closedMessage" value={settings.closedMessage} />
    </>
  );
  return (
    <section className="mb-6 rounded-2xl border border-brand-purple/10 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-4">
        <span className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${open ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-500"}`}>
          <Globe className="h-5 w-5" aria-hidden="true" />
          {open && <span className="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-bold text-brand-ink">{open ? "النموذج مفتوح على الموقع" : "النموذج مغلق على الموقع"}</p>
          <p className="mt-0.5 text-xs leading-5 text-brand-ink/60">
            {open
              ? `تستقبل صفحة «انضم إلينا» الطلبات، وتَعِد العائلات بالردّ خلال ${daysText(settings.replyDays)}.`
              : settings.closedMessage
                ? `يرى الزوّار رسالتكم: «${settings.closedMessage}»، مع رقم الواتساب.`
                : "يرى الزوّار رسالة عامّة مع رقم الواتساب."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`${SITE_URL}/join/apply`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-brand-turquoise-dark hover:bg-brand-turquoise-tint"
          >
            معاينة الصفحة
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
          {settings.canEdit && (
            <ActionForm
              action={updateJoinSettingsAction}
              submitLabel={open ? "إغلاق النموذج" : "فتح النموذج"}
              variant={open ? "secondary" : "primary"}
              success={open ? "أُغلق النموذج على الموقع." : "فُتح النموذج على الموقع."}
              confirm={
                open
                  ? "يتوقّف استقبال الطلبات عبر الموقع، وتظهر للزوّار رسالة النموذج المغلق. هل تريد المتابعة؟"
                  : "تبدأ صفحة «انضم إلينا» باستقبال الطلبات من العائلات. هل تريد المتابعة؟"
              }
              reset={false}
              className="contents"
            >
              {hidden(!open)}
            </ActionForm>
          )}
        </div>
      </div>
      {settings.canEdit ? (
        <div className="mt-4 border-t border-brand-purple/5 pt-4">
          <Disclosure label="إعدادات النموذج">
            <ActionForm action={updateJoinSettingsAction} submitLabel="حفظ الإعدادات" success="حُفظت إعدادات النموذج." reset={false}>
              <input type="hidden" name="isOpen" value={open ? "true" : "false"} />
              <FieldGrid>
                <Field label="مدّة الردّ على العائلة (بالأيّام)" hint="تُذكر للعائلة بعد الإرسال: «نتواصل معكم خلال …». وبعدها يُعلَّم الطلب الجديد «متأخّرًا».">
                  <input name="replyDays" type="number" required min={1} max={60} defaultValue={settings.replyDays} dir="ltr" className={`${inputClass} text-end`} />
                </Field>
              </FieldGrid>
              <Field label="رسالة النموذج المغلق (اختيارية)" hint="مثل: «يُفتح الانتساب في أيلول». إن تُركت فارغة، تظهر رسالة عامّة.">
                <textarea name="closedMessage" rows={3} maxLength={1000} defaultValue={settings.closedMessage} className={`${inputClass} resize-y leading-7`} />
              </Field>
            </ActionForm>
          </Disclosure>
          {settings.updatedBy && (
            <p className="mt-3 text-xs text-brand-ink/50">
              آخر تعديل: {settings.updatedBy}، {formatDay(settings.updatedAt)}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-brand-ink/55">
          مدّة الردّ: {daysText(settings.replyDays)}. تفتح أمانة سرّ الفوج النموذج وتغلقه.
        </p>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  href,
  icon: Icon,
  tone = "purple",
}: {
  label: string;
  value: number;
  note: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "purple" | "amber" | "red" | "gray";
}) {
  const tones = {
    purple: "bg-brand-purple-tint text-brand-purple",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
    gray: "bg-gray-100 text-gray-500",
  };
  return (
    <Link
      href={href}
      className={`group rounded-2xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${tone === "red" ? "border-red-200" : "border-brand-purple/10"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-brand-ink/60">{label}</span>
        <span className={`flex h-8 w-8 items-center justify-center rounded-full ${tones[tone]}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className={`mt-1 font-display text-3xl font-bold ${tone === "red" ? "text-red-700" : "text-brand-ink"}`}>{value}</p>
      <p className="mt-0.5 truncate text-xs text-brand-ink/55">{note}</p>
    </Link>
  );
}

/**
 * «طلبات الانتساب» (09 §7): the applications from the website's form, by
 * step, newest first. Readers of applications see them; those who process
 * them also take them, follow them up and open or close the form.
 */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const filter = ((FILTERS as readonly string[]).includes(params.filter ?? "") ? params.filter : "OPEN") as JoinListFilter;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(params.page ?? "1", 10) || 1));
  const q = (params.q ?? "").slice(0, 100);
  const [screen, settings] = await Promise.all([
    load(() => listJoinApplications(actor, { filter, q, page })),
    load(() => getJoinSettings(actor)),
  ]);
  const open = screen.counts.NEW + screen.counts.IN_PROGRESS + screen.counts.WAITING;
  const all = STEPS.reduce((n, s) => n + screen.counts[s], 0);
  const href = (overrides: Partial<Params>) => {
    const next = new URLSearchParams();
    const merged = { filter: filter === "OPEN" ? undefined : filter, q: q || undefined, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, String(v));
    const s = next.toString();
    return s ? `/admin/applications?${s}` : "/admin/applications";
  };
  const tabs: { key: JoinListFilter; label: string; count: number }[] = [
    { key: "OPEN", label: "المفتوحة", count: open },
    ...STEPS.filter((s) => s !== "ACCEPTED" || screen.counts.ACCEPTED > 0).map((s) => ({ key: s, label: JOIN_STATUS_LABELS[s], count: screen.counts[s] })),
    // Accepted, «الاشتراك» not paid yet (9b).
    ...(screen.unpaid > 0 || filter === "UNPAID" ? [{ key: "UNPAID" as const, label: "لم يُدفع الاشتراك", count: screen.unpaid }] : []),
    { key: "ALL", label: "الكلّ", count: all },
  ];
  const current = tabs.find((t) => t.key === filter)?.label ?? "";
  const oldestDays = screen.oldestNewAt ? daysSince(screen.oldestNewAt) : null;

  return (
    <div>
      <PageHeader title="طلبات الانتساب" subtitle="الطلبات الواردة من نموذج «انضم إلينا» على الموقع، ومتابعتها حتى الردّ على كلّ عائلة." />

      <FormStatus settings={settings} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="جديدة"
          value={screen.counts.NEW}
          note={oldestDays === null ? "لا طلبات تنتظر الاستلام" : `أقدمها وصل ${sinceText(oldestDays)}`}
          href="/admin/applications?filter=NEW"
          icon={Inbox}
          tone="amber"
        />
        <Stat
          label="متأخّرة"
          value={screen.late}
          note={`جديدة منذ أكثر من ${daysText(screen.replyDays)}`}
          href="/admin/applications?filter=NEW"
          icon={AlertTriangle}
          tone={screen.late > 0 ? "red" : "gray"}
        />
        <Stat label="قيد المتابعة" value={screen.counts.IN_PROGRESS} note="استلمها أحد ويتابعها" href="/admin/applications?filter=IN_PROGRESS" icon={UserCheck} />
        <Stat label="قائمة الانتظار" value={screen.counts.WAITING} note="لا مكان لها الآن" href="/admin/applications?filter=WAITING" icon={Hourglass} />
      </div>

      <section className="rounded-2xl border border-brand-purple/10 bg-white shadow-sm">
        <div className="border-b border-brand-purple/5 p-4 sm:p-5">
          <nav aria-label="حالات الطلبات" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
            {tabs.map((t) => (
              <Link
                key={t.key}
                href={href({ filter: t.key === "OPEN" ? undefined : t.key, page: undefined })}
                aria-current={filter === t.key ? "page" : undefined}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors ${
                  filter === t.key ? "bg-brand-purple text-white" : "text-brand-ink/70 hover:bg-brand-purple-tint"
                }`}
              >
                {t.label}
                <span
                  className={`rounded-full px-1.5 text-[11px] leading-5 ${filter === t.key ? "bg-white/20 text-white" : "bg-brand-ink/5 text-brand-ink/55"}`}
                >
                  {t.count}
                </span>
              </Link>
            ))}
          </nav>
          <Form action="/admin/applications" role="search" className="mt-3 flex gap-2">
            {filter !== "OPEN" && <input type="hidden" name="filter" value={filter} />}
            <label className="sr-only" htmlFor="q">
              بحث
            </label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-ink/35" aria-hidden="true" />
              <input id="q" name="q" defaultValue={screen.q} maxLength={100} placeholder="رقم الطلب، رقم هاتف، أو جزء من الاسم" className={`${inputClass} ps-10`} />
            </div>
            <button type="submit" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-purple px-4 text-sm font-semibold text-white hover:bg-brand-purple-dark">
              بحث
            </button>
            {screen.q && (
              <Link href={href({ q: undefined, page: undefined })} className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-ink/60 hover:bg-brand-cream">
                <X className="h-4 w-4" aria-hidden="true" />
                مسح
              </Link>
            )}
          </Form>
        </div>

        <div className="flex items-center justify-between px-4 pt-4 sm:px-5">
          <h2 className="font-display text-base font-bold text-brand-purple">
            {screen.q ? `نتائج البحث عن «${screen.q}»` : current}
            <span className="ms-2 text-sm font-normal text-brand-ink/50">{screen.total}</span>
          </h2>
        </div>

        {screen.rows.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-12 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-cream text-brand-ink/40">
              <Inbox className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-brand-ink/70">{screen.q ? "لا طلبات تطابق البحث." : "لا طلبات هنا."}</p>
            {!screen.q && filter === "OPEN" && (
              <p className="mt-1 text-xs text-brand-ink/50">{settings.isOpen ? "تظهر هنا الطلبات فور وصولها من الموقع." : "النموذج مغلق على الموقع: لا تصل طلبات جديدة."}</p>
            )}
          </div>
        ) : (
          <>
            {/* Phones: one card per application. */}
            <ul className="divide-y divide-brand-purple/5 md:hidden">
              {screen.rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/applications/${r.id}`} className="flex items-start gap-3 px-4 py-3.5 active:bg-brand-purple-tint/40">
                    <Initial name={r.fullName} erased={r.erased} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`truncate font-semibold ${r.erased ? "text-brand-ink/45" : "text-brand-ink"}`}>{r.erased ? "بيانات محذوفة" : r.fullName}</p>
                        <StepBadges row={r} />
                      </div>
                      <p className="mt-0.5 text-xs text-brand-ink/60">
                        {r.age != null ? ageText(r.age) : `مواليد ${r.birthYear}`} · {r.gender === "MALE" ? "ذكر" : "أنثى"}
                        {r.stage && ` · ${r.stage}`}
                        {r.isRawdaPupil && " · تلميذ في الروضة"}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
                        <Received row={r} />
                        <span className="text-brand-ink/30">·</span>
                        <span className="text-brand-ink/50" dir="ltr">
                          {r.reference}
                        </span>
                        {r.assignedTo && (
                          <>
                            <span className="text-brand-ink/30">·</span>
                            <span className="text-brand-ink/60">{r.assignedTo}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <ChevronLeft className="mt-2 h-4 w-4 shrink-0 text-brand-ink/30" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>

            {/* Wider screens: a table; the whole row opens the application. */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-brand-purple/10 text-xs text-brand-ink/50">
                    <th className="px-5 py-3 font-semibold">المنتسب</th>
                    <th className="px-3 py-3 font-semibold">العمر</th>
                    <th className="px-3 py-3 font-semibold">الحالة</th>
                    <th className="px-3 py-3 font-semibold">وصل</th>
                    <th className="px-3 py-3 font-semibold">يتابعه</th>
                    <th className="w-8 px-3 py-3">
                      <span className="sr-only">فتح</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-purple/5">
                  {screen.rows.map((r) => (
                    <tr key={r.id} className="relative transition-colors hover:bg-brand-purple-tint/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Initial name={r.fullName} erased={r.erased} />
                          <div className="min-w-0">
                            <Link
                              href={`/admin/applications/${r.id}`}
                              className={`font-semibold after:absolute after:inset-0 after:content-[''] focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-purple ${
                                r.erased ? "text-brand-ink/45" : "text-brand-ink"
                              }`}
                            >
                              {r.erased ? "بيانات محذوفة" : r.fullName}
                            </Link>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-brand-ink/50">
                              <span dir="ltr">{r.reference}</span>
                              {r.siblings > 0 && (
                                <span className="inline-flex items-center gap-1">
                                  <Users className="h-3 w-3" aria-hidden="true" />
                                  {r.siblings === 1 ? "مع أخ أو أخت" : `مع ${r.siblings} إخوة`}
                                </span>
                              )}
                              {r.isRawdaPupil && <span className="rounded bg-brand-turquoise-tint px-1.5 text-brand-turquoise-dark">تلميذ في الروضة</span>}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-brand-ink/80">
                        {r.age != null ? ageText(r.age) : `مواليد ${r.birthYear}`}
                        <span className="block text-xs text-brand-ink/50">
                          {r.gender === "MALE" ? "ذكر" : "أنثى"}
                          {r.stage && ` · ${r.stage}`}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <StepBadges row={r} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Received row={r} />
                      </td>
                      <td className="px-3 py-3 text-brand-ink/70">{r.assignedTo ?? <span className="text-brand-ink/35">لم يُستلم</span>}</td>
                      <td className="px-3 py-3">
                        <ChevronLeft className="h-4 w-4 text-brand-ink/30" aria-hidden="true" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4 sm:px-5">
              <Pager page={screen.page} pageSize={screen.pageSize} total={screen.total} href={(p) => href({ page: p > 1 ? String(p) : undefined })} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
