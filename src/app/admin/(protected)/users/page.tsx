import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getUsersScreen } from "@/modules/registry";
import { formatDateTime } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { buttonClass } from "../_registry/buttons";
import { Badge, Empty, Field, FieldGrid, PageHeader, Pager, Section, Table, inputClass } from "../_registry/ui";
import { WaitingAccess } from "../_registry/waiting-access";
import { createUserAction } from "./actions";

export const dynamic = "force-dynamic";

type Params = { q?: string; status?: string; page?: string };

/** Accounts of the portal: who can sign in, with which roles. For account administrators only. */
export default async function UsersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const status = params.status === "inactive" || params.status === "all" ? params.status : "active";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(params.page ?? "1", 10) || 1));
  const screen = await load(() => getUsersScreen(actor, { search: (params.q ?? "").slice(0, 100), status, page }));
  const href = (p: number) => {
    const next = new URLSearchParams();
    if (params.q) next.set("q", params.q);
    if (params.status) next.set("status", params.status);
    next.set("page", String(p));
    return `/admin/users?${next}`;
  };

  return (
    <div>
      <PageHeader
        title="الحسابات"
        subtitle="الحساب هو وسيلة الدخول إلى البوابة، والدور هو ما يسمح به. صلاحيات المهامّ تأتي مع التكليف، والأدوار الأخرى تُمنح هنا. حسابات الأعضاء تُنشأ من صفحة العضو؛ وهنا حسابات من ليس لهم ملفّ في السجلّ."
      >
        <Disclosure label="حساب جديد" variant="primary">
          <ActionForm action={createUserAction} submitLabel="إنشاء" success="أُنشئ الحساب. أصدر له رابط التفعيل." redirectTo="/admin/users/">
            <FieldGrid>
              <Field label="اسم المستخدم" hint="أحرف لاتينية صغيرة وأرقام و . _ - (3 أحرف على الأقل).">
                <input name="username" required dir="ltr" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,63}" className={inputClass} />
              </Field>
              <Field label="الاسم الظاهر">
                <input name="displayName" required maxLength={100} className={inputClass} />
              </Field>
              <Field label="البريد الإلكتروني (اختياري)">
                <input name="email" type="email" dir="ltr" maxLength={200} className={inputClass} />
              </Field>
            </FieldGrid>
          </ActionForm>
        </Disclosure>
      </PageHeader>

      {screen.waiting.length > 0 && (
        <Section
          title={`صلاحيات بانتظار التأكيد (${screen.waiting.length})`}
          description="كُلّف هؤلاء بمهامّ صلاحياتها أوسع من صلاحيات من كلّفهم. تسري بعد تأكيدها هنا، وتنتهي بانتهاء المهمّة."
        >
          <WaitingAccess rows={screen.waiting} />
        </Section>
      )}

      <Section title="بحث">
        <Form action="/admin/users" className="flex flex-wrap gap-3">
          <input name="q" defaultValue={params.q ?? ""} placeholder="اسم المستخدم أو الاسم أو رقم العضوية" className={`${inputClass} max-w-sm`} />
          <select name="status" defaultValue={status} className={`${inputClass} max-w-[12rem]`}>
            <option value="active">الحسابات الفعّالة</option>
            <option value="inactive">الحسابات الموقوفة</option>
            <option value="all">الكلّ</option>
          </select>
          <button type="submit" className={buttonClass("secondary")}>
            <Search className="h-4 w-4" aria-hidden="true" />
            بحث
          </button>
        </Form>
      </Section>

      <Section title={`الحسابات (${screen.total})`}>
        {screen.rows.length === 0 ? (
          <Empty>لا توجد حسابات مطابقة.</Empty>
        ) : (
          <Table head={["الاسم", "اسم المستخدم", "العضو", "الأدوار", "آخر دخول"]}>
            {screen.rows.map((u) => (
              <tr key={u.id} className={u.isActive ? "" : "opacity-60"}>
                <td className="px-2 py-2.5">
                  <Link href={`/admin/users/${u.id}`} className="font-semibold text-brand-purple hover:underline">
                    {u.displayName}
                  </Link>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {!u.isActive && <Badge tone="gray">موقوف</Badge>}
                    {u.isActive && !u.hasPassword && <Badge tone="amber">بانتظار التفعيل</Badge>}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-xs" dir="ltr">
                  {u.username}
                </td>
                <td className="px-2 py-2.5">
                  {u.member ? (
                    <Link href={`/admin/members/${u.member.id}`} className="hover:underline">
                      {u.member.fullName}
                    </Link>
                  ) : u.linkedToMember ? (
                    <span className="text-brand-ink/55">مرتبط بعضو</span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {u.roles.map((r) => (
                      <Badge key={r.id}>
                        {r.office?.title ?? r.roleName} — {r.scope}
                      </Badge>
                    ))}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-xs">{formatDateTime(u.lastLoginAt) || "—"}</td>
              </tr>
            ))}
          </Table>
        )}
        <Pager page={screen.page} pageSize={screen.pageSize} total={screen.total} href={href} />
      </Section>
    </div>
  );
}
