import {
  COMPLETION_LABELS,
  COURSE_LEVEL_LABELS,
  ORG_LEVEL_LABELS,
  STUDY_TRACK_LABELS,
  formatDay,
} from "@/modules/registry/labels";
import { formFacts, type FormView } from "@/modules/registry/form-view";

/**
 * How the scouting sections (6–8) read, shared by the member's scouting page
 * and the member's own page (حسابي). Server-safe: plain functions and markup.
 */

type Fact = { label: string; value: React.ReactNode };

const Ltr = ({ children }: { children: React.ReactNode }) => (children ? <span dir="ltr">{children}</span> : null);

/** A date, or a span of dates; "→ الآن" for a current period. */
export function dates(start: Date | null, end: Date | null, current = false) {
  if (!start && !end) return current ? "حالي" : null;
  if (current) return <Ltr>{`${formatDay(start) || "؟"} → الآن`}</Ltr>;
  if (start && end && formatDay(start) !== formatDay(end)) return <Ltr>{`${formatDay(start)} → ${formatDay(end)}`}</Ltr>;
  return <Ltr>{formatDay(start ?? end)}</Ltr>;
}

const notes = (n: string, label = "ملاحظات"): Fact[] => (n ? [{ label, value: n }] : []);

export function previousTroopText(d: {
  previousTroop: { labelAr: string; isOther: boolean; isNone: boolean } | null;
  previousTroopOther: string | null;
}) {
  if (!d.previousTroop) return null;
  if (d.previousTroop.isOther) return d.previousTroopOther ? `${d.previousTroopOther} (فوج غير مذكور في القائمة)` : d.previousTroop.labelAr;
  return d.previousTroop.labelAr;
}

/** The scouting dates and previous troop, named and ordered as the published form has them (13a). */
export function scoutingDetailsFacts(
  d: {
    firstScoutingDate: Date | null;
    associationJoinDate: Date | null;
    previousTroop: { labelAr: string; isOther: boolean; isNone: boolean } | null;
    previousTroopOther: string | null;
  },
  form: FormView,
): Fact[] {
  return formFacts<React.ReactNode>(form, [
    { key: "member.firstScoutingDate", has: !!d.firstScoutingDate, value: <Ltr>{formatDay(d.firstScoutingDate)}</Ltr> },
    { key: "member.associationJoinDate", has: !!d.associationJoinDate, value: <Ltr>{formatDay(d.associationJoinDate)}</Ltr> },
    { key: "member.previousTroop", value: previousTroopText(d) },
  ]);
}

export function rankFacts(r: { stage: { labelAr: string } | null; attainedOn: Date | null; certificationRef: string | null; notes: string }): Fact[] {
  return [
    { label: "المرحلة", value: r.stage?.labelAr },
    { label: "تاريخ التكريس", value: <Ltr>{formatDay(r.attainedOn)}</Ltr> },
    { label: "مرجع التكريس", value: r.certificationRef },
    ...notes(r.notes),
  ];
}

export function degreeFacts(d: {
  stage: { labelAr: string } | null;
  awardedOn: Date | null;
  certificateRef: string | null;
  issuingAuthority: string | null;
  notes: string;
}): Fact[] {
  return [
    { label: "المرحلة", value: d.stage?.labelAr },
    { label: "تاريخ نيل البراءة", value: <Ltr>{formatDay(d.awardedOn)}</Ltr> },
    { label: "الجهة المانحة", value: d.issuingAuthority },
    { label: "رقم الشهادة / مرجعها", value: d.certificateRef },
    ...notes(d.notes),
  ];
}

export function courseFacts(p: {
  completion: keyof typeof COMPLETION_LABELS;
  certificateRef: string | null;
  notes: string;
  course: {
    year: number;
    level: string | null;
    organizerName: string | null;
    leaderName: string | null;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
    notes: string;
  };
}): Fact[] {
  const c = p.course;
  return [
    { label: "سنة الانعقاد", value: <Ltr>{c.year}</Ltr> },
    { label: "على صعيد", value: c.level ? (COURSE_LEVEL_LABELS[c.level as keyof typeof COURSE_LEVEL_LABELS] ?? ORG_LEVEL_LABELS[c.level as keyof typeof ORG_LEVEL_LABELS]) : null },
    { label: "الجهة المنظِّمة", value: c.organizerName },
    { label: "قائد الدورة", value: c.leaderName },
    { label: "المكان", value: c.location },
    { label: "التاريخ", value: dates(c.startDate, c.endDate) },
    { label: "الإنجاز", value: COMPLETION_LABELS[p.completion] },
    { label: "رقم الشهادة / مرجعها", value: p.certificateRef },
    ...notes(p.notes),
    ...notes(c.notes, "ملاحظات عن الدورة"),
  ];
}

