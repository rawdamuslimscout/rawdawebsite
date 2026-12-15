import { requireActor } from "@/lib/session";
import { PROTECTED_PERMISSIONS } from "@/modules/access/permissions";
import { getRolesScreen } from "@/modules/registry";
import { PERMISSION_GROUPS, SCOPE_TYPE_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Badge, Field, FieldGrid, PageHeader, Section, inputClass } from "../_registry/ui";
import { createRoleAction, setRolePermissionsAction } from "../users/actions";

export const dynamic = "force-dynamic";

const PROTECTED = new Set<string>(PROTECTED_PERMISSIONS);

/**
 * The permission checkboxes. A permission the reader may not add or remove
 * (04 §5) is shown disabled; when the role already has it, a hidden field
 * keeps it, so saving other changes never removes it by accident.
 */
function PermissionChecks({ selected, confer }: { selected: Set<string>; confer: Set<string> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {PERMISSION_GROUPS.map((group) => (
        <fieldset key={group.label} className="rounded-xl border border-brand-purple/10 bg-white p-3">
          <legend className="px-1 text-xs font-bold text-brand-purple">{group.label}</legend>
          <div className="space-y-1.5">
            {group.permissions.map((p) => {
              const mayChange = confer.has(p.key);
              const checked = selected.has(p.key);
              return (
                <label key={p.key} className={`flex items-start gap-2 text-sm ${mayChange ? "" : "opacity-60"}`}>
                  <input
                    type="checkbox"
                    name={mayChange ? "permissions" : undefined}
                    value={p.key}
                    defaultChecked={checked}
                    disabled={!mayChange}
                    className="mt-1 accent-brand-purple"
                  />
                  {!mayChange && checked && <input type="hidden" name="permissions" value={p.key} />}
                  <span>
                    {p.label}
                    {PROTECTED.has(p.key) && <span className="mr-1 text-xs text-amber-700">(محميّة)</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Roles and their permissions; editing follows the no-escalation rule (04 §5). */
export default async function RolesPage() {
  const actor = await requireActor();
  const { roles, can } = await load(() => getRolesScreen(actor));
  const confer = new Set<string>(can.confer);
  const labelOf = new Map(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, p.label] as const)));

  return (
    <div>
      <PageHeader
        title="الأدوار"
        subtitle="كلّ دور مجموعة صلاحيات في الفوج كلّه أو في وحدة أو مجموعة. أدوار المهامّ تأتي مع التكليف بها وتنتهي معه، ويضبط كلّ قائد تفاصيلها لمستواه في «صلاحيات المهامّ»؛ وما سواها يُمنح يدويًّا من صفحة الحساب. الصلاحيات الصحية محميّة: لا يشملها «كلّ الصلاحيات»، ولا يمنحها إلّا من يملك صلاحية منح الأدوار الصحية."
      >
        {can.manageRoles && (
          <Disclosure label="دور جديد" variant="primary">
            <ActionForm action={createRoleAction} submitLabel="إنشاء الدور" success="أُنشئ الدور.">
              <FieldGrid>
                <Field label="اسم الدور">
                  <input name="nameAr" required maxLength={80} className={inputClass} />
                </Field>
                <Field label="الوصف (اختياري)">
                  <input name="description" maxLength={500} className={inputClass} />
                </Field>
              </FieldGrid>
              <fieldset>
                <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">يُمنح على</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  {Object.entries(SCOPE_TYPE_LABELS).map(([k, v]) => (
                    <label key={k} className="flex items-center gap-2">
                      <input type="checkbox" name="scopeTypes" value={k} defaultChecked={k === "ORGANIZATION"} className="accent-brand-purple" />
                      {v}
                    </label>
                  ))}
                </div>
              </fieldset>
              <PermissionChecks selected={new Set()} confer={confer} />
            </ActionForm>
          </Disclosure>
        )}
      </PageHeader>

      {roles.map((role) => (
        <Section
          key={role.id}
          title={role.nameAr}
          description={role.description || undefined}
          actions={
            <div className="flex flex-wrap gap-1.5">
              {role.isSystem && <Badge>أساسي</Badge>}
              {role.retiredAt && <Badge tone="red">لم يعد يُمنح</Badge>}
              {role.grantsAll && <Badge tone="amber">كلّ الصلاحيات (عدا الصحية)</Badge>}
              <Badge tone="gray">{role.scopeTypes.map((t) => SCOPE_TYPE_LABELS[t]).join("، ")}</Badge>
              <Badge tone="gray">ممنوح لـ {role.activeGrants}</Badge>
            </div>
          }
        >
          {role.givenWith.length > 0 && (
            <p className="mb-3 text-sm text-brand-ink/70">يأتي مع: {role.givenWith.join("، ")}.</p>
          )}
          {role.permissions.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {role.permissions.map((p) => (
                <li key={p}>
                  <Badge tone={PROTECTED.has(p) ? "amber" : "gray"}>{labelOf.get(p) ?? p}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            !role.grantsAll && <p className="text-sm text-brand-ink/60">لا صلاحيات.</p>
          )}
          {can.manageRoles && (
            <div className="mt-4">
              <Disclosure label="تعديل الصلاحيات">
                <ActionForm
                  action={setRolePermissionsAction.bind(null, role.id)}
                  submitLabel="حفظ الصلاحيات"
                  success="حُفظت الصلاحيات، وتسري على كلّ من يحمل الدور فورًا."
                  reset={false}
                  confirm={role.activeGrants > 0 ? `يحمل هذا الدور ${role.activeGrants} حساب(ات)، والتغيير يسري عليهم فورًا. متابعة؟` : undefined}
                >
                  <PermissionChecks selected={new Set(role.permissions)} confer={confer} />
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </Section>
      ))}
    </div>
  );
}
