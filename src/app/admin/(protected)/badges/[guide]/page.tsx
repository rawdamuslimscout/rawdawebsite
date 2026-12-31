import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getBadgeGuideScreen } from "@/modules/registry";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { TextField } from "../../_registry/profile-fields";
import { Badge, Empty, Facts, Field, inputClass, PageHeader, Section } from "../../_registry/ui";
import { createTroopBadgeAction } from "../actions";
import { BadgePicture, reminderText, ruleText } from "../parts";

export const dynamic = "force-dynamic";

type Shown = Awaited<ReturnType<typeof getBadgeGuideScreen>>["ungrouped"][number];

function BadgeGrid({ guideKey, badges }: { guideKey: string; badges: Shown[] }) {
  if (!badges.length) return <Empty>لا شارات.</Empty>;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {badges.map((b) => (
        <li key={b.id}>
          <Link
            href={`/admin/badges/${guideKey}/${b.slug}`}
            className={`flex h-full flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors hover:bg-brand-purple-tint/40 ${b.isActive ? "border-brand-purple/10" : "border-quiet-line bg-quiet-soft/60 opacity-70"}`}
          >
            <BadgePicture src={b.pictureUrl} alt={b.nameAr} />
            <span className="text-sm font-semibold leading-5 text-brand-ink">{b.nameAr}</span>
            <span className="text-xs text-brand-ink/60">{ruleText(b.passCount, b.requirements)}</span>
            {(b.origin === "TROOP" || !b.isActive) && (
              <span className="flex flex-wrap justify-center gap-1">
                {b.origin === "TROOP" && <Badge tone="green">شارة الفوج</Badge>}
                {!b.isActive && <Badge tone="gray">مخفيّة</Badge>}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One guide: its groups (with their medals) and badges; whoever keeps the catalogue adds the troop's own badges here. */
export default async function BadgeGuidePage({ params }: { params: Promise<{ guide: string }> }) {
  const actor = await requireActor();
  const { guide: guideKey } = await params;
  const { guide, groups, ungrouped, can } = await load(() => getBadgeGuideScreen(actor, guideKey));
  // Badges in use: a keeper also sees the hidden ones, which aren't counted.
  const inUse = (badges: Shown[]) => badges.filter((b) => b.isActive).length;
  const total = groups.reduce((n, g) => n + inUse(g.badges), inUse(ungrouped));

  return (
    <div>
      <PageHeader
        title={guide.titleAr}
        back={{ href: "/admin/badges", label: "دليل الشارات" }}
        subtitle={guide.noticeAr ? `${guide.issuerAr}${guide.edition ? `، طبعة ${guide.edition}` : ""}. ${guide.noticeAr}` : undefined}
      />

      <Section title="الدليل">
        <Facts
          items={[
            { label: "مرحلة الإقليم", value: guide.regionStageAr },
            { label: "في الفوج", value: guide.stage ? `دليل وحدات ${guide.stage}` : "لا تستعمله وحدة إلّا إذا حُدِّد لها في صفحتها" },
            { label: "الشارات", value: String(total) },
            { label: "تدخّل القائد", value: `بعد ${reminderText(guide.reminderDays)} من اختيار الشارة دون الحصول عليها` },
            ...(guide.hasMedals ? [{ label: "الأوسمة", value: "وسام لكلّ مجموعة، بعد عدد من شاراتها" }] : []),
          ]}
        />
        {can.manage && (
          <div className="mt-4">
            <Disclosure label="شارة جديدة للفوج" variant="primary">
              <ActionForm action={createTroopBadgeAction.bind(null, guide.key, guide.id)} submitLabel="إضافة" success="أُضيفت الشارة." redirectTo={`/admin/badges/${guide.key}/`}>
                <p className="text-xs leading-5 text-brand-ink/60">
                  شارة خاصّة بالفوج تُضاف إلى هذا الدليل. تُضاف متطلباتها وقاعدة الحصول عليها في صفحتها بعد الإضافة.
                </p>
                <TextField name="nameAr" label="اسم الشارة" max={100} required />
                {groups.length > 0 && (
                  <Field label="المجموعة">
                    <select name="groupId" defaultValue="" className={inputClass}>
                      <option value="">بلا مجموعة</option>
                      {groups
                        .filter((g) => g.isActive)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.labelAr}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
                <Field label="المقدّمة (اختيارية)" hint="مثلًا: لكي يحصل الكشاف على هذه الشارة عليه أن يجتاز المتطلبات التالية.">
                  <textarea name="introAr" maxLength={500} rows={2} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      {groups.map((g) => (
        <Section
          key={g.id}
          title={g.labelAr}
          description={g.medal ? `${g.medal.nameAr}: بعد ${g.medal.badgeCount} شارات من هذه المجموعة${g.medal.page ? ` (ص ${g.medal.page})` : ""}.` : undefined}
          actions={g.medal ? <BadgePicture src={g.medal.pictureUrl} alt={g.medal.nameAr} size="sm" /> : undefined}
        >
          <BadgeGrid guideKey={guide.key} badges={g.badges} />
        </Section>
      ))}

      {(ungrouped.length > 0 || groups.length === 0) && (
        <Section title={groups.length ? "شارات بلا مجموعة" : "الشارات"}>
          <BadgeGrid guideKey={guide.key} badges={ungrouped} />
        </Section>
      )}
    </div>
  );
}
