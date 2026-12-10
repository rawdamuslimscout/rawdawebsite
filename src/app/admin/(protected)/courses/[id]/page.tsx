import { requireActor } from "@/lib/session";
import { getCourseTypeScreen } from "@/modules/registry";
import { COURSE_LEVEL_LABELS, ORG_LEVEL_LABELS } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { Badge, PageHeader } from "../../_registry/ui";
import { updateCourseTypeAction } from "../actions";
import { ListEntryForm, Sessions } from "../sessions";

export const dynamic = "force-dynamic";

const level = (l: string | null) =>
  l ? (COURSE_LEVEL_LABELS[l as keyof typeof COURSE_LEVEL_LABELS] ?? ORG_LEVEL_LABELS[l as keyof typeof ORG_LEVEL_LABELS]) : null;

/** A course of the list: everyone who took it (that the reader may see), by year. */
export default async function CourseTypePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { type, sessions, participants, can } = await load(() => getCourseTypeScreen(actor, id));

  return (
    <div>
      <PageHeader
        title={type.name}
        back={{ href: "/admin/courses", label: "الدورات والدراسات" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>{participants} عضوًا شاركوا فيها</Badge>
            <Badge tone="gray">انعقدت {sessions.length} مرّة</Badge>
            {!type.isActive && <Badge tone="gray">لم تعد تُعرض للتسجيل الجديد</Badge>}
          </span>
        }
      />
      {type.notes && <p className="mb-6 text-sm leading-6 text-brand-ink/70">{type.notes}</p>}
      {can.manage && (
        <div className="mb-6">
          <ListEntryForm action={updateCourseTypeAction.bind(null, type.id)} entry={type} label="الدورة" />
        </div>
      )}
      <Sessions
        kind="دورة"
        sessions={sessions}
        facts={(s) => [
          { label: "على صعيد", value: level(s.level) },
          { label: "الجهة المنظِّمة", value: s.organizerName },
        ]}
      />
    </div>
  );
}
