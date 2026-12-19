import type { SectionChanges } from "@/modules/registry/config-changes";
import { Empty } from "../_registry/ui";

/** What a version changed, per section (13d): one line per change, in the newer version's order. */
export function ChangesList({ sections, empty }: { sections: readonly SectionChanges[]; empty: string }) {
  if (!sections.length) return <Empty>{empty}</Empty>;
  return (
    <div className="space-y-4">
      {sections.map((s) => (
        <div key={s.key}>
          <h3 className="text-sm font-bold text-brand-ink">{s.labelAr}</h3>
          <ul className="mt-1 list-disc space-y-1 ps-5 text-sm leading-6 text-brand-ink/85">
            {s.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
