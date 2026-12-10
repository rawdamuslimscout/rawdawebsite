import { requireActor } from "@/lib/session";
import { getStudyTypeScreen } from "@/modules/registry";
import { STUDY_TRACK_LABELS } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { Badge, PageHeader } from "../../_registry/ui";
import { updateStudyTypeAction } from "../../courses/actions";
import { ListEntryForm, Sessions } from "../../courses/sessions";

export const dynamic = "force-dynamic";

/** A leadership study of the list: everyone who took it (that the reader may see), by year. */
export default async function StudyTypePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { type, sessions, participants, can } = await load(() => getStudyTypeScreen(actor, id));

  return (
    <div>
      <PageHeader
        title={type.name}
        back={{ href: "/admin/courses#studies", label: "الدورات والدراسات" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>{STUDY_TRACK_LABELS[type.track]}</Badge>
            <Badge>{participants} عضوًا شاركوا فيها</Badge>
            <Badge tone="gray">انعقدت {sessions.length} مرّة</Badge>
            {!type.isActive && <Badge tone="gray">لم تعد تُعرض للتسجيل الجديد</Badge>}
          </span>
        }
      />
      {type.notes && <p className="mb-6 text-sm leading-6 text-brand-ink/70">{type.notes}</p>}
      {can.manage && (
        <div className="mb-6">
          <ListEntryForm action={updateStudyTypeAction.bind(null, type.id)} entry={type} label="الدراسة" />
        </div>
      )}
      <Sessions
        kind="دراسة"
        sessions={sessions}
        facts={(s) => (s.trainerQualification || type.track === "FEDERATION" ? [{ label: "المؤهّل التدريبي", value: s.trainerQualification }] : [])}
      />
    </div>
  );
}
