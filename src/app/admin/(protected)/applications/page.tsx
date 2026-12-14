import Link from "next/link";
import { ExternalLink, Search } from "lucide-react";
import { requireActor } from "@/lib/session";
import { SITE_URL } from "@/lib/site";
import { getJoinSettings, listJoinApplications, type JoinListFilter } from "@/modules/registry";
import { ageText, type JoinStatus } from "@/modules/registry/join-rules";
import { formatDateTime, formatDay, JOIN_STATUS_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm } from "../_registry/forms";
import { Badge, Empty, Field, FieldGrid, inputClass, PageHeader, Pager, Section, Table } from "../_registry/ui";
import { updateJoinSettingsAction } from "./actions";
import { STEP_TONE } from "./parts";

export const dynamic = "force-dynamic";

type Params = { filter?: string; q?: string; page?: string };

const STEPS = Object.keys(JOIN_STATUS_LABELS) as JoinStatus[];
const FILTERS = ["OPEN", ...STEPS, "ALL"] as const;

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
    { key: "ALL", label: "الكلّ", count: all },
  ];

  return (
    <div>
      <PageHeader
        title="طلبات الانتساب"
        subtitle="الطلبات الواردة من نموذج الموقع. ابحث برقم الطلب (مثل 1234-5678)، أو برقم هاتف، أو بجزء من الاسم."
      >
        <Badge tone={settings.isOpen ? "green" : "gray"}>{settings.isOpen ? "النموذج مفتوح على الموقع" : "النموذج مغلق على الموقع"}</Badge>
      </PageHeader>

      <nav aria-label="مراحل الطلبات" className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={href({ filter: t.key === "OPEN" ? undefined : t.key, page: undefined })}
            aria-current={filter === t.key ? "page" : undefined}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
              filter === t.key
                ? "border-brand-purple bg-brand-purple text-white"
                : "border-brand-purple/15 bg-white text-brand-ink/75 hover:bg-brand-purple-tint"
            }`}
          >
            {t.label}
            <span className={`text-xs ${filter === t.key ? "text-white/80" : "text-brand-ink/50"}`}>{t.count}</span>
          </Link>
        ))}
      </nav>

      <Section title={screen.q ? `نتائج البحث (${screen.total})` : `${tabs.find((t) => t.key === filter)?.label ?? ""} (${screen.total})`}>
        <form action="/admin/applications" method="get" role="search" className="mb-4 flex gap-2">
          {filter !== "OPEN" && <input type="hidden" name="filter" value={filter} />}
          <label className="sr-only" htmlFor="q">
            بحث
          </label>
          <input id="q" name="q" defaultValue={screen.q} maxLength={100} placeholder="رقم الطلب، هاتف، أو اسم" className={inputClass} />
          <button type="submit" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-purple px-4 text-sm font-semibold text-white">
            <Search className="h-4 w-4" aria-hidden="true" />
            بحث
          </button>
        </form>
        {screen.rows.length === 0 ? (
          <Empty>{screen.q ? "لا طلبات تطابق البحث." : "لا طلبات هنا."}</Empty>
        ) : (
          <>
            <Table head={["الطلب", "الاسم", "العمر", "الجنس", "تلميذ في الروضة", "المرحلة", "وصل في", "يتابعه"]}>
              {screen.rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
                    {r.reference}
                    {r.siblings > 0 && <span className="ms-1 text-xs text-brand-ink/50">#{r.position}</span>}
                  </td>
                  <td className="px-2 py-2.5">
                    <Link href={`/admin/applications/${r.id}`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                      {r.erased ? <span className="text-brand-ink/50">بيانات محذوفة</span> : r.fullName}
                    </Link>
                    {r.siblings > 0 && <span className="block text-xs text-brand-ink/50">مع {r.siblings === 1 ? "أخ أو أخت" : `${r.siblings} إخوة`} في الطلب نفسه</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5">{r.age != null ? ageText(r.age) : `مواليد ${r.birthYear}`}</td>
                  <td className="px-2 py-2.5">{r.gender === "MALE" ? "ذكر" : "أنثى"}</td>
                  <td className="px-2 py-2.5">{r.isRawdaPupil ? "نعم" : "لا"}</td>
                  <td className="px-2 py-2.5">
                    <Badge tone={STEP_TONE[r.status]}>{JOIN_STATUS_LABELS[r.status]}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-brand-ink/70">{formatDateTime(r.receivedAt)}</td>
                  <td className="px-2 py-2.5 text-brand-ink/70">{r.assignedTo ?? "—"}</td>
                </tr>
              ))}
            </Table>
            <Pager page={screen.page} pageSize={screen.pageSize} total={screen.total} href={(p) => href({ page: p > 1 ? String(p) : undefined })} />
          </>
        )}
      </Section>

      <Section
        title="نموذج الانتساب على الموقع"
        description="يظهر النموذج على صفحة «انضم إلينا» ما دام مفتوحًا. وحين يُغلق، تظهر رسالتكم مع رقم الواتساب."
        actions={
          <a href={`${SITE_URL}/join/apply`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-turquoise-dark hover:underline">
            صفحة النموذج
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        }
      >
        {settings.canEdit ? (
          <ActionForm action={updateJoinSettingsAction} submitLabel="حفظ الإعدادات" success="حُفظت إعدادات النموذج." reset={false}>
            <FieldGrid>
              <Field label="حالة النموذج">
                <select name="isOpen" defaultValue={settings.isOpen ? "true" : "false"} className={inputClass}>
                  <option value="true">مفتوح: يستقبل الطلبات</option>
                  <option value="false">مغلق</option>
                </select>
              </Field>
              <Field label="مدّة الردّ على العائلة (بالأيّام)" hint="تُذكر للعائلة بعد الإرسال: «سنتواصل معكم خلال …».">
                <input name="replyDays" type="number" required min={1} max={60} defaultValue={settings.replyDays} dir="ltr" className={`${inputClass} text-end`} />
              </Field>
            </FieldGrid>
            <Field label="رسالة النموذج المغلق (اختيارية)" hint="مثل: «يُفتح الانتساب في أيلول». إن تُركت فارغة، تظهر رسالة عامّة.">
              <textarea name="closedMessage" rows={3} maxLength={1000} defaultValue={settings.closedMessage} className={`${inputClass} resize-y leading-7`} />
            </Field>
          </ActionForm>
        ) : (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-brand-ink/55">مدّة الردّ</dt>
              <dd>{settings.replyDays} أيّام</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-brand-ink/55">رسالة النموذج المغلق</dt>
              <dd className="whitespace-pre-line">{settings.closedMessage || "—"}</dd>
            </div>
          </dl>
        )}
        {settings.updatedBy && (
          <p className="mt-3 text-xs text-brand-ink/55">
            آخر تعديل: {settings.updatedBy}، {formatDay(settings.updatedAt)}
          </p>
        )}
      </Section>
    </div>
  );
}
