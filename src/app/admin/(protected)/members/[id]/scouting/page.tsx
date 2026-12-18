import Link from "next/link";
import { Fragment } from "react";
import { requireActor } from "@/lib/session";
import { getMemberScoutingScreen } from "@/modules/registry";
import { fieldName, formFacts, inFieldOrder, inSectionOrder, isAsked, NOT_ASKED, sectionName } from "@/modules/registry/form-view";
import { ACTIVITY_STATUS_LABELS, COMPLETION_LABELS, COURSE_LEVEL_LABELS, ORG_LEVEL_LABELS, STUDY_TRACK_LABELS, formatDay } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Check, DateInput, Entry, EnumSelect, NotesInput, OptionSelect, TextField, type Option } from "../../../_registry/profile-fields";
import { CustomFieldsBlock } from "../../../_registry/custom-fields-block";
import { RecordDocuments } from "../../../_registry/record-documents";
import type { RecordKind } from "@/modules/registry/document-rules";
import {
  courseFacts,
  degreeFacts,
  externalPositionFacts,
  leadershipFacts,
  namesOf,
  rankFacts,
  scoutingDetailsFacts,
  studyFacts,
  taskFacts,
  woodBadgeFacts,
} from "../../../_registry/scouting-facts";
import { Badge, Empty, Facts, Field, FieldGrid, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import {
  addCourseAction,
  addDegreeAction,
  addExternalPositionAction,
  addLeadershipAction,
  addRankAction,
  addStudyAction,
  addTaskAction,
  addWoodBadgeAction,
  removeScoutingEntryAction,
  setHobbiesAction,
  setLanguagesAction,
  updateCourseAction,
  updateCourseParticipationAction,
  updateDegreeAction,
  updateExternalPositionAction,
  updateLeadershipAction,
  updateRankAction,
  updateScoutingDetailsAction,
  updateStudyAction,
  updateStudyParticipationAction,
  updateTaskAction,
  updateWoodBadgeAction,
} from "./actions";

export const dynamic = "force-dynamic";

type Kind = "rank" | "degree" | "course" | "study" | "woodBadge" | "leadership" | "externalPosition" | "task";

/** Separates the form's three sections on the page. */
function Part({ title }: { title: string }) {
  return <p className="mb-3 mt-8 font-display text-xl font-bold text-brand-ink first:mt-0">{title}</p>;
}

function RemoveForm({ kind, id, memberId }: { kind: Kind; id: string; memberId: string }) {
  return (
    <ActionForm
      action={removeScoutingEntryAction.bind(null, kind, id, memberId)}
      submitLabel="حذف البند"
      variant="danger"
      success="حُذف البند، ويبقى ظاهرًا لأمناء السجلّ مع السبب."
      confirm="يُحذف البند من الملف ويبقى محفوظًا مع السبب، ولا يمكن تعديله بعد ذلك. متابعة؟"
    >
      <Field label="السبب" hint="مثلًا: أُدخل لعضو آخر، أو مكرّر.">
        <input name="reason" required maxLength={300} className={inputClass} />
      </Field>
    </ActionForm>
  );
}

function Add({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <Disclosure label={label}>{children}</Disclosure>
    </div>
  );
}

const List = ({ empty, children }: { empty: string; children: React.ReactNode[] }) =>
  children.length === 0 ? <Empty>{empty}</Empty> : <ul className="space-y-3">{children}</ul>;

/** A session in a list of existing ones: its year first (the sessions are grouped under their course). */
const sessionLabel = (o: { year: number; location: string | null; startDate: Date | null }, level: string | null) =>
  [String(o.year), level, o.location, formatDay(o.startDate)].filter(Boolean).join(" — ");

/** Existing sessions under their course or study, for the "add a participant to the same one" select. */
function SessionOptions<S extends { id: string; typeId: string; name: string; year: number; location: string | null; startDate: Date | null }>({
  sessions,
  level,
}: {
  sessions: S[];
  level: (s: S) => string | null;
}) {
  const byType = new Map<string, { name: string; rows: S[] }>();
  for (const s of sessions) {
    const group = byType.get(s.typeId) ?? { name: s.name, rows: [] };
    group.rows.push(s);
    byType.set(s.typeId, group);
  }
  return (
    <>
      {[...byType.entries()]
        .sort(([, a], [, b]) => a.name.localeCompare(b.name, "ar"))
        .map(([typeId, g]) => (
          <optgroup key={typeId} label={g.name}>
            {g.rows.map((s) => (
              <option key={s.id} value={s.id}>
                {sessionLabel(s, level(s))}
              </option>
            ))}
          </optgroup>
        ))}
    </>
  );
}

const courseLevel = (level: string | null) =>
  level ? (COURSE_LEVEL_LABELS[level as keyof typeof COURSE_LEVEL_LABELS] ?? ORG_LEVEL_LABELS[level as keyof typeof ORG_LEVEL_LABELS]) : null;

/**
 * A member's scouting profile: sections 6–8 of the official form (scouting
 * information, leadership information, general information). General data:
 * whoever opens the member reads it; the forms appear only to those who may
 * change it (dates, previous troop, languages and hobbies: members.write; the
 * records: records.write). The current unit, stage and appointments are shown
 * from the record page, where they are managed. Each record shows the state of
 * its documents to readers of their class (increment 5c), with the way to
 * them on the documents page.
 */
const SCOUTING_SECTIONS = ["scouting", "leadership", "general"] as const;

export default async function MemberScoutingPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, form, placement, sections: s, options, can, custom, documents } = await load(() => getMemberScoutingScreen(actor, id));
  const m = member.id;
  /** A record's documents, for readers of their class; a removed record takes no new one. */
  const docs: DocsOf = (kind, r) =>
    can.viewDocuments ? (
      <RecordDocuments memberId={m} kind={kind} id={r.id} documents={documents[`${kind}:${r.id}`]} canUpload={can.uploadRecordDocuments && !r.removed} />
    ) : null;
  const leadershipAppointments = placement.appointments.filter((a) => a.category === "LEADERSHIP");
  const adminAppointments = placement.appointments.filter((a) => a.category === "ADMINISTRATIVE");
  const commissionStudies = s.studies.filter((x) => x.study.track !== "FEDERATION");
  const federationStudies = s.studies.filter((x) => x.study.track === "FEDERATION");
  const customLanguages = s.languages.filter((l) => !l.languageId).map((l) => l.customName ?? "");
  const hobbyById = new Map(s.hobbies.filter((h) => h.hobbyId).map((h) => [h.hobbyId!, h]));
  const customHobbies = s.hobbies.filter((h) => !h.hobbyId);
  const appointmentText = (list: typeof placement.appointments) => list.map((a) => (a.groupName ? `${a.title} (${a.groupName})` : a.title)).join("، ");

  const asked = (key: string) => isAsked(form, key);
  const name = (key: string) => fieldName(form, key);
  const title = (key: string) => sectionName(form, key);
  const detailsInputs = inFieldOrder(
    form,
    [
      {
        key: "member.firstScoutingDate",
        node: <DateInput name="firstScoutingDate" label={name("member.firstScoutingDate")} value={s.details.firstScoutingDate} />,
      },
      {
        key: "member.associationJoinDate",
        node: <DateInput name="associationJoinDate" label={name("member.associationJoinDate")} value={s.details.associationJoinDate} />,
      },
      {
        key: "member.previousTroop",
        node: (
          <>
            <Field label={name("member.previousTroop")}>
              <OptionSelect name="previousTroopId" options={options.troops} value={s.details.previousTroopId} />
            </Field>
            <TextField name="previousTroopOther" label="اسم الفوج (عند اختيار فوج غير مذكور)" value={s.details.previousTroopOther} />
          </>
        ),
      },
    ],
    (i) => i.key,
  )
    .filter((i) => asked(i.key))
    .map((i) => <Fragment key={i.key}>{i.node}</Fragment>);
  const languagesAsked = asked("general.languages");
  const hobbiesAsked = asked("general.hobbies");
  const generalNames = inFieldOrder(form, ["general.languages", "general.hobbies"], (k) => k)
    .filter((k) => asked(k) || (k === "general.languages" ? s.languages.length : s.hobbies.length) > 0)
    .map(name);
  const generalTitle = generalNames.length === 2 ? `${generalNames[0]} و${generalNames[1]}` : (generalNames[0] ?? title("general"));
  // A section the form no longer asks anything of shows only what is stored (13 §1.3).
  const generalShown = languagesAsked || hobbiesAsked || s.languages.length > 0 || s.hobbies.length > 0 || custom.general.fields.length > 0;
  // The leadership section may be outside the member's categories (13c): its lists, and the page's own block, then keep their entries, read only.
  const bodiesAsked = asked("leadership.bodies");
  const studiesAsked = asked("leadership.studies");
  const woodAsked = asked("leadership.woodBadges");
  const leadershipAsked = bodiesAsked || studiesAsked || woodAsked;
  const leadershipShown =
    leadershipAsked ||
    s.leadershipMemberships.length > 0 ||
    s.studies.length > 0 ||
    s.woodBadges.length > 0 ||
    s.externalPositions.length > 0 ||
    custom.leadership.fields.length > 0;
  const marked = (key: string) => `${name(key)}${asked(key) ? "" : ` (${NOT_ASKED})`}`;

  // A record's block in its section, in the form's order (13a); the page's own blocks keep their place around them.
  const scoutingRecords: Record<string, React.ReactNode> = {
    "scouting.ranks": (
      <Section
        key="ranks"
        title={name("scouting.ranks")}
        description="سجلّ الرتب: الرتبة المكرّس بها رسميًا، وليست المهمة المكلّف بها. لكلّ رتبة مرحلتها. كلّ رتبة بند جديد بتاريخها ولا تُكتب فوق السابقة؛ الأحدث تاريخًا هي الرتبة الأخيرة."
      >
        <List empty="لا توجد رتبة مسجّلة.">
          {s.ranks.map((r) => (
            <Entry
              key={r.id}
              title={r.rank.labelAr}
              badge={r.id === s.latestRankId ? <Badge tone="green">الرتبة الأخيرة</Badge> : null}
              facts={rankFacts(r)}
              removed={r.removed}
              documents={docs("RANK", r)}
              edit={
                can.editRecords && (
                  <ActionForm action={updateRankAction.bind(null, r.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <RankFields r={r} options={options} />
                    <p className="text-xs leading-5 text-brand-ink/60">
                      الرتبة نفسها لا تُغيَّر، ولا مرحلتها: الرتبة الجديدة تُضاف كبند جديد، والبند الخاطئ يُحذف مع ذكر السبب.
                    </p>
                  </ActionForm>
                )
              }
              remove={can.removeEntries && <RemoveForm kind="rank" id={r.id} memberId={m} />}
            />
          ))}
        </List>
        {can.editRecords && (
          <Add label="إضافة رتبة">
            <ActionForm action={addRankAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت الرتبة.">
              <RankFields options={options} />
            </ActionForm>
          </Add>
        )}
      </Section>
    ),
    "scouting.degrees": (
      <Section key="degrees" title={name("scouting.degrees")} description="مع المرحلة وتاريخ نيل البراءة. الدرجات غير الرتب.">
        <List empty="لا توجد درجة مسجّلة.">
          {s.degrees.map((d) => (
            <Entry
              key={d.id}
              title={d.degreeType.labelAr}
              facts={degreeFacts(d)}
              removed={d.removed}
              documents={docs("DEGREE", d)}
              edit={
                can.editRecords && (
                  <ActionForm action={updateDegreeAction.bind(null, d.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <DegreeFields d={d} options={options} />
                  </ActionForm>
                )
              }
              remove={can.removeEntries && <RemoveForm kind="degree" id={d.id} memberId={m} />}
            />
          ))}
        </List>
        {can.editRecords && (
          <Add label="إضافة درجة">
            <ActionForm action={addDegreeAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت الدرجة.">
              <DegreeFields options={options} />
            </ActionForm>
          </Add>
        )}
      </Section>
    ),
    "scouting.courses": (
      <Section
        key="courses"
        title={name("scouting.courses")}
        description="على صعيد فوج أو مفوضية أو مفوضية عامة. كلّ دورة من قائمة الدورات وتنعقد كلّ سنة؛ الدورة المنعقدة مشتركة بين كلّ المشاركين فيها."
        actions={<ListLink href="/admin/courses" label="قائمة الدورات" />}
      >
        <List empty="لا توجد دورة مسجّلة.">
          {s.courses.map((p) => (
            <Entry
              key={p.id}
              title={`${p.course.name} (${p.course.year})`}
              badge={p.completion === "COMPLETED" ? <Badge tone="green">{COMPLETION_LABELS.COMPLETED}</Badge> : null}
              facts={courseFacts(p)}
              removed={p.removed}
              documents={docs("COURSE", p)}
              edit={
                can.editCourses && (
                  <div className="space-y-4">
                    <ActionForm action={updateCourseParticipationAction.bind(null, p.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                      <ParticipationFields p={p} />
                    </ActionForm>
                    {can.editShared && (
                      <Disclosure label="تعديل بيانات الدورة المنعقدة (لكلّ المشاركين)">
                        <ActionForm action={updateCourseAction.bind(null, p.course.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <CourseFields c={p.course} types={options.courseTypes} allowNew={can.addListNames} />
                          <NotesInput value={p.course.notes} />
                        </ActionForm>
                      </Disclosure>
                    )}
                  </div>
                )
              }
              remove={can.removeCourses && <RemoveForm kind="course" id={p.id} memberId={m} />}
            />
          ))}
        </List>
        {can.editCourses && (
          <Add label="إضافة دورة">
            <ActionForm action={addCourseAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت الدورة.">
              <Field label="دورة منعقدة مسجّلة" hint="إن كانت الدورة في تلك السنة مسجّلة لمشارك آخر، اخترها. وإلّا اترك «دورة منعقدة جديدة» واملأ بياناتها أدناه.">
                <select name="courseId" defaultValue="" className={inputClass}>
                  <option value="">دورة منعقدة جديدة</option>
                  <SessionOptions sessions={options.courses} level={(c) => courseLevel(c.level)} />
                </select>
              </Field>
              <CourseFields prefix="course." types={options.courseTypes.filter((t) => t.isActive)} allowNew={can.addListNames} />
              <ParticipationFields />
            </ActionForm>
          </Add>
        )}
      </Section>
    ),
  };
  const leadershipRecords: Record<string, React.ReactNode> = {
    "leadership.bodies": (bodiesAsked || s.leadershipMemberships.length > 0) && (
      <Section key="bodies" title={marked("leadership.bodies")} description="العضوية الحالية والسابقة. «لا يوجد» يعني ألّا يُسجَّل شيء.">
        <List empty="لا توجد عضوية مسجّلة.">
          {s.leadershipMemberships.map((l) => (
            <Entry
              key={l.id}
              title={l.body.labelAr}
              badge={l.isCurrent ? <Badge tone="green">حالية</Badge> : <Badge tone="gray">سابقة</Badge>}
              facts={leadershipFacts(l)}
              removed={l.removed}
              documents={docs("LEADERSHIP_BODY", l)}
              edit={
                can.editRecords &&
                bodiesAsked && (
                  <ActionForm action={updateLeadershipAction.bind(null, l.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <LeadershipFields l={l} bodies={options.leadershipBodies} />
                  </ActionForm>
                )
              }
              remove={can.removeEntries && <RemoveForm kind="leadership" id={l.id} memberId={m} />}
            />
          ))}
        </List>
        {can.editRecords && bodiesAsked && (
          <Add label="إضافة عضوية">
            <ActionForm action={addLeadershipAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت العضوية.">
              <LeadershipFields bodies={options.leadershipBodies} />
            </ActionForm>
          </Add>
        )}
      </Section>
    ),
    "leadership.studies": (
      <Fragment key="studies">
        {(studiesAsked || commissionStudies.length > 0) && (
          <StudySection
            title={`${marked("leadership.studies")} (مفوضية / مفوضية عامة)`}
            description="منفصلة عن الدورات. الدراسة مشتركة بين كلّ المشاركين فيها."
            federation={false}
            rows={commissionStudies}
            studies={options.studies.filter((x) => x.track !== "FEDERATION")}
            types={options.studyTypes.filter((x) => x.track !== "FEDERATION")}
            memberId={m}
            can={studiesAsked ? can : { ...can, editCourses: false }}
            docs={docs}
          />
        )}
        {(studiesAsked || federationStudies.length > 0) && (
          <StudySection
            title={`دراسات اتحاد كشاف لبنان${studiesAsked ? "" : ` (${NOT_ASKED})`}`}
            description="تُتابَع منفصلة عن دراسات المفوضية."
            federation
            rows={federationStudies}
            studies={options.studies.filter((x) => x.track === "FEDERATION")}
            types={options.studyTypes.filter((x) => x.track === "FEDERATION")}
            memberId={m}
            can={studiesAsked ? can : { ...can, editCourses: false }}
            docs={docs}
          />
        )}
      </Fragment>
    ),
    "leadership.woodBadges": (woodAsked || s.woodBadges.length > 0) && (
      <Section key="wood" title={marked("leadership.woodBadges")} description="بند لكلّ شارة يحملها العضو. «لا أملك» يعني ألّا يُسجَّل شيء.">
        <List empty="لا توجد شارة مسجّلة.">
          {s.woodBadges.map((w) => (
            <Entry
              key={w.id}
              title={w.level.labelAr}
              facts={woodBadgeFacts(w)}
              removed={w.removed}
              documents={docs("WOOD_BADGE", w)}
              edit={
                can.editRecords &&
                woodAsked && (
                  <ActionForm action={updateWoodBadgeAction.bind(null, w.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <WoodBadgeFields w={w} levels={options.woodBadgeLevels} studies={options.memberStudies} />
                  </ActionForm>
                )
              }
              remove={can.removeEntries && <RemoveForm kind="woodBadge" id={w.id} memberId={m} />}
            />
          ))}
        </List>
        {can.editRecords && woodAsked && (
          <Add label="إضافة شارة">
            <ActionForm action={addWoodBadgeAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت الشارة.">
              <WoodBadgeFields levels={options.woodBadgeLevels} studies={options.memberStudies} />
            </ActionForm>
          </Add>
        )}
      </Section>
    ),
  };
  const ordered = (records: Record<string, React.ReactNode>) => inFieldOrder(form, Object.keys(records), (k) => k).map((k) => records[k]);
  const parts: Record<(typeof SCOUTING_SECTIONS)[number], React.ReactNode> = {
    scouting: (
      <Fragment key="scouting">
        <Part title={title("scouting")} />
        <Section key="details" title="الانتساب" description="التاريخان منفصلان كما في الاستمارة. الفوج السابق مرجع تاريخي فقط، ولا ينقل العضو إلى أيّ وحدة.">
          <Facts items={scoutingDetailsFacts(s.details, form)} />
          <CustomFieldsBlock memberId={m} sectionKey="scouting" fields={custom.scouting.fields} form={custom.scouting.form} />
          {can.editDetails && (
            <Add label="تعديل">
              <ActionForm action={updateScoutingDetailsAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                <FieldGrid>{detailsInputs}</FieldGrid>
              </ActionForm>
            </Add>
          )}
        </Section>
        <Section
          key="placement"
          title="الوحدة والمرحلة والمهام الحالية"
          description="المرحلة مأخوذة من الوحدة. الانتساب إلى الوحدات والمجموعات والتكليف بالمهام يُدار من صفحة السجلّ."
          actions={
            <Link href={`/admin/members/${m}`} className="text-sm font-semibold text-brand-turquoise-dark hover:underline">
              صفحة السجلّ
            </Link>
          }
        >
          <Facts
            items={[
              { label: "الوحدة الحالية", value: placement.unit?.title },
              { label: "المرحلة الكشفية", value: placement.unit?.stage },
              { label: "المجموعات", value: placement.groups.map((g) => g.name).join("، ") },
              { label: "المهمة الكشفية القيادية الحالية", value: appointmentText(leadershipAppointments) },
              { label: "المهمة الإدارية", value: appointmentText(adminAppointments) },
              { label: "النشاط الكشفي", value: member.activityStatus ? ACTIVITY_STATUS_LABELS[member.activityStatus] : null },
            ]}
          />
        </Section>
        {ordered(scoutingRecords)}
        <Section key="tasks" title="المهام التي كُلّف بها" description="كلّ مهمة بند جديد، ولا يُكتب فوق المهام السابقة.">
          <List empty="لا توجد مهمة مسجّلة.">
            {s.tasks.map((t) => (
              <Entry
                key={t.id}
                title={t.title}
                facts={taskFacts(t)}
                removed={t.removed}
                documents={docs("TASK", t)}
                edit={
                  can.editRecords && (
                    <ActionForm action={updateTaskAction.bind(null, t.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                      <TaskFields t={t} />
                    </ActionForm>
                  )
                }
                remove={can.removeEntries && <RemoveForm kind="task" id={t.id} memberId={m} />}
              />
            ))}
          </List>
          {can.editRecords && (
            <Add label="إضافة مهمة">
              <ActionForm action={addTaskAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت المهمة.">
                <TaskFields />
              </ActionForm>
            </Add>
          )}
        </Section>
      </Fragment>
    ),
    leadership: leadershipShown && (
      <Fragment key="leadership">
        <Part title={title("leadership")} />
        {custom.leadership.fields.length > 0 && (
          <Section key="extra" title="معلومات قيادية إضافية">
            <CustomFieldsBlock memberId={m} sectionKey="leadership" fields={custom.leadership.fields} form={custom.leadership.form} />
          </Section>
        )}
        {ordered(leadershipRecords)}
        {(leadershipAsked || s.externalPositions.length > 0) && (
          <Section
            key="external"
            title={`المناصب في المفوضية وخارج الفوج${leadershipAsked ? "" : ` (${NOT_ASKED})`}`}
            description="المناصب السابقة في المفوضية، والمهام الإدارية على صعيد المفوضية. مهامّ الفوج نفسه تكليفات تُدار من صفحة السجلّ."
          >
            <List empty="لا يوجد منصب مسجّل.">
              {s.externalPositions.map((e) => (
                <Entry
                  key={e.id}
                  title={e.title}
                  badge={e.isCurrent ? <Badge tone="green">حالي</Badge> : <Badge tone="gray">سابق</Badge>}
                  facts={externalPositionFacts(e)}
                  removed={e.removed}
                  documents={docs("EXTERNAL_POSITION", e)}
                  edit={
                    can.editRecords &&
                    leadershipAsked && (
                      <ActionForm action={updateExternalPositionAction.bind(null, e.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                        <ExternalFields e={e} />
                      </ActionForm>
                    )
                  }
                  remove={can.removeEntries && <RemoveForm kind="externalPosition" id={e.id} memberId={m} />}
                />
              ))}
            </List>
            {can.editRecords && leadershipAsked && (
              <Add label="إضافة منصب">
                <ActionForm action={addExternalPositionAction.bind(null, m)} submitLabel="إضافة" success="أُضيف المنصب.">
                  <ExternalFields />
                </ActionForm>
              </Add>
            )}
          </Section>
        )}
      </Fragment>
    ),
    general: generalShown && (
      <Fragment key="general">
        <Part title={title("general")} />
        <Section key="general" title={generalTitle}>
          <Facts
            items={formFacts<React.ReactNode>(form, [
              { key: "general.languages", value: namesOf(s.languages) },
              {
                key: "general.hobbies",
                has: s.hobbies.length > 0,
                value: s.hobbies.length ? (
                  <ul className="space-y-0.5">
                    {s.hobbies.map((h) => (
                      <li key={h.id}>
                        {h.hobby?.labelAr ?? h.customName}
                        {h.notes && <span className="text-brand-ink/60"> — {h.notes}</span>}
                      </li>
                    ))}
                  </ul>
                ) : null,
              },
            ])}
          />
          {can.editDetails && (languagesAsked || hobbiesAsked) && (
            <div className="mt-4 flex flex-wrap items-start gap-3">
              {languagesAsked && (
                <Disclosure label={`تعديل ${name("general.languages")}`}>
                  <ActionForm action={setLanguagesAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <div className="flex flex-wrap gap-4">
                      {options.languages.map((l) => (
                        <Check
                          key={l.id}
                          name="languageId"
                          value={l.id}
                          label={l.isActive ? l.labelAr : `${l.labelAr} (لم يعد معتمدًا)`}
                          checked={s.languages.some((x) => x.languageId === l.id)}
                        />
                      ))}
                    </div>
                    <TextField
                      name="otherLanguages"
                      label="لغات أخرى"
                      value={customLanguages.join("، ")}
                      max={600}
                      hint="افصل بين اللغات بفاصلة. امسح الاسم لإزالة اللغة."
                    />
                  </ActionForm>
                </Disclosure>
              )}
              {hobbiesAsked && (
                <Disclosure label={`تعديل ${name("general.hobbies")}`}>
                  <ActionForm action={setHobbiesAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <div className="space-y-2">
                      {options.hobbies.map((h) => (
                        <div key={h.id} className="grid items-center gap-2 sm:grid-cols-[12rem_1fr]">
                          <Check name="hobbyId" value={h.id} label={h.isActive ? h.labelAr : `${h.labelAr} (لم يعد معتمدًا)`} checked={hobbyById.has(h.id)} />
                          <input
                            name={`hobbyNote.${h.id}`}
                            defaultValue={hobbyById.get(h.id)?.notes ?? ""}
                            maxLength={200}
                            placeholder="ملاحظة (اختيارية)"
                            aria-label={`ملاحظة عن ${h.labelAr}`}
                            className={inputClass}
                          />
                        </div>
                      ))}
                    </div>
                    <fieldset className="space-y-2">
                      <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">هوايات أخرى (امسح الاسم لإزالة الهواية)</legend>
                      {[...customHobbies.map((h) => ({ name: h.customName ?? "", notes: h.notes })), { name: "", notes: "" }, { name: "", notes: "" }].map(
                        (h, i) => (
                          <div key={i} className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                            <input
                              name="otherHobbyName"
                              defaultValue={h.name}
                              maxLength={60}
                              placeholder="اسم الهواية"
                              aria-label="اسم الهواية"
                              className={inputClass}
                            />
                            <input
                              name="otherHobbyNote"
                              defaultValue={h.notes}
                              maxLength={200}
                              placeholder="ملاحظة (اختيارية)"
                              aria-label="ملاحظة"
                              className={inputClass}
                            />
                          </div>
                        ),
                      )}
                    </fieldset>
                  </ActionForm>
                </Disclosure>
              )}
            </div>
          )}
          <CustomFieldsBlock memberId={m} sectionKey="general" fields={custom.general.fields} form={custom.general.form} />
        </Section>
      </Fragment>
    ),
  };

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <Badge>
            <span dir="ltr">{member.memberCode}</span>
          </Badge>
        }
      />
      <MemberTabs memberId={m} current="scouting" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      {inSectionOrder(form, SCOUTING_SECTIONS).map((key) => parts[key])}
    </div>
  );
}

type Options = { stages: Option[]; ranks: (Option & { stageId: string | null })[]; degreeTypes: Option[] };
type ListOption = { id: string; name: string; isActive: boolean };

function ListLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-sm font-semibold text-brand-turquoise-dark hover:underline">
      {label}
    </Link>
  );
}

/**
 * A new record chooses its rank, listed under its stage, which the record
 * takes; an existing one keeps its rank and that stage (the history of ranks
 * is never overwritten). Only a record of one of the combined ranks of 4b,
 * which have no stage, keeps a stage of its own to choose.
 */
function RankFields({
  r,
  options,
}: {
  r?: { rank: { stageId: string | null }; stageId: string | null; attainedOn: Date | null; certificationRef: string | null; notes: string };
  options: Options;
}) {
  const active = options.ranks.filter((o) => o.isActive);
  const groups = options.stages.map((stage) => ({ stage, ranks: active.filter((o) => o.stageId === stage.id) })).filter((g) => g.ranks.length > 0);
  const unstaged = active.filter((o) => !o.stageId);
  return (
    <FieldGrid>
      {!r && (
        <Field label="الرتبة" hint="المرحلة تُؤخذ من الرتبة.">
          <select name="rankId" required defaultValue="" className={inputClass}>
            <option value="" disabled>
              اختر الرتبة
            </option>
            {groups.map((g) => (
              <optgroup key={g.stage.id} label={g.stage.labelAr}>
                {g.ranks.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.labelAr}
                  </option>
                ))}
              </optgroup>
            ))}
            {unstaged.map((o) => (
              <option key={o.id} value={o.id}>
                {o.labelAr}
              </option>
            ))}
          </select>
        </Field>
      )}
      {r && !r.rank.stageId && (
        <Field label="المرحلة">
          <OptionSelect name="stageId" options={options.stages} value={r.stageId} />
        </Field>
      )}
      <DateInput name="attainedOn" label="تاريخ التكريس" value={r?.attainedOn} />
      <TextField name="certificationRef" label="مرجع التكريس (قرار، كتاب…)" value={r?.certificationRef} />
      <NotesInput value={r?.notes} />
    </FieldGrid>
  );
}

function DegreeFields({
  d,
  options,
}: {
  d?: { degreeTypeId: string; stageId: string | null; awardedOn: Date | null; certificateRef: string | null; issuingAuthority: string | null; notes: string };
  options: Options;
}) {
  return (
    <FieldGrid>
      <Field label="الدرجة">
        <select name="degreeTypeId" required defaultValue={d?.degreeTypeId ?? ""} className={inputClass}>
          <option value="" disabled>
            اختر الدرجة
          </option>
          {options.degreeTypes.map((o) => (
            <option key={o.id} value={o.id}>
              {o.labelAr}
              {o.isActive ? "" : " (لم يعد معتمدًا)"}
            </option>
          ))}
        </select>
      </Field>
      <Field label="المرحلة">
        <OptionSelect name="stageId" options={options.stages} value={d?.stageId ?? null} />
      </Field>
      <DateInput name="awardedOn" label="تاريخ نيل البراءة" value={d?.awardedOn} />
      <TextField name="issuingAuthority" label="الجهة المانحة" value={d?.issuingAuthority} />
      <TextField name="certificateRef" label="رقم الشهادة / مرجعها" value={d?.certificateRef} />
      <NotesInput value={d?.notes} />
    </FieldGrid>
  );
}

function ParticipationFields({ p }: { p?: { completion: keyof typeof COMPLETION_LABELS; certificateRef: string | null; notes: string } }) {
  return (
    <FieldGrid>
      <Field label="الإنجاز">
        <EnumSelect name="completion" labels={COMPLETION_LABELS} value={p?.completion ?? "UNKNOWN"} empty={null} />
      </Field>
      <TextField name="certificateRef" label="رقم الشهادة / مرجعها" value={p?.certificateRef} hint="صورة الشهادة تُرفع من صفحة الوثائق، مربوطة بهذا البند." />
      <NotesInput value={p?.notes} />
    </FieldGrid>
  );
}

/** The year a course or study was held: required, unless the start date gives it. */
function YearInput({ name, value }: { name: string; value?: number | null }) {
  return (
    <Field label="سنة الانعقاد" hint="تُؤخذ من تاريخ البدء إن تُركت فارغة، وتساويه إن أُدخلا معًا.">
      <input name={name} type="number" inputMode="numeric" min={1900} max={2100} step={1} defaultValue={value ?? ""} dir="ltr" className={inputClass} />
    </Field>
  );
}

/** The entry of a list a session is of: one of the list, or (troop-level staff) a new name, which wins when typed. */
function ListChoice({
  name,
  label,
  types,
  value,
  allowNew,
  newLabel,
}: {
  name: string;
  label: string;
  types: ListOption[];
  value?: string;
  allowNew: boolean;
  newLabel: string;
}) {
  return (
    <>
      <Field label={label}>
        <select name={name} defaultValue={value ?? ""} className={inputClass}>
          {!value && <option value="">اختر من القائمة</option>}
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.isActive ? "" : " (لم يعد يُعرض للجديد)"}
            </option>
          ))}
        </select>
      </Field>
      {allowNew && (
        <TextField
          name={name.replace(/typeId$/, "newName")}
          label={newLabel}
          max={200}
          hint="يُضاف إلى القائمة ويحلّ محلّ الاختيار أعلاه. إن كان الاسم في القائمة أصلًا يُستعمل الموجود."
        />
      )}
    </>
  );
}

function CourseFields({
  c,
  prefix = "",
  types,
  allowNew,
}: {
  c?: {
    typeId: string;
    year: number;
    level: string | null;
    organizerName: string | null;
    leaderName: string | null;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
  };
  prefix?: string;
  types: ListOption[];
  allowNew: boolean;
}) {
  return (
    <FieldGrid>
      <ListChoice name={`${prefix}typeId`} label="الدورة" types={types} value={c?.typeId} allowNew={allowNew} newLabel="أو اسم دورة غير موجودة في القائمة" />
      <YearInput name={`${prefix}year`} value={c?.year} />
      <Field label="على صعيد">
        <EnumSelect name={`${prefix}level`} labels={COURSE_LEVEL_LABELS} value={(c?.level as keyof typeof COURSE_LEVEL_LABELS) ?? null} />
      </Field>
      <TextField name={`${prefix}organizerName`} label="الجهة المنظِّمة" value={c?.organizerName} />
      <TextField name={`${prefix}leaderName`} label="قائد الدورة" value={c?.leaderName} />
      <TextField name={`${prefix}location`} label="المكان" value={c?.location} />
      <DateInput name={`${prefix}startDate`} label="تاريخ البدء" value={c?.startDate} />
      <DateInput name={`${prefix}endDate`} label="تاريخ الانتهاء" value={c?.endDate} />
    </FieldGrid>
  );
}

function StudyFields({
  st,
  prefix = "",
  federation,
  types,
  allowNew,
}: {
  st?: {
    typeId: string;
    year: number;
    leaderName: string | null;
    trainerQualification: string | null;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
  };
  prefix?: string;
  federation: boolean;
  types: (ListOption & { track: keyof typeof STUDY_TRACK_LABELS })[];
  allowNew: boolean;
}) {
  const tracks: Partial<Record<keyof typeof STUDY_TRACK_LABELS, string>> = federation
    ? { FEDERATION: STUDY_TRACK_LABELS.FEDERATION }
    : { COMMISSIONATE: STUDY_TRACK_LABELS.COMMISSIONATE, GENERAL_COMMISSIONATE: STUDY_TRACK_LABELS.GENERAL_COMMISSIONATE };
  return (
    <FieldGrid>
      <ListChoice
        name={`${prefix}typeId`}
        label="الدراسة"
        types={types.map((t) => (federation ? t : { ...t, name: `${t.name} (${STUDY_TRACK_LABELS[t.track]})` }))}
        value={st?.typeId}
        allowNew={allowNew}
        newLabel="أو اسم دراسة غير موجودة في القائمة"
      />
      {allowNew && (
        <Field label="مستوى الدراسة الجديدة">
          <EnumSelect name={`${prefix}newTrack`} labels={tracks as Record<string, string>} value={federation ? "FEDERATION" : "COMMISSIONATE"} empty={null} />
        </Field>
      )}
      <YearInput name={`${prefix}year`} value={st?.year} />
      <TextField name={`${prefix}leaderName`} label="قائد الدراسة" value={st?.leaderName} />
      {federation && (
        <TextField name={`${prefix}trainerQualification`} label="المؤهّل التدريبي" value={st?.trainerQualification} hint="مثلًا: قائد وحدة (حطبتين)." />
      )}
      <TextField name={`${prefix}location`} label="المكان" value={st?.location} />
      <DateInput name={`${prefix}startDate`} label="تاريخ البدء" value={st?.startDate} />
      <DateInput name={`${prefix}endDate`} label="تاريخ الانتهاء" value={st?.endDate} />
    </FieldGrid>
  );
}

type StudyRow = Awaited<ReturnType<typeof getMemberScoutingScreen>>["sections"]["studies"][number];
type DocsOf = (kind: RecordKind, row: { id: string; removed: unknown }) => React.ReactNode;
type StudyOption = Awaited<ReturnType<typeof getMemberScoutingScreen>>["options"]["studies"][number];
type StudyTypeOption = Awaited<ReturnType<typeof getMemberScoutingScreen>>["options"]["studyTypes"][number];

function StudySection({
  title,
  description,
  federation,
  rows,
  studies,
  types,
  memberId: m,
  can,
  docs,
}: {
  title: string;
  description: string;
  federation: boolean;
  rows: StudyRow[];
  studies: StudyOption[];
  types: StudyTypeOption[];
  memberId: string;
  can: { editCourses: boolean; editShared: boolean; removeCourses: boolean; addListNames: boolean };
  docs: DocsOf;
}) {
  return (
    <Section title={title} description={description} actions={<ListLink href="/admin/courses#studies" label="قائمة الدراسات" />}>
      <List empty="لا توجد دراسة مسجّلة.">
        {rows.map((p) => (
          <Entry
            key={p.id}
            title={`${p.study.name} (${p.study.year})`}
            badge={p.completion === "COMPLETED" ? <Badge tone="green">{COMPLETION_LABELS.COMPLETED}</Badge> : null}
            facts={studyFacts(p)}
            removed={p.removed}
            documents={docs("STUDY", p)}
            edit={
              can.editCourses && (
                <div className="space-y-4">
                  <ActionForm action={updateStudyParticipationAction.bind(null, p.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <ParticipationFields p={p} />
                  </ActionForm>
                  {can.editShared && (
                    <Disclosure label="تعديل بيانات الدراسة المنعقدة (لكلّ المشاركين)">
                      <ActionForm action={updateStudyAction.bind(null, p.study.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                        <StudyFields st={p.study} federation={federation} types={types} allowNew={can.addListNames} />
                        <NotesInput value={p.study.notes} />
                      </ActionForm>
                    </Disclosure>
                  )}
                </div>
              )
            }
            remove={can.removeCourses && <RemoveForm kind="study" id={p.id} memberId={m} />}
          />
        ))}
      </List>
      {can.editCourses && (
        <Add label="إضافة دراسة">
          <ActionForm action={addStudyAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت الدراسة.">
            <Field
              label="دراسة منعقدة مسجّلة"
              hint="إن كانت الدراسة في تلك السنة مسجّلة لمشارك آخر، اخترها. وإلّا اترك «دراسة منعقدة جديدة» واملأ بياناتها أدناه."
            >
              <select name="studyId" defaultValue="" className={inputClass}>
                <option value="">دراسة منعقدة جديدة</option>
                <SessionOptions sessions={studies} level={(x) => (federation ? null : STUDY_TRACK_LABELS[x.track])} />
              </select>
            </Field>
            <StudyFields prefix="study." federation={federation} types={types.filter((t) => t.isActive)} allowNew={can.addListNames} />
            <ParticipationFields />
          </ActionForm>
        </Add>
      )}
    </Section>
  );
}

function WoodBadgeFields({
  w,
  levels,
  studies,
}: {
  w?: { levelId: string; awardedOn: Date | null; issuingAuthority: string | null; studyParticipationId: string | null; notes: string };
  levels: Option[];
  studies: { id: string; name: string; year: number }[];
}) {
  return (
    <FieldGrid>
      <Field label="الشارة">
        <select name="levelId" required defaultValue={w?.levelId ?? ""} className={inputClass}>
          <option value="" disabled>
            اختر الشارة
          </option>
          {levels.map((o) => (
            <option key={o.id} value={o.id}>
              {o.labelAr}
              {o.isActive ? "" : " (لم يعد معتمدًا)"}
            </option>
          ))}
        </select>
      </Field>
      <DateInput name="awardedOn" label="تاريخ النيل" value={w?.awardedOn} />
      <TextField name="issuingAuthority" label="الجهة المانحة" value={w?.issuingAuthority} />
      <Field label="الدراسة المرتبطة" hint="من الدراسات المسجّلة لهذا العضو.">
        <OptionSelect
          name="studyParticipationId"
          options={studies.map((x) => ({ id: x.id, labelAr: `${x.name} (${x.year})`, isActive: true }))}
          value={w?.studyParticipationId ?? null}
        />
      </Field>
      <NotesInput value={w?.notes} />
    </FieldGrid>
  );
}

function LeadershipFields({
  l,
  bodies,
}: {
  l?: {
    bodyId: string;
    scopeName: string | null;
    isCurrent: boolean;
    startDate: Date | null;
    endDate: Date | null;
    appointingAuthority: string | null;
    notes: string;
  };
  bodies: Option[];
}) {
  return (
    <>
      <FieldGrid>
        <Field label="الهيئة">
          <select name="bodyId" required defaultValue={l?.bodyId ?? ""} className={inputClass}>
            <option value="" disabled>
              اختر الهيئة
            </option>
            {bodies.map((o) => (
              <option key={o.id} value={o.id}>
                {o.labelAr}
                {o.isActive ? "" : " (لم يعد معتمدًا)"}
              </option>
            ))}
          </select>
        </Field>
        <TextField name="scopeName" label="النطاق" value={l?.scopeName} hint="مثلًا: مفوضية الشمال." />
        <DateInput name="startDate" label="تاريخ البدء" value={l?.startDate} />
        <DateInput name="endDate" label="تاريخ الانتهاء" value={l?.endDate} />
        <TextField name="appointingAuthority" label="الجهة المكلِّفة" value={l?.appointingAuthority} />
        <NotesInput value={l?.notes} />
      </FieldGrid>
      <Check name="isCurrent" label="عضوية حالية (تُلغى عند تحديد تاريخ الانتهاء)" checked={l ? l.isCurrent : true} />
    </>
  );
}

function ExternalFields({
  e,
}: {
  e?: {
    title: string;
    level: keyof typeof ORG_LEVEL_LABELS | null;
    scopeName: string | null;
    isCurrent: boolean;
    startDate: Date | null;
    endDate: Date | null;
    appointingAuthority: string | null;
    description: string | null;
    notes: string;
  };
}) {
  return (
    <>
      <FieldGrid>
        <TextField name="title" label="المنصب" value={e?.title} max={200} required hint="مثلًا: أمين العلاقات العامة في مجلس المفوضية." />
        <Field label="المستوى">
          <EnumSelect name="level" labels={ORG_LEVEL_LABELS} value={e?.level ?? null} />
        </Field>
        <TextField name="scopeName" label="النطاق" value={e?.scopeName} hint="مثلًا: مفوضية الشمال." />
        <DateInput name="startDate" label="تاريخ البدء" value={e?.startDate} />
        <DateInput name="endDate" label="تاريخ الانتهاء" value={e?.endDate} />
        <TextField name="appointingAuthority" label="الجهة المكلِّفة" value={e?.appointingAuthority} />
        <TextField name="description" label="الوصف" value={e?.description} max={1000} />
        <NotesInput value={e?.notes} />
      </FieldGrid>
      <Check name="isCurrent" label="منصب حالي (يُلغى عند تحديد تاريخ الانتهاء)" checked={e?.isCurrent ?? false} />
    </>
  );
}

function TaskFields({
  t,
}: {
  t?: {
    title: string;
    description: string | null;
    level: keyof typeof ORG_LEVEL_LABELS | null;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
    appointingAuthority: string | null;
    relatedActivity: string | null;
    notes: string;
  };
}) {
  return (
    <FieldGrid>
      <TextField name="title" label="المهمة" value={t?.title} max={200} required hint="مثلًا: أمين سر دورة معاونين." />
      <Field label="المستوى">
        <EnumSelect name="level" labels={ORG_LEVEL_LABELS} value={t?.level ?? null} />
      </Field>
      <TextField name="location" label="المكان" value={t?.location} />
      <DateInput name="startDate" label="تاريخ التكليف / البدء" value={t?.startDate} />
      <DateInput name="endDate" label="تاريخ الانتهاء (إن وُجد)" value={t?.endDate} />
      <TextField name="appointingAuthority" label="الجهة المكلِّفة" value={t?.appointingAuthority} />
      <TextField name="relatedActivity" label="النشاط المرتبط" value={t?.relatedActivity} max={200} />
      <TextField name="description" label="الوصف" value={t?.description} max={1000} />
      <NotesInput value={t?.notes} />
    </FieldGrid>
  );
}
