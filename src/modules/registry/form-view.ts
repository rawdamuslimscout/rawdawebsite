import type { ProfileConfig } from "./config";

/**
 * The official form as the published configuration names and orders it
 * (increment 13a, 13-form-builder-2.md §1): what the member's pages, حسابي
 * and the forms need to name the official fields and sections, in order, and
 * to know which official fields are no longer asked. Plain data, so a page
 * can hand it to its forms. Pure.
 */

export type FormField = { labelAr: string; helpAr: string; rank: number; asked: boolean };
export type FormSection = { labelAr: string; descriptionAr: string; rank: number };
export type FormView = { sections: Record<string, FormSection>; fields: Record<string, FormField> };

/** What a value no longer asked says after its name (13 §1.3: kept, shown read only). */
export const NOT_ASKED = "لم يعد يُطلب";

/**
 * The view of a configuration: its sections and fields, with their place in
 * the form (the configuration's order). `keep`: only the fields a page shows
 * (حسابي: none restricted or about health), and their sections.
 */
export function formView(config: Pick<ProfileConfig, "sections" | "fields">, keep: (field: ProfileConfig["fields"][number]) => boolean = () => true): FormView {
  const enabled = new Set(config.sections.filter((s) => s.isEnabled).map((s) => s.id));
  const kept = config.fields.filter(keep);
  const used = new Set(kept.map((f) => f.sectionId));
  const sections: Record<string, FormSection> = {};
  config.sections.forEach((s, rank) => {
    if (used.has(s.id)) sections[s.key] = { labelAr: s.labelAr, descriptionAr: s.descriptionAr, rank };
  });
  const fields: Record<string, FormField> = {};
  config.fields.forEach((f, rank) => {
    if (keep(f)) fields[f.key] = { labelAr: f.labelAr, helpAr: f.helpAr, rank, asked: f.isEnabled && enabled.has(f.sectionId) };
  });
  return { sections, fields };
}

/** A field's name in the form (the given one when the form doesn't know the key). */
export const fieldName = (view: FormView, key: string, fallback?: string) => view.fields[key]?.labelAr ?? fallback ?? key;

/** A section's name in the form. */
export const sectionName = (view: FormView, key: string, fallback?: string) => view.sections[key]?.labelAr ?? fallback ?? key;

/** Whether the form asks for a field (a key it doesn't know is asked: nothing hides it). */
export const isAsked = (view: FormView, key: string) => view.fields[key]?.asked ?? true;

const rankOf = (ranks: Record<string, { rank: number }>, key: string | null) => (key && ranks[key] ? ranks[key].rank : Number.MAX_SAFE_INTEGER);

/** Items in the form's order of their fields; an item without a field keeps its place after them (stable). */
export function inFieldOrder<T>(view: FormView, items: readonly T[], keyOf: (item: T) => string | null): T[] {
  return items
    .map((item, i) => ({ item, i, r: rankOf(view.fields, keyOf(item)) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item);
}

/** Section keys in the form's order. */
export const inSectionOrder = <K extends string>(view: FormView, keys: readonly K[]): K[] =>
  keys
    .map((key, i) => ({ key, i, r: rankOf(view.sections, key) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.key);

/** A value is there to show: not empty, not a blank string, not an empty list. */
const present = (v: unknown) => v !== null && v !== undefined && v !== false && !(typeof v === "string" && !v.trim()) && !(Array.isArray(v) && !v.length);

export type KeyedFact<V> = { key: string; label?: string; value: V; has?: boolean };

/**
 * The facts of official fields as the form shows them: named and ordered by
 * the form; a field no longer asked is shown only with a stored value,
 * marked as such (13 §1.3). `has` says whether a fact holds a value when the
 * value itself is markup (a span around nothing).
 */
export function formFacts<V>(view: FormView, facts: readonly KeyedFact<V>[]): { key: string; label: string; value: V }[] {
  return inFieldOrder(view, facts, (f) => f.key)
    .filter((f) => isAsked(view, f.key) || (f.has ?? present(f.value)))
    .map((f) => {
      const name = f.label ?? fieldName(view, f.key);
      return { key: f.key, label: isAsked(view, f.key) ? name : `${name} (${NOT_ASKED})`, value: f.value };
    });
}
