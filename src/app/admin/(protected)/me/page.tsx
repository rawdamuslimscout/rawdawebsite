import { requireActor } from "@/lib/session";
import Link from "next/link";
import { getMyAccount, getMyAttendance, getMyBadges } from "@/modules/registry";
import { fieldName, formFacts, inFieldOrder, inSectionOrder, sectionName } from "@/modules/registry/form-view";
import {
  ACTIVITY_LEVEL_LABELS,
  ACTIVITY_STATUS_LABELS,
  ATTENDANCE_STATUS_LABELS,
  GENDER_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  formatDateTime,
  formatDay,
} from "@/modules/registry/labels";
import { PeriodForm, RatePair, RATES_NOTE, StatusCountBadges, STATUS_TONE } from "../_registry/attendance-ui";
import { load } from "../_registry/load";
import { addressFacts, contactFacts, educationFacts, employmentFacts, personalFacts } from "../_registry/profile-facts";
import { customFacts } from "../_registry/custom-fields-block";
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
} from "../_registry/scouting-facts";
import { Badge, Empty, Facts, PageHeader, Section, Table } from "../_registry/ui";
import { BadgePicture } from "../badges/parts";
import ChangePasswordForm from "./ChangePasswordForm";

export const dynamic = "force-dynamic";

/**
 * The signed-in user's own page. For a member: their own record, read-only
 * (changes go through the troop's registry officer for now), and their own
 * attendance over a period (7b, question 16: activity, day and status, no
 * notes) and their badges (8b: «شاراتي», without notes or examiners). For
 * everyone: the account, its roles, and the password.
 */
