import Link from "next/link";
import { COMPLETION_LABELS, formatDay } from "@/modules/registry/labels";
import { ActionForm, Disclosure } from "../_registry/forms";
import { NotesInput, TextField } from "../_registry/profile-fields";
import { Badge, Empty, Facts, Field, FieldGrid, Section, Table, inputClass } from "../_registry/ui";
import type { ActionResult } from "../_registry/types";

type Participant = {
  id: string;
  completion: keyof typeof COMPLETION_LABELS;
  certificateRef: string | null;
  member: { id: string; fullName: string; memberCode: string; unit: string | null };
};

export type Session = {
  id: string;
  year: number;
  location: string | null;
  leaderName: string | null;
  startDate: Date | null;
  endDate: Date | null;
  notes: string;
  participants: Participant[];
};

const dates = (start: Date | null, end: Date | null) =>
  start && end && formatDay(start) !== formatDay(end) ? `${formatDay(start)} → ${formatDay(end)}` : formatDay(start ?? end);

/**
 * The sessions of a course or study, newest year first, each with the
 * participants the reader may see. A participant links to their scouting
 * page, where their participation is recorded and corrected.
 */
export function Sessions<S extends Session>({ sessions, facts, kind }: { sessions: S[]; facts: (s: S) => { label: string; value: React.ReactNode }[]; kind: string }) {
  if (sessions.length === 0) {
    return (
      <Section title="مرّات الانعقاد">
        <Empty>لم تُسجَّل {kind} منعقدة بعد. تُسجَّل من صفحة العضو، في ملفه الكشفي، مع سنة انعقادها.</Empty>
      </Section>
    );
  }
  return (
    <>
      {sessions.map((s) => (
        <Section
          key={s.id}
          title={String(s.year)}
          description={[s.location, dates(s.startDate, s.endDate)].filter(Boolean).join(" — ") || undefined}
          actions={<Badge>{s.participants.length} مشاركًا</Badge>}
        >
          <Facts items={[...facts(s), { label: "قائد", value: s.leaderName }, ...(s.notes ? [{ label: "ملاحظات", value: s.notes }] : [])]} />
          <div className="mt-4">
            {s.participants.length === 0 ? (
              <Empty>لا مشارك تطّلع على ملفه في هذه المرّة.</Empty>
            ) : (
              <Table head={["العضو", "الرقم", "الوحدة الحالية", "الإنجاز", "رقم الشهادة"]}>
                {s.participants.map((p) => (
                  <tr key={p.id}>
                    <td className="px-2 py-2.5">
                      <Link href={`/admin/members/${p.member.id}/scouting`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                        {p.member.fullName}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5" dir="ltr">
                      {p.member.memberCode}
                    </td>
                    <td className="px-2 py-2.5">{p.member.unit ?? "—"}</td>
                    <td className="px-2 py-2.5">
                      {p.completion === "COMPLETED" ? <Badge tone="green">{COMPLETION_LABELS.COMPLETED}</Badge> : COMPLETION_LABELS[p.completion]}
                    </td>
                    <td className="px-2 py-2.5">{p.certificateRef ?? "—"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Section>
      ))}
    </>
  );
}

/** Renaming, withdrawing from new sessions, notes: troop-level records staff. */
export function ListEntryForm({
  action,
  entry,
  label,
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  entry: { name: string; isActive: boolean; notes: string };
  label: string;
}) {
  return (
    <Disclosure label={`تعديل ${label}`}>
      <ActionForm action={action} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
        <FieldGrid>
          <TextField name="name" label="الاسم" value={entry.name} max={200} required hint="يتغيّر في كلّ مرّات الانعقاد وملفات المشاركين." />
          <Field label="في القائمة" hint="لا تُحذف من القائمة: تُخفى عن التسجيل الجديد فقط، ويبقى ما سُجّل.">
            <select name="isActive" defaultValue={String(entry.isActive)} className={inputClass}>
              <option value="true">تُعرض للتسجيل الجديد</option>
              <option value="false">لم تعد تُعرض للتسجيل الجديد</option>
            </select>
          </Field>
          <NotesInput value={entry.notes} />
        </FieldGrid>
      </ActionForm>
    </Disclosure>
  );
}
