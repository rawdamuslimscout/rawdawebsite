import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/session";
import { getMeetingsScreen } from "@/modules/registry";
import { load } from "../_registry/load";
import { countLabel, Day } from "../_registry/register-parts";
import { Badge, PageHeader, Section } from "../_registry/ui";

export const dynamic = "force-dynamic";

type Place = Awaited<ReturnType<typeof getMeetingsScreen>>["places"][number];

const LEVELS = [
  { key: "TROOP", title: "الفوج" },
  { key: "UNIT", title: "مجالس الوحدات" },
  { key: "GROUP", title: "اجتماعات المجموعات" },
] as const;

/**
 * «محاضر الجلسات» (increment 12b2): the bodies whose minutes the reader
 * reads, with what waits in each. Someone with one goes straight to it.
 */
export default async function MeetingsPage() {
  const actor = await requireActor();
  const { places, year } = await load(() => getMeetingsScreen(actor));
  if (places.length === 1) redirect(`/admin/meetings/${places[0].key}`);

  return (
    <div>
      <PageHeader title="محاضر الجلسات" subtitle="المجالس التي تطّلع على محاضرها. لكلّ مجلس محاضره وترقيمه." />
      {LEVELS.map((level) => {
        const here = places.filter((p) => p.level === level.key);
        if (!here.length) return null;
        return (
          <Section key={level.key} title={level.title}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {here.map((p) => (
                <PlaceCard key={p.key} place={p} year={year} />
              ))}
            </ul>
          </Section>
        );
      })}
    </div>
  );
}

function PlaceCard({ place: p, year }: { place: Place; year: number }) {
  return (
    <li>
      <Link href={`/admin/meetings/${p.key}`} className="block h-full rounded-xl border border-brand-purple/10 p-4 hover:bg-brand-purple-tint/50">
        <span className="font-semibold text-brand-ink">{p.title}</span>
        <span className="mt-1 block text-xs leading-5 text-brand-ink/60">
          في سنة {year}: {p.minutes === 0 ? "لا محاضر" : countLabel(p.minutes, "محضر واحد", "محضران", "محاضر", "محضرًا")}
          {p.next && (
            <span className="block">
              الجلسة المقبلة: <Day value={p.next} />
            </span>
          )}
        </span>
        {(p.toApprove > 0 || p.toDo > 0 || p.keeps || !p.open) && (
          <span className="mt-2 flex flex-wrap gap-1">
            {p.toApprove > 0 && <Badge tone="amber">{p.approves ? "تنتظر اعتمادك" : "تنتظر الاعتماد"}: {p.toApprove}</Badge>}
            {p.toDo > 0 && <Badge tone={p.late ? "red" : "gray"}>للمتابعة: {p.toDo}{p.late > 0 && ` (متأخّر: ${p.late})`}</Badge>}
            {p.keeps && <Badge tone="green">تكتبها أنت</Badge>}
            {!p.open && <Badge tone="gray">مغلق</Badge>}
          </span>
        )}
      </Link>
    </li>
  );
}