export default async function MyAccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const [{ account, roles, record }, attendance, myBadges] = await Promise.all([
    load(() => getMyAccount(actor)),
    load(() => getMyAttendance(actor, { from: sp.from, to: sp.to })),
    load(() => getMyBadges(actor)),
  ]);

  return (
    <div>
      <PageHeader title="حسابي" subtitle="بيانات حسابك في بوابة الفوج، وملفّك في سجلّ الأعضاء إن كان الحساب مرتبطًا بعضو." />

      {record && (
        <>
          <Section
            title="ملفّي في السجلّ"
            description="للاطّلاع فقط. إن وجدت خطأ في بياناتك، أبلغ قائد وحدتك أو أمين سرّ الفوج لتصحيحه."
          >
            <Facts
              items={[
                { label: "الاسم الكامل", value: record.member.fullName },
                { label: "رقم العضوية", value: <span dir="ltr">{record.member.memberCode}</span> },
                { label: "رقم الجمعية", value: record.member.associationNumber },
                { label: "الجنس", value: record.member.gender ? GENDER_LABELS[record.member.gender] : null },
                { label: "تاريخ الميلاد", value: formatDay(record.member.dateOfBirth) },
                { label: "العضوية", value: MEMBERSHIP_STATUS_LABELS[record.member.membershipStatus] },
                { label: "النشاط", value: record.member.activityStatus ? ACTIVITY_STATUS_LABELS[record.member.activityStatus] : null },
                {
                  label: "الوحدة الحالية",
                  value: record.current.unit ? `${record.current.unit.title}${record.current.unit.stage ? ` — ${record.current.unit.stage}` : ""}` : null,
                },
                { label: "المجموعات", value: record.current.groups.map((g) => g.name).join("، ") },
              ]}
            />
          </Section>

          <Section title="معلوماتي الشخصية" description="للاطّلاع فقط، كما هي في السجلّ.">
            <Facts items={personalFacts(record.profile.details, record.profile.family, record.form, { birthDate: false })} />
          </Section>

          {inSectionOrder(record.form, ["education", "residence", "employment", "emergency"] as const).map((key) =>
            key === "education" ? (
              <ProfileList
                key={key}
                title={sectionName(record.form, key)}
                rows={record.profile.education.map((e) => ({ id: e.id, title: e.institutionName, current: e.isCurrent, facts: educationFacts(e) }))}
              />
            ) : key === "residence" ? (
              <ProfileList
                key={key}
                title={sectionName(record.form, key)}
                rows={record.profile.addresses.map((a) => ({
                  id: a.id,
                  title: [a.governorate?.labelAr, a.district, a.neighborhood].filter(Boolean).join("، ") || "عنوان",
                  current: a.isCurrent,
                  facts: addressFacts(a),
                }))}
              />
            ) : key === "employment" ? (
              <ProfileList
                key={key}
                title={sectionName(record.form, key)}
                rows={record.profile.employments.map((e) => ({ id: e.id, title: e.employerName, current: e.isCurrent, facts: employmentFacts(e) }))}
              />
            ) : (
              <ProfileList
                key={key}
                title={sectionName(record.form, key)}
                rows={record.profile.emergencyContacts.map((c) => ({ id: c.id, title: c.fullName, current: false, facts: contactFacts(c) }))}
              />
            ),
          )}

          <Section title="مهامّي الحالية">
            {record.current.appointments.length === 0 ? (
              <Empty>لا توجد مهامّ حالية.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {record.current.appointments.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <Badge>{a.title}</Badge>
                    {a.groupName && <span className="text-brand-ink/60">{a.groupName}</span>}
                    <span className="text-xs text-brand-ink/60">منذ {formatDay(a.since)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="مسيرتي في الفوج">
            {record.history.units.length === 0 && record.history.appointments.length === 0 ? (
              <Empty>لا يوجد سجلّ بعد.</Empty>
            ) : (
              <Table head={["", "الاسم", "من", "إلى"]}>
                {record.history.units.map((u) => (
                  <tr key={u.id}>
                    <td className="px-2 py-2 text-xs text-brand-ink/60">وحدة</td>
                    <td className="px-2 py-2">{u.title}</td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(u.startDate)}</td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(u.endDate) || "—"}</td>
                  </tr>
                ))}
                {record.history.groups.map((g) => (
                  <tr key={g.id}>
                    <td className="px-2 py-2 text-xs text-brand-ink/60">مجموعة</td>
                    <td className="px-2 py-2">{g.name}</td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(g.startDate)}</td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(g.endDate) || "—"}</td>
                  </tr>
                ))}
                {record.history.appointments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-2 py-2 text-xs text-brand-ink/60">مهمة</td>
                    <td className="px-2 py-2">
                      {a.title}
                      {a.groupName ? ` (${a.groupName})` : ""}
                    </td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(a.startDate)}</td>
                    <td className="px-2 py-2" dir="ltr">{formatDay(a.endDate) || "—"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>

          <Section title="ملفّي الكشفي" description="للاطّلاع فقط، كما هو في السجلّ. تُعرض أدناه الأقسام التي فيها بيانات.">
            <Facts
              items={[
                ...scoutingDetailsFacts(record.scouting.details, record.form),
                ...formFacts(record.form, [
                  { key: "general.languages", value: namesOf(record.scouting.languages) },
                  {
                    key: "general.hobbies",
                    value: record.scouting.hobbies
                      .map((h) => [h.hobby?.labelAr ?? h.customName, h.notes].filter(Boolean).join(" — "))
                      .join("، "),
                  },
                ]),
              ]}
            />
          </Section>
          {inFieldOrder(
            record.form,
            [
              {
                key: "scouting.ranks",
                title: `${fieldName(record.form, "scouting.ranks")} (الأحدث أولًا)`,
                rows: record.scouting.ranks.map((r) => ({ id: r.id, title: r.rank.labelAr, current: r.id === record.scouting.latestRankId, facts: rankFacts(r) })),
              },
              {
                key: "scouting.degrees",
                title: fieldName(record.form, "scouting.degrees"),
                rows: record.scouting.degrees.map((d) => ({ id: d.id, title: d.degreeType.labelAr, current: false, facts: degreeFacts(d) })),
              },
              {
                key: "scouting.courses",
                title: fieldName(record.form, "scouting.courses"),
                rows: record.scouting.courses.map((p) => ({ id: p.id, title: `${p.course.name} (${p.course.year})`, current: false, facts: courseFacts(p) })),
              },
            ],
            (l) => l.key,
          ).map((l) => (
            <ScoutingList key={l.key} title={l.title} rows={l.rows} />
          ))}
          <ScoutingList title="المهام التي كُلّفت بها" rows={record.scouting.tasks.map((t) => ({ id: t.id, title: t.title, current: false, facts: taskFacts(t) }))} />
          {inFieldOrder(
            record.form,
            [
              {
                key: "leadership.bodies",
                title: fieldName(record.form, "leadership.bodies"),
                rows: record.scouting.leadershipMemberships.map((l) => ({ id: l.id, title: l.body.labelAr, current: l.isCurrent, facts: leadershipFacts(l) })),
              },
              {
                key: "leadership.studies",
                title: fieldName(record.form, "leadership.studies"),
                rows: record.scouting.studies.map((p) => ({ id: p.id, title: `${p.study.name} (${p.study.year})`, current: false, facts: studyFacts(p) })),
              },
              {
                key: "leadership.woodBadges",
                title: fieldName(record.form, "leadership.woodBadges"),
                rows: record.scouting.woodBadges.map((w) => ({ id: w.id, title: w.level.labelAr, current: false, facts: woodBadgeFacts(w) })),
              },
            ],
            (l) => l.key,
          ).map((l) => (
            <ScoutingList key={l.key} title={l.title} rows={l.rows} />
          ))}
          <ScoutingList
            title="المناصب في المفوضية وخارج الفوج"
            rows={record.scouting.externalPositions.map((e) => ({ id: e.id, title: e.title, current: e.isCurrent, facts: externalPositionFacts(e) }))}
          />
          {record.extra.length > 0 && (
            <Section title="معلومات إضافية" description="حقول أضافها الفوج إلى الاستمارة، للاطّلاع فقط كما هي في السجلّ.">
              {record.extra.map((s) => (
                <div key={s.key} className="mt-5 first:mt-0">
                  <p className="mb-2 text-xs font-bold text-brand-purple">{s.labelAr}</p>
                  <Facts items={customFacts(s.fields)} />
                </div>
              ))}
            </Section>
          )}
        </>
      )}

      {attendance && (
        <Section title="حضوري" description="حضورك في أنشطة الفوج كما سُجّل، في الفترة المختارة (افتراضيًّا آخر 12 شهرًا). إن وجدت خطأ، أبلغ أمين سرّ وحدتك.">
          <PeriodForm period={attendance.period} />
          <div className="mb-3">
            <RatePair rates={attendance.rates} />
          </div>
          <div className="mb-2">
            <StatusCountBadges counts={attendance.counts} />
          </div>
          <p className="mb-4 text-xs leading-5 text-brand-ink/60">{RATES_NOTE}</p>
          {attendance.rows.length === 0 ? (
            <Empty>لم يُسجَّل لك حضور في هذه الفترة.</Empty>
          ) : (
            <Table head={["اليوم", "النشاط", "الحالة"]}>
              {attendance.rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
                    {formatDay(r.day)}
                  </td>
                  <td className="px-2 py-2.5">
                    <span className="font-semibold text-brand-ink">{r.activity.title}</span>
                    <span className="ms-2 text-xs text-brand-ink/60">
                      {r.activity.typeLabel} · {ACTIVITY_LEVEL_LABELS[r.activity.level]}
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <Badge tone={STATUS_TONE[r.status]}>{ATTENDANCE_STATUS_LABELS[r.status]}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}

      {myBadges && (
        <Section title="شاراتي" description="شارات الهواية التي اخترتها أو حصلت عليها، كما سُجّلت. إن وجدت خطأ، أبلغ أمين سرّ الفوج.">
          {myBadges.badges.length === 0 ? (
            <Empty>لم تُسجَّل لك شارات بعد.</Empty>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {myBadges.badges.map((b) => (
                <li key={b.id} className="flex items-start gap-3 rounded-2xl border border-brand-purple/10 bg-surface p-3">
                  <BadgePicture src={b.badge.picture} alt={b.badge.nameAr} size="sm" />
                  <div className="min-w-0 flex-1 space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/badges/${b.badge.guideKey}/${b.badge.slug}`} className="font-bold text-brand-ink hover:underline">
                        {b.badge.nameAr}
                      </Link>
                      <Badge tone={b.status === "EARNED" ? "green" : b.status === "STOPPED" ? "gray" : "purple"}>
                        {b.status === "EARNED" ? "حصلت عليها" : b.status === "STOPPED" ? "متوقّفة" : "قيد العمل"}
                      </Badge>
                    </div>
                    {b.earnedOn ? (
                      <p className="text-brand-ink/70">
                        في <span dir="ltr">{formatDay(b.earnedOn)}</span>
                        {b.presentedOn ? <> · سُلّمت في <span dir="ltr">{formatDay(b.presentedOn)}</span></> : !b.enteredLater ? " · لم تُسلَّم بعد" : null}
                      </p>
                    ) : (
                      <p className="text-brand-ink/70">
                        اخترتها في <span dir="ltr">{formatDay(b.chosenOn)}</span> · اجتزت {b.rule.passed} من {b.rule.needed}
                      </p>
                    )}
                    {b.passed.length > 0 && !b.earnedOn && (
                      <p className="text-xs text-brand-ink/60">المتطلبات المجتازة: {b.passed.map((p) => p.number).join("، ")}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {myBadges.medals.length > 0 && (
            <p className="mt-4 text-sm text-brand-ink/80">
              أوسمتي:{" "}
              {myBadges.medals.map((m, i) => (
                <span key={m.groupId}>
                  {i > 0 && "، "}
                  {m.name ?? m.label} (<span dir="ltr">{formatDay(m.earnedOn)}</span>)
                </span>
              ))}
            </p>
          )}
        </Section>
      )}

      <Section title="الحساب">
        <Facts
          items={[
            { label: "الاسم الظاهر", value: account.displayName },
            { label: "اسم المستخدم", value: <span dir="ltr">{account.username}</span> },
            { label: "البريد الإلكتروني", value: account.email && <span dir="ltr">{account.email}</span> },
            { label: "آخر دخول", value: formatDateTime(account.lastLoginAt) },
          ]}
        />
        {record && (
          <p className="mt-4 text-xs leading-5 text-brand-ink/60">
            يمكنك الدخول باسم المستخدم أو برقم العضوية <span dir="ltr">{record.member.memberCode}</span>.
          </p>
        )}
      </Section>

      <Section title="أدواري" description="الأدوار تحدّد الأقسام التي تراها في لوحة التحكم. يأتي بعضها مع مهامّك وينتهي معها، والباقي يمنحه مسؤول الحسابات في الفوج.">
        {roles.length === 0 ? (
          <Empty>لا توجد لحسابك أدوار إدارية.</Empty>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {roles.map((r) => (
              <li key={r.id}>
                <Badge>
                  {r.office?.title ?? r.roleName} — {r.scope}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="كلمة المرور" description="بعد التغيير تنتهي كلّ جلسات حسابك، وتسجّل الدخول من جديد.">
        <ChangePasswordForm />
      </Section>
    </div>
  );
}

/** A scouting list, shown only when it has entries (most members have few of them). */
function ScoutingList(props: Parameters<typeof ProfileList>[0]) {
  return props.rows.length ? <ProfileList {...props} /> : null;
}

/** A read-only list of profile entries (the member's own view: no notes, no removed entries). */
function ProfileList({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; title: string; current: boolean; facts: { label: string; value: React.ReactNode }[] }[];
}) {
  return (
    <Section title={title}>
      {rows.length === 0 ? (
        <Empty>لا توجد بيانات.</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-xl border border-brand-purple/10 p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-brand-ink">{r.title}</h3>
                {r.current && <Badge tone="green">حالي</Badge>}
              </div>
              <Facts items={r.facts} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
