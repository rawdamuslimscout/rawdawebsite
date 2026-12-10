import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getCourseListsScreen } from "@/modules/registry";
import { STUDY_TRACK_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { EnumSelect, NotesInput, TextField } from "../_registry/profile-fields";
import { Badge, Empty, Field, FieldGrid, PageHeader, Section, Table } from "../_registry/ui";
import { createCourseTypeAction, createStudyTypeAction } from "./actions";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  name: string;
  isActive: boolean;
  sessions: number;
  years: { first: number; last: number } | null;
  participants: number;
};

const years = (y: Row["years"]) => (y ? (y.first === y.last ? String(y.first) : `${y.first} – ${y.last}`) : "—");

function ListTable<R extends Row>({ rows, href, extra }: { rows: R[]; href: (id: string) => string; extra?: (row: R) => React.ReactNode }) {
  if (rows.length === 0) return <Empty>القائمة فارغة.</Empty>;
  return (
    <Table head={["الاسم", "سنوات الانعقاد", "مرّات الانعقاد", "المشاركون", ""]}>
      {rows.map((r) => (
        <tr key={r.id}>
          <td className="px-2 py-2.5">
            <Link href={href(r.id)} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
              {r.name}
            </Link>
            {extra && <span className="ms-2 text-xs text-brand-ink/55">{extra(r)}</span>}
          </td>
          <td className="px-2 py-2.5" dir="ltr">
            {years(r.years)}
          </td>
          <td className="px-2 py-2.5">{r.sessions}</td>
          <td className="px-2 py-2.5">{r.participants}</td>
          <td className="px-2 py-2.5">{!r.isActive && <Badge tone="gray">لم يعد يُعرض للجديد</Badge>}</td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * The lists of courses and leadership studies (increment 4e): each held again
 * year after year. A course's page lists everyone who took it, by year; the
 * participants shown are those the reader may see, so the counts here are
 * theirs too. The secretariat keeps the lists.
 */
export default async function CourseListsPage() {
  const actor = await requireActor();
  const { courses, studies, can } = await load(() => getCourseListsScreen(actor));

  return (
    <div>
      <PageHeader
        title="الدورات والدراسات"
        subtitle="كلّ دورة أو دراسة تنعقد مرّة بعد مرّة. افتح دورة لترى من شارك فيها في كلّ سنة. الأعداد تشمل الأعضاء الذين تطّلع على ملفاتهم فقط."
      />

      <Section title="الدورات" description="الدورات على صعيد الفوج أو المفوضية أو المفوضية العامة.">
        <ListTable rows={courses} href={(id) => `/admin/courses/${id}`} />
        {can.manage && (
          <div className="mt-4">
            <Disclosure label="إضافة دورة إلى القائمة">
              <ActionForm action={createCourseTypeAction} submitLabel="إضافة" success="أُضيفت الدورة إلى القائمة.">
                <FieldGrid>
                  <TextField name="name" label="اسم الدورة" max={200} required hint="مثلًا: دورة مساعد قائد. لا تُكتب السنة في الاسم: تُسجَّل مع كلّ انعقاد." />
                  <NotesInput />
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <div id="studies">
        <Section title="الدراسات القيادية" description="دراسات المفوضية والمفوضية العامة واتحاد كشاف لبنان، منفصلة عن الدورات.">
          <ListTable rows={studies} href={(id) => `/admin/studies/${id}`} extra={(r) => STUDY_TRACK_LABELS[r.track]} />
          {can.manage && (
            <div className="mt-4">
              <Disclosure label="إضافة دراسة إلى القائمة">
                <ActionForm action={createStudyTypeAction} submitLabel="إضافة" success="أُضيفت الدراسة إلى القائمة.">
                  <FieldGrid>
                    <TextField name="name" label="اسم الدراسة" max={200} required />
                    <Field label="المستوى" hint="لا يتغيّر بعد الإضافة.">
                      <EnumSelect name="track" labels={STUDY_TRACK_LABELS} value="COMMISSIONATE" empty={null} />
                    </Field>
                    <NotesInput />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
