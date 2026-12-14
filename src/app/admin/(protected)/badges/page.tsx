import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getBadgeGuidesScreen } from "@/modules/registry";
import { load } from "../_registry/load";
import { Badge, Empty, PageHeader } from "../_registry/ui";
import { reminderText } from "./parts";

export const dynamic = "force-dynamic";

/**
 * «دليل الشارات» (increment 8a): the Arab Scout Region's four hobby-badge
 * guides. Every account reads them; whoever keeps reference data also sees
 * which units use each guide, and the withdrawn ones.
 */
export default async function BadgeGuidesPage() {
  const actor = await requireActor();
  const { guides, can } = await load(() => getBadgeGuidesScreen(actor));

  return (
    <div>
      <PageHeader
        title="دليل الشارات"
        subtitle="شارات الهواية كما في أدلّة الإقليم الكشفي العربي (طبعة 2020): أسماؤها وصورها ومتطلباتها. تستعمل كلّ وحدة دليل مرحلتها، أو دليلًا آخر يُحدَّد في صفحة الوحدة (وحدة المتقدّم: دليل الكشاف المتقدم)."
      />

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
    </div>
  );
}
