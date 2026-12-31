/**
 * «من يشمل»: units, wholly, or some of their groups (increment 12c2). A unit
 * ticked takes in all its groups; a group ticked alone, only its members.
 */
export function PlacesField({
  units,
  chosen,
}: {
  units: { key: string; title: string; groups: { key: string; title: string }[] }[];
  chosen: string[];
}) {
  const on = new Set(chosen);
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">من يشمل الاشتراك</legend>
      <input type="hidden" name="placesShown" value="1" />
      <p className="mb-2 text-xs leading-5 text-brand-ink/60">الوحدة المختارة تشمل أعضاءها كلّهم. ولاشتراك بعض المجموعات وحدها، اختر المجموعات دون وحدتها.</p>
      <ul className="space-y-2">
        {units.map((u) => (
          <li key={u.key} className="rounded-xl border border-brand-purple/10 bg-surface p-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
              <input type="checkbox" name="places" value={u.key} defaultChecked={on.has(u.key)} />
              {u.title}
            </label>
            {u.groups.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 ps-6">
                {u.groups.map((g) => (
                  <label key={g.key} className="flex items-center gap-1.5 text-sm text-brand-ink/80">
                    <input type="checkbox" name="places" value={g.key} defaultChecked={on.has(g.key)} />
                    {g.title}
                  </label>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
