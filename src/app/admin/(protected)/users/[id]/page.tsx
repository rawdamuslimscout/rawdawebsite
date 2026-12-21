import Link from "next/link";
import { beirutToday } from "@/lib/beirut-day";
import { requireActor } from "@/lib/session";
import { getUserScreen } from "@/modules/registry";
import { LINK_PURPOSE_LABELS, SCOPE_TYPE_LABELS, formatDateTime, formatDay } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { Badge, Empty, Facts, Field, FieldGrid, PageHeader, Section, Table, inputClass } from "../../_registry/ui";
import { WaitingAccess } from "../../_registry/waiting-access";
import IssueLink from "../IssueLink";
import {
  cancelLinkAction,
  deactivateUserAction,
  grantRoleAction,
  issueLinkAction,
  reactivateUserAction,
  revokeRoleAction,
  unlinkMemberAction,
} from "../actions";

export const dynamic = "force-dynamic";

/** One account: its details, password link, roles (with their history) and status. */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { user, grants, liveLink, waiting, options, can } = await load(() => getUserScreen(actor, id));
  const today = formatDay(beirutToday());
  const active = grants.filter((g) => !g.revokedAt);
  const revoked = grants.filter((g) => g.revokedAt);

  return (
    <div>
      <PageHeader
        title={user.displayName}
        back={{ href: "/admin/users", label: "الحسابات" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>
              <span dir="ltr">{user.username}</span>
            </Badge>
            {user.isActive ? <Badge tone="green">فعّال</Badge> : <Badge tone="gray">موقوف</Badge>}
            {user.isActive && !user.hasPassword && <Badge tone="amber">بانتظار التفعيل</Badge>}
            {user.self && <Badge tone="gray">حسابك</Badge>}
          </span>
        }
      />

      {!can.manage && (
        <p className="mb-6 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">
          لهذا الحساب أدوار أوسع من صلاحياتك على مستوى الفوج، لذا لا يمكنك تعديل حالته أو كلمة مروره أو سحب أدواره.
        </p>
      )}

      <Section title="الحساب">
        <Facts
          items={[
            { label: "الاسم الظاهر", value: user.displayName },
            { label: "اسم المستخدم", value: <span dir="ltr">{user.username}</span> },
            { label: "البريد الإلكتروني", value: user.email && <span dir="ltr">{user.email}</span> },
            {
              label: "العضو المرتبط",
              value: user.member ? (
                <Link href={`/admin/members/${user.member.id}`} className="font-semibold text-brand-purple hover:underline">
                  {user.member.fullName} (<span dir="ltr">{user.member.memberCode}</span>)
                </Link>
              ) : user.linkedToMember ? (
                "مرتبط بعضو خارج نطاقك"
              ) : null,
            },
            { label: "آخر دخول", value: formatDateTime(user.lastLoginAt) },
            { label: "أُنشئ في", value: formatDateTime(user.createdAt) },
            ...(user.deactivatedAt ? [{ label: "أُوقف في", value: formatDateTime(user.deactivatedAt) }] : []),
          ]}
        />
        {can.unlinkMember && (
          <div className="mt-4">
            <ActionForm
              action={unlinkMemberAction.bind(null, user.id)}
              submitLabel="فكّ الارتباط بالعضو"
              variant="secondary"
              confirm="لن يرى هذا الحساب ملفّ العضو بعد الآن. ملفّ العضو نفسه لا يتغيّر. متابعة؟"
              success="فُكّ الارتباط."
              className=""
            />
          </div>
        )}
      </Section>

      {can.setPassword && (
        <Section
          title="كلمة المرور"
          description="يُصدر رابط لمرّة واحدة صالح 24 ساعة، ترسله أنت إلى صاحب الحساب ليختار كلمة مروره. إصدار رابط جديد يُلغي السابق."
        >
          {liveLink && (
            <p className="mb-3 text-sm text-brand-ink/70">
              يوجد {LINK_PURPOSE_LABELS[liveLink.purpose]} لم يُستعمل بعد، أُصدر في {formatDateTime(liveLink.createdAt)} وينتهي في{" "}
              {formatDateTime(liveLink.expiresAt)}.
            </p>
          )}
          <div className="flex flex-wrap items-start gap-3">
            <IssueLink
              action={issueLinkAction.bind(null, user.id)}
              label={user.hasPassword ? "إصدار رابط لتعيين كلمة مرور جديدة" : "إصدار رابط تفعيل الحساب"}
            />
            {liveLink && (
              <ActionForm
                action={cancelLinkAction.bind(null, user.id)}
                submitLabel="إلغاء الرابط الحالي"
                variant="secondary"
                success="أُلغي الرابط."
                className=""
              />
            )}
          </div>
        </Section>
      )}

      {waiting.length > 0 && (
        <Section title="صلاحيات بانتظار التأكيد" description="من مهامّ صاحب الحساب الحالية. تسري بعد تأكيدها، وتنتهي بانتهاء المهمّة.">
          <WaitingAccess rows={waiting} showAccount={false} />
        </Section>
      )}

      <Section
        title="الأدوار"
        description="الدور يحدّد ما يراه الحساب وما يعدّله، في الفوج أو في وحدة أو مجموعة صغيرة. ما جاء مع مهمّة ينتهي بانتهائها؛ والباقي ممنوح يدويًّا ويبقى حتّى يُسحب."
      >
        {active.length === 0 ? (
          <Empty>لا أدوار لهذا الحساب (يرى ملفّه فقط إن كان مرتبطًا بعضو).</Empty>
        ) : (
          <ul className="space-y-3">
            {active.map((g) => (
              <li key={g.id} className="rounded-xl border border-brand-purple/10 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge>{g.roleName}</Badge>
                  <span>{g.scope}</span>
                  {g.office && (
                    <Badge tone="green">
                      مع مهمّة «{g.office.title}»
                    </Badge>
                  )}
                  {g.office && formatDay(g.office.startDate) > today && (
                    <Badge tone="gray">
                      تسري من&nbsp;<bdi dir="ltr">{formatDay(g.office.startDate)}</bdi>
                    </Badge>
                  )}
                  {g.protected && <Badge tone="amber">يشمل البيانات الصحية</Badge>}
                  <span className="text-xs text-brand-ink/50">
                    منذ {formatDateTime(g.grantedAt)}
                    {g.grantedBy ? ` — ${g.office ? "أعطاه" : "منحه"} ${g.grantedBy}` : ""}
                  </span>
                </div>
                {g.note && <p className="mt-1 text-xs text-brand-ink/60">{g.note}</p>}
                {g.office && g.revocable && (
                  <p className="mt-1 text-xs leading-5 text-brand-ink/60">إن سحبته والمهمّة قائمة، عاد إلى «بانتظار التأكيد». لإنهاء المهمّة نفسها: صفحة العضو.</p>
                )}
                {g.revocable && (
                  <div className="mt-2">
                    <Disclosure label="سحب الدور" variant="danger">
                      <ActionForm
                        action={revokeRoleAction.bind(null, g.id, user.id)}
                        submitLabel="سحب"
                        variant="danger"
                        success="سُحب الدور، ويسري ذلك فورًا."
                      >
                        <Field label="السبب (اختياري)">
                          <input name="reason" maxLength={300} className={inputClass} />
                        </Field>
                      </ActionForm>
                    </Disclosure>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {can.grant && options.roles.length > 0 && (
          <div className="mt-4">
            <Disclosure label="منح دور" variant="primary">
              <ActionForm action={grantRoleAction.bind(null, user.id)} submitLabel="منح" success="مُنح الدور، ويسري فورًا.">
                <FieldGrid>
                  <Field label="الدور" hint="لمن لا مهمّة له تعطيه الصلاحية. تظهر فقط الأدوار التي تملك أنت صلاحياتها على مستوى الفوج.">
                    <select name="roleId" required className={inputClass}>
                      {options.roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.nameAr} ({r.scopeTypes.map((t) => SCOPE_TYPE_LABELS[t]).join("، ")})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="النطاق" hint="يجب أن يكون من النطاقات المذكورة بجانب الدور.">
                    <select name="scope" required className={inputClass}>
                      <option value="ORGANIZATION">الفوج</option>
                      <optgroup label="وحدة">
                        {options.units.map((u) => (
                          <option key={u.id} value={`UNIT:${u.id}`}>
                            {u.title}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="مجموعة صغيرة">
                        {options.groups.map((g) => (
                          <option key={g.id} value={`GROUP:${g.id}`}>
                            {g.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </Field>
                  <Field label="ملاحظة (اختيارية)">
                    <input name="note" maxLength={300} className={inputClass} />
                  </Field>
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          </div>
        )}

        {revoked.length > 0 && (
          <div className="mt-6">
            <p className="mb-2 text-sm font-semibold text-brand-ink/70">أدوار سابقة</p>
            <Table head={["الدور", "النطاق", "مُنح", "سُحب", "السبب"]}>
              {revoked.map((g) => (
                <tr key={g.id} className="text-brand-ink/70">
                  <td className="px-2 py-2">
                    {g.roleName}
                    {g.office && <span className="block text-xs text-brand-ink/55">مع مهمّة «{g.office.title}»</span>}
                  </td>
                  <td className="px-2 py-2">{g.scope}</td>
                  <td className="px-2 py-2 text-xs">
                    {formatDateTime(g.grantedAt)}
                    {g.grantedBy ? ` — ${g.grantedBy}` : ""}
                  </td>
                  <td className="px-2 py-2 text-xs">
                    {formatDateTime(g.revokedAt)}
                    {g.revokedBy ? ` — ${g.revokedBy}` : ""}
                  </td>
                  <td className="px-2 py-2">{g.revokeReason}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </Section>

      {(can.deactivate || can.reactivate) && (
        <Section
          title="حالة الحساب"
          description="الإيقاف يُنهي كلّ جلسات الحساب فورًا ويمنع الدخول، وتبقى أدواره لتعود عند إعادة التفعيل. لا يُحذف أيّ حساب."
        >
          {can.deactivate && (
            <Disclosure label="إيقاف الحساب" variant="danger">
              <ActionForm
                action={deactivateUserAction.bind(null, user.id)}
                submitLabel="إيقاف"
                variant="danger"
                confirm="سيخرج صاحب الحساب من البوابة فورًا ولن يستطيع الدخول. متابعة؟"
                success="أُوقف الحساب."
              >
                <Field label="السبب (اختياري)">
                  <input name="reason" maxLength={300} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          )}
          {can.reactivate && (
            <ActionForm
              action={reactivateUserAction.bind(null, user.id)}
              submitLabel="إعادة تفعيل الحساب"
              success="أُعيد تفعيل الحساب."
              className=""
            />
          )}
        </Section>
      )}
    </div>
  );
}
