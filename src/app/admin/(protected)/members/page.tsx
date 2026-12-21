import Link from "next/link";
import { Plus, Search, TableProperties } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getMembersScreen } from "@/modules/registry";
import { ACTIVITY_STATUS_LABELS, departureReasonLabel, formatDay, MEMBERSHIP_STATUS_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { Badge, Empty, PageHeader, Pager, Section, Table, inputClass } from "../_registry/ui";
import { buttonClass } from "../_registry/buttons";

export const dynamic = "force-dynamic";

type Params = { q?: string; unit?: string; group?: string; status?: string; page?: string };

/**
 * The member list. The reader's scope is part of the database query: a unit
 * leader sees their unit, a group leader their groups, the troop everyone.
 * Filters come from the address bar and only narrow that set. «السابقون»: for
 * the troop, those whose membership ended; for a unit's or a group's leader,
 * those who left it, with when and why (14b, D133).
 */
export default async function MembersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const status = params.status === "former" || params.status === "all" ? params.status : "current";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(params.page ?? "1", 10) || 1));
  const screen = await load(() =>
    getMembersScreen(actor, {
      search: (params.q ?? "").slice(0, 100),
      unitId: params.unit || undefined,
      groupId: params.group || undefined,
      status,
      page,
    }),
  );
  const query = (overrides: Partial<Params>) => {
    const next = new URLSearchParams();
    const merged = { q: params.q, unit: params.unit, group: params.group, status: params.status, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/admin/members?${s}` : "/admin/members";
  };
  // The same filters, for «قائمة الأعضاء» (10b): columns to choose, print and download.
  const listQuery = new URLSearchParams(
    Object.entries({ q: params.q, unit: params.unit, group: params.group, status: params.status }).filter(
      (e): e is [string, string] => !!e[1],
    ),
  ).toString();

  return (
    <div>
      <PageHeader
        title="الأعضاء"
        subtitle="تظهر لك الأعضاء الذين تشملهم أدوارك. ابحث بالاسم أو برقم العضوية (مثل 1234-5678)."
      >
        {screen.can.listReport && (
          <Link href={`/admin/reports/members${listQuery ? `?${listQuery}` : ""}`} className={buttonClass("secondary")}>
            <TableProperties className="h-4 w-4" aria-hidden="true" />
            قائمة بأعمدة تختارونها
          </Link>
        )}
        {screen.can.create && (
          <Link href="/admin/members/new" className={buttonClass("primary")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            تسجيل عضو جديد
          </Link>
        )}
      </PageHeader>

      <Section title="بحث وتصفية">
        <form action="/admin/members" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block lg:col-span-2">
            <span className="sr-only">بحث</span>
            <input name="q" defaultValue={params.q ?? ""} placeholder="الاسم أو رقم العضوية" className={inputClass} />
          </label>
          <label className="block">
            <span className="sr-only">الوحدة</span>
            <select name="unit" defaultValue={params.unit ?? ""} className={inputClass}>
              <option value="">كلّ الوحدات</option>
              {screen.filters.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="sr-only">المجموعة</span>
            <select name="group" defaultValue={params.group ?? ""} className={inputClass}>
              <option value="">كلّ المجموعات</option>
              {screen.filters.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="sr-only">الحالة</span>
            <select name="status" defaultValue={status} className={inputClass}>
              <option value="current">الأعضاء الحاليّون</option>
              {screen.can.seeFormer && <option value="former">الأعضاء السابقون</option>}
              {screen.can.seeFormer && <option value="all">الجميع</option>}
            </select>
          </label>
          <div className="sm:col-span-2 lg:col-span-6">
            <button type="submit" className={buttonClass("secondary")}>
              <Search className="h-4 w-4" aria-hidden="true" />
              بحث
            </button>
          </div>
        </form>
      </Section>

      <Section title={`النتائج (${screen.total})`}>
        {screen.rows.length === 0 ? (
          <Empty>لا يوجد أعضاء مطابقون.</Empty>
        ) : (
          <Table head={["الاسم", "رقم العضوية", "الوحدة", "المجموعات", "الحالة", ...(status === "current" ? [] : ["ترك"])]}>
            {screen.rows.map((m) => (
              <tr key={m.id} className="hover:bg-brand-purple-tint/40">
                <td className="px-2 py-2.5">
                  <Link href={`/admin/members/${m.id}`} className="font-semibold text-brand-purple hover:underline">
                    {m.fullName}
                  </Link>
                </td>
                <td className="px-2 py-2.5 text-xs" dir="ltr">
                  {m.memberCode}
                </td>
                <td className="px-2 py-2.5">{m.unit?.title ?? <span className="text-brand-ink/40">بلا وحدة</span>}</td>
                <td className="px-2 py-2.5">{m.groups.map((g) => g.name).join("، ")}</td>
                <td className="px-2 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {m.membershipStatus !== "ACTIVE" && (
                      <Badge tone={m.membershipStatus === "ENDED" ? "gray" : "amber"}>{MEMBERSHIP_STATUS_LABELS[m.membershipStatus]}</Badge>
                    )}
                    {m.activityStatus && m.activityStatus !== "ACTIVE" && <Badge tone="gray">{ACTIVITY_STATUS_LABELS[m.activityStatus]}</Badge>}
                    {m.membershipStatus === "ACTIVE" && (!m.activityStatus || m.activityStatus === "ACTIVE") && <Badge tone="green">فعّال</Badge>}
                  </div>
                </td>
                {status !== "current" && (
                  <td className="px-2 py-2.5 text-sm">
                    {m.left ? (
                      <>
                        {m.left.place} — <bdi dir="ltr">{formatDay(m.left.date)}</bdi>
                        <span className="block text-xs text-brand-ink/60">{departureReasonLabel(m.left.reason, m.left.level)}</span>
                      </>
                    ) : null}
                  </td>
                )}
              </tr>
            ))}
          </Table>
        )}
        <Pager page={screen.page} pageSize={screen.pageSize} total={screen.total} href={(p) => query({ page: String(p) })} />
      </Section>
    </div>
  );
}
