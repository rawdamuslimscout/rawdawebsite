import Link from "next/link";
import { requireActor } from "@/lib/session";
import { countBadgeFollowUp, getBadgeGuidesScreen, getBadgeSettings } from "@/modules/registry";
import { load } from "../_registry/load";
import { ActionForm } from "../_registry/forms";
import { buttonClass } from "../_registry/buttons";
import { Badge, Empty, PageHeader, Section } from "../_registry/ui";
import { reminderText } from "./parts";
import { setBadgeGiverAction } from "./progress-actions";

export const dynamic = "force-dynamic";

/**
 * «دليل الشارات» (increment 8a): the Arab Scout Region's four hobby-badge
 * guides. Every account reads them; whoever keeps reference data also sees
 * which units use each guide, and the withdrawn ones. Whoever gives badges
 * finds «متابعة الشارات» here (8b); whoever manages roles, «من يمنح الشارات».
 */
export default async function BadgeGuidesPage() {
  const actor = await requireActor();
  const [{ guides, can }, followUp, settings] = await Promise.all([
    load(() => getBadgeGuidesScreen(actor)),
    load(() => countBadgeFollowUp(actor)),
    load(() => getBadgeSettings(actor)),
  ]);

  return (
    <div>
      <PageHeader
        title="دليل الشارات"
        subtitle="شارات الهواية كما في أدلّة الإقليم الكشفي العربي (طبعة 2020): أسماؤها وصورها ومتطلباتها. تستعمل كلّ وحدة دليل مرحلتها، أو دليلًا آخر يُحدَّد في صفحة الوحدة (وحدة المتقدّم: دليل الكشاف المتقدم)."
      >
        {followUp && (
          <Link href="/admin/badges/follow-up" className={buttonClass("primary")}>
            متابعة الشارات
            {followUp.overdue + followUp.late > 0 && <span className="rounded-full bg-white/25 px-2 text-xs">{followUp.overdue + followUp.late}</span>}
          </Link>
        )}
      </PageHeader>

      {guides.length === 0 ? (
        <Empty>لا أدلّة.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {guides.map((g) => (
            <Link
              key={g.id}
              href={`/admin/badges/${g.key}`}
              className={`block rounded-2xl border bg-white p-5 shadow-sm transition-shadow hover:shadow-md ${g.isActive ? "border-brand-purple/10" : "border-gray-200 opacity-70"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-brand-purple">{g.titleAr}</h2>
                {!g.isActive && <Badge tone="gray">لم يعد مستعملًا</Badge>}
              </div>
              <p className="mt-1 text-xs text-brand-ink/60">
                {g.issuerAr}
                {g.edition ? `، طبعة ${g.edition}` : ""} · مرحلة {g.regionStageAr} في الإقليم
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge>{g.badges} شارة</Badge>
                {g.groups > 0 && <Badge tone="gray">{g.groups} مجموعات</Badge>}
                {g.hasMedals && <Badge tone="amber">أوسمة المجموعات</Badge>}
              </div>
              <dl className="mt-3 space-y-1 text-sm text-brand-ink/75">
                <div>
                  <dt className="inline font-semibold">في الفوج: </dt>
                  <dd className="inline">{g.stage ? `دليل وحدات ${g.stage}` : "لا تستعمله وحدة إلّا إذا حُدِّد لها"}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">تدخّل القائد: </dt>
                  <dd className="inline">بعد {reminderText(g.reminderDays)} من اختيار الشارة دون الحصول عليها</dd>
                </div>
                {can.manage && (
                  <div>
                    <dt className="inline font-semibold">الوحدات: </dt>
                    <dd className="inline">
                      {g.units.length ? g.units.map((u) => `${u.title}${u.own ? " (محدَّد لها)" : ""}`).join("، ") : "لا وحدة"}
                    </dd>
                  </div>
                )}
              </dl>
            </Link>
          ))}
        </div>
      )}

      {settings && <BadgeGivers settings={settings} />}
    </div>
  );
}

/**
 * «من يمنح الشارات» (D108): the troop secretary for the whole troop; the
 * system administrator may let the unit leaders and the unit secretaries
 * give their own unit's members badges, and stop it. Each switch adds or
 * removes badges.manage on the role, as on the roles page.
 */
function BadgeGivers({ settings }: { settings: NonNullable<Awaited<ReturnType<typeof getBadgeSettings>>> }) {
  return (
    <Section
      title="من يمنح الشارات"
      description="يسجّل أمين سرّ الفوج شارات الأعضاء كلّهم: الاختيار، والمتطلبات، والمنح، والتسليم، والتعديل والحذف. ويمكن السماح لقادة الوحدات أو لأمناء سرّها بذلك لأعضاء وحداتهم فقط."
    >
      <ul className="space-y-3">
        {settings.troopSecretary && (
          <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-purple/10 bg-white px-4 py-3">
            <div>
              <p className="font-semibold text-brand-ink">{settings.troopSecretary.nameAr}</p>
              <p className="text-xs text-brand-ink/60">لأعضاء الفوج كلّهم · ممنوح لـ {settings.troopSecretary.holders}</p>
            </div>
            <Badge tone={settings.troopSecretary.gives ? "green" : "gray"}>{settings.troopSecretary.gives ? "يمنح الشارات" : "لا يمنح (عُدّل في صفحة الأدوار)"}</Badge>
          </li>
        )}
        {settings.givers.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-purple/10 bg-white px-4 py-3">
            <div>
              <p className="font-semibold text-brand-ink">{r.nameAr}</p>
              <p className="text-xs text-brand-ink/60">لأعضاء وحدته فقط · ممنوح لـ {r.holders}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={r.gives ? "green" : "gray"}>{r.gives ? "مسموح" : "غير مسموح"}</Badge>
              {settings.mayChange && (
                <ActionForm
                  action={setBadgeGiverAction.bind(null, r.id, !r.gives)}
                  submitLabel={r.gives ? "إيقاف السماح" : "السماح"}
                  variant={r.gives ? "danger" : "primary"}
                  success={r.gives ? "أُوقف السماح." : "سُمح بذلك."}
                  confirm={`${r.gives ? "إيقاف السماح لـ" : "السماح لـ"}«${r.nameAr}» بمنح الشارات لأعضاء وحداتهم؟ يسري على ${r.holders} حساب(ات) فورًا.`}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      {!settings.mayChange && (
        <p className="mt-3 text-xs text-brand-ink/60">يغيّر هذا من يملك إدارة الأدوار وصلاحية منح الشارات للفوج كلّه (مدير النظام).</p>
      )}
    </Section>
  );
}
