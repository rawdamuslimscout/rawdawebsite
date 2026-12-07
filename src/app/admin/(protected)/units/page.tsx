import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getUnitsScreen } from "@/modules/registry";
import { GENDER_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { Badge, PageHeader } from "../_registry/ui";

export const dynamic = "force-dynamic";

/** The units the reader's roles cover (the troop: all of them). */
export default async function UnitsPage() {
  const actor = await requireActor();
  const units = await load(() => getUnitsScreen(actor));

  return (
    <div>
      <PageHeader
        title="الوحدات والمجموعات"
        subtitle="الوحدات هي نفسها وحدات الفوج في الموقع؛ مرحلة كلّ وحدة تأتي من صفحة المرحلة التي تتبعها."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {units.map((u) => (
          <Link
            key={u.id}
            href={`/admin/units/${u.id}`}
            className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
          >
            <h2 className="font-display text-base font-semibold text-brand-ink">{u.title}</h2>
            <p className="mt-1 text-xs text-brand-ink/55">{u.stage ?? "بلا مرحلة"}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge>{u.members} عضوًا</Badge>
              <Badge tone="gray">{u.groups} مجموعات</Badge>
              {u.gender && <Badge tone="gray">{GENDER_LABELS[u.gender]}</Badge>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
