import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getOfficesScreen } from "@/modules/registry";
import { OFFICE_ACCESS_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { buttonClass } from "../_registry/buttons";
import { Badge, Empty, Field, PageHeader, Section, inputClass } from "../_registry/ui";
import { setOfficeOptionsAction } from "./actions";

export const dynamic = "force-dynamic";

/** «unit:<id>» or «group:<id>»; anything else is the reader's first place. */
function wantedPlace(value: string | undefined) {
  const [kind, id] = (value ?? "").split(":");
  if (!id) return {};
  return kind === "unit" ? { unitId: id } : kind === "group" ? { groupId: id } : {};
}

/**
 * «صلاحيات المهامّ» (increment 12a; D115, question 9): what each office of a
 * level may do, set by the leader of that level, for that level only.
 */
export default async function OfficesPage({ searchParams }: { searchParams: Promise<{ place?: string }> }) {
  const actor = await requireActor();
  const { place: wanted } = await searchParams;
  const { places, place, positions } = await load(() => getOfficesScreen(actor, wantedPlace(wanted)));
  const at = place.groupId ? { groupId: place.groupId } : place.unitId ? { unitId: place.unitId } : {};
  const current = place.groupId ? `group:${place.groupId}` : place.unitId ? `unit:${place.unitId}` : "troop";
  const choice = (places.troop ? 1 : 0) + places.units.reduce((n, u) => n + (u.whole ? 1 : 0) + u.groups.length, 0);

  return (
    <div>
      <PageHeader
        title="صلاحيات المهامّ"
        subtitle="ما يستطيعه كلّ صاحب مهمّة في البوابة. تبدأ المهمّة بصلاحياتها الأصلية، ويزيد عليها القائد أو ينقص منها، لمستواه وحده: يعطي أو ينزع ما يملكه هو هنا (وعميد الفوج أيّ صلاحية)، ما عدا الأدوار والتكليف وسجلّ العمليات ومحتوى الموقع. صلاحيات القادة أنفسهم ثابتة."
      />

      {choice > 1 && (
        <Section title="المستوى">
          <Form action="/admin/offices" className="flex flex-wrap items-end gap-3">
            <div className="w-full max-w-sm">
              <Field label="الفوج أو الوحدة أو المجموعة">
                <select name="place" defaultValue={current} className={inputClass}>
                  {places.troop && <option value="troop">الفوج</option>}
                  {places.units.map((u) => (
                    <optgroup key={u.id} label={u.title}>
                      {u.whole && <option value={`unit:${u.id}`}>{u.title}</option>}
                      {u.groups.map((g) => (
                        <option key={g.id} value={`group:${g.id}`}>
                          {g.name} ({u.title})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
            </div>
            <button type="submit" className={buttonClass("secondary")}>
              عرض
            </button>
          </Form>
        </Section>
      )}

      {positions.length === 0 && <Empty>لا مهامّ لهذا المستوى.</Empty>}
      {positions.map((p) => (
        <Section key={p.id} title={p.title} description={p.options.length === 0 ? (p.roleDescription ?? undefined) : undefined}>
          <p className="flex flex-wrap items-center gap-2 text-sm text-brand-ink/70">
            {p.holders.length === 0
              ? `لا أحد يتولّاها الآن (${place.title}).`
              : p.holders.map((h) => (
                  <span key={h.appointmentId} className="inline-flex flex-wrap items-center gap-1.5">
                    {h.member ? (
                      <Link href={`/admin/members/${h.member.id}`} className="font-semibold text-brand-purple hover:underline">
                        {h.member.fullName}
                      </Link>
                    ) : (
                      <span>عضو خارج نطاقك</span>
                    )}
                    {h.access !== "NONE" && <Badge tone={h.access === "LIVE" ? "green" : h.access === "WAITING" ? "amber" : "gray"}>{OFFICE_ACCESS_LABELS[h.access]}</Badge>}
                  </span>
                ))}
          </p>
          {p.options.length === 0 ? (
            <p className="mt-3 text-sm text-brand-ink/60">صلاحيات هذه المهمّة ثابتة.</p>
          ) : (
            <>
              <p className="mt-3 text-sm leading-6">
                <span className="text-brand-ink/60">تستطيع الآن: </span>
                {p.options.some((o) => o.on) ? p.options.flatMap((o) => (o.on ? [o.label] : [])).join(" · ") : "الدخول إلى البوابة فقط"}
              </p>
              <div className="mt-3">
                <Disclosure label="ضبط الصلاحيات">
                  {/* Keyed by what is on, so the boxes show the saved state (with what an option needs) after each save. */}
                  <ActionForm
                    key={p.options.map((o) => (o.on ? 1 : 0)).join("")}
                    action={setOfficeOptionsAction.bind(null, p.id, at)}
                    submitLabel="حفظ"
                    success="حُفظت الصلاحيات، وتسري فورًا على من يتولّى هذه المهمّة هنا."
                    reset={false}
                  >
                    <fieldset>
                      <legend className="sr-only">{`صلاحيات «${p.title}»`}</legend>
                      {[...new Set(p.options.map((o) => o.group))].map((group) => (
                        <div key={group} className="mb-4 last:mb-0">
                          {group && <p className="mb-2 text-xs font-bold text-brand-ink/60">{group}</p>}
                          <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                            {p.options
                              .filter((o) => o.group === group)
                              .map((o) => {
                                const disabled = o.on ? !o.mayTurnOff : !o.mayTurnOn;
                                return (
                                  <label key={o.permission} className={`flex items-start gap-2 text-sm leading-6 ${disabled ? "opacity-60" : ""}`}>
                                    {/* A box that can't be changed isn't sent: what is on stays on. */}
                                    {disabled && o.on && <input type="hidden" name="on" value={o.permission} />}
                                    <input type="checkbox" name="on" value={o.permission} defaultChecked={o.on} disabled={disabled} className="mt-1.5 accent-brand-purple" />
                                    <span>
                                      {o.label}
                                      {o.byDefault && <span className="text-xs text-brand-ink/50"> (من صلاحياتها الأصلية)</span>}
                                    </span>
                                  </label>
                                );
                              })}
                          </div>
                        </div>
                      ))}
                    </fieldset>
                  </ActionForm>
                </Disclosure>
              </div>
            </>
          )}
        </Section>
      ))}
    </div>
  );
}