export function studyFacts(p: {
  completion: keyof typeof COMPLETION_LABELS;
  certificateRef: string | null;
  notes: string;
  study: {
    track: keyof typeof STUDY_TRACK_LABELS;
    year: number;
    leaderName: string | null;
    trainerQualification: string | null;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
    notes: string;
  };
}): Fact[] {
  const s = p.study;
  return [
    { label: "سنة الانعقاد", value: <Ltr>{s.year}</Ltr> },
    { label: "المستوى", value: STUDY_TRACK_LABELS[s.track] },
    { label: "قائد الدراسة", value: s.leaderName },
    ...(s.trainerQualification || s.track === "FEDERATION" ? [{ label: "المؤهّل التدريبي", value: s.trainerQualification }] : []),
    { label: "المكان", value: s.location },
    { label: "التاريخ", value: dates(s.startDate, s.endDate) },
    { label: "الإنجاز", value: COMPLETION_LABELS[p.completion] },
    { label: "رقم الشهادة / مرجعها", value: p.certificateRef },
    ...notes(p.notes),
    ...notes(s.notes, "ملاحظات عن الدراسة"),
  ];
}

export function woodBadgeFacts(w: {
  awardedOn: Date | null;
  issuingAuthority: string | null;
  studyParticipation: { study: { name: string; year: number } } | null;
  notes: string;
}): Fact[] {
  return [
    { label: "تاريخ النيل", value: <Ltr>{formatDay(w.awardedOn)}</Ltr> },
    { label: "الجهة المانحة", value: w.issuingAuthority },
    { label: "الدراسة المرتبطة", value: w.studyParticipation && `${w.studyParticipation.study.name} (${w.studyParticipation.study.year})` },
    ...notes(w.notes),
  ];
}

export function leadershipFacts(l: {
  scopeName: string | null;
  isCurrent: boolean;
  startDate: Date | null;
  endDate: Date | null;
  appointingAuthority: string | null;
  notes: string;
}): Fact[] {
  return [
    { label: "النطاق", value: l.scopeName },
    { label: "الفترة", value: dates(l.startDate, l.endDate, l.isCurrent) },
    { label: "الجهة المكلِّفة", value: l.appointingAuthority },
    ...notes(l.notes),
  ];
}

export function externalPositionFacts(e: {
  level: keyof typeof ORG_LEVEL_LABELS | null;
  scopeName: string | null;
  isCurrent: boolean;
  startDate: Date | null;
  endDate: Date | null;
  appointingAuthority: string | null;
  description: string | null;
  notes: string;
}): Fact[] {
  return [
    { label: "المستوى", value: e.level ? ORG_LEVEL_LABELS[e.level] : null },
    { label: "النطاق", value: e.scopeName },
    { label: "الفترة", value: dates(e.startDate, e.endDate, e.isCurrent) },
    { label: "الجهة المكلِّفة", value: e.appointingAuthority },
    ...(e.description ? [{ label: "الوصف", value: e.description }] : []),
    ...notes(e.notes),
  ];
}

export function taskFacts(t: {
  description: string | null;
  level: keyof typeof ORG_LEVEL_LABELS | null;
  location: string | null;
  startDate: Date | null;
  endDate: Date | null;
  appointingAuthority: string | null;
  relatedActivity: string | null;
  notes: string;
}): Fact[] {
  return [
    { label: "المستوى", value: t.level ? ORG_LEVEL_LABELS[t.level] : null },
    { label: "المكان", value: t.location },
    { label: "التاريخ", value: dates(t.startDate, t.endDate) },
    { label: "الجهة المكلِّفة", value: t.appointingAuthority },
    { label: "النشاط المرتبط", value: t.relatedActivity },
    ...(t.description ? [{ label: "الوصف", value: t.description }] : []),
    ...notes(t.notes),
  ];
}

/** Languages and hobbies on one line each («العربية، الإنكليزية، التركية»). */
export function namesOf(rows: { language?: { labelAr: string } | null; hobby?: { labelAr: string } | null; customName: string | null }[]) {
  return rows.map((r) => r.language?.labelAr ?? r.hobby?.labelAr ?? r.customName ?? "").filter(Boolean).join("، ");
}
