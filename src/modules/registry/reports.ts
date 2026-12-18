import type { Gender, MembershipEndReason, Prisma, RegistryStatus } from "@prisma/client";
import {
  evaluate,
  holdsAt,
  memberScopeWhere,
  ORGANIZATION,
  roleGrants,
  type Grants,
  type ResolvedTarget,
} from "@/modules/access";
import { toCsv, toXlsx, type Cell, type Sheet } from "@/lib/sheet-files";
import { actorGrants, type Actor } from "./access";
import { activityScopes, beirutToday } from "./activities";
import { getAttendanceSummaryScreen } from "./attendance-summary";
import { auditTx, inTransaction, read, type Tx } from "./common";
import { forMember, hasCategories, loadConfig, reviewedSections } from "./config";
import { memberCategories } from "./member-config";
import { fail } from "./errors";
import { ageOn } from "./join-age";
import { END_REASON_LABELS, JOIN_STATUS_LABELS, POSITION_LEVEL_LABELS, REGISTRY_STATUS_LABELS } from "./labels";
import { DEFAULT_COLUMNS, FIXED_COLUMNS, listColumns, MAX_COLUMNS, memberListRows, WITHHELD, type ListClass } from "./member-lists";
import { parseMemberCode } from "./member-code";
import {
  addDays,
  beirutDayOf,
  covers,
  heardKey,
  isoDay,
  joinedOn,
  monthOf,
  nextScoutingYearStart,
  parseIsoDay,
  percent,
  periodOf,
  placeOn,
  scoutingYearLabel,
  scoutingYearOf,
  unitAt,
} from "./report-rules";
import { sectionViewsOf } from "./sections";
import { inStage, stageAgesText, stageForAge } from "./stage-ages";
import { positionTitle, TITLE_STAGE_SELECT, type TitleUnit } from "./structure";
import { sectionShown } from "./verification";

/**
 * «التقارير» (increment 10a; 10 §2–§6, D111): statistics and lists read from
 * the existing tables when opened, nothing stored. Every report is limited to
 * the reader's scope with the members list's own filter (reports.view and
 * members.read, both); a download also needs reports.export over the same
 * rows, is made on request and never kept, and is logged without a value.
 * No report of 10a shows personal (P), restricted (R) or health (H) data:
 * the ages of «الانتقال بين المراحل» are whole years, never a date of birth.
 * «قائمة الأعضاء» (10b, member-lists.ts) shows the columns the reader
 * chooses, P and R included for those who read them; never H.
 */

// ================================================================ catalogue

export const REPORT_GROUPS = [
  { key: "stats", label: "الإحصاء" },
  { key: "members", label: "الأعضاء" },
  { key: "progress", label: "التقدّم والتدريب" },
  { key: "activities", label: "الأنشطة" },
  { key: "applications", label: "الطلبات" },
] as const;

export const REPORTS = {
  members: {
    group: "members",
    title: "قائمة الأعضاء",
    summary: "الأعضاء بالأعمدة التي تختارونها من ملفّاتهم، بتصفية «الأعضاء» نفسها، لتُطبع أو تُنزَّل.",
  },
  troop: {
    group: "stats",
    title: "الفوج اليوم",
    summary: "الأعضاء في كلّ وحدة ومرحلة، ذكورًا وإناثًا، ومن يتولّى منهم مهمّة، في يوم تختارونه.",
  },
  movement: {
    group: "stats",
    title: "حركة السنة",
    summary: "من انتسب، ومن انتهت عضويته وسببه، ومن عُلّقت عضويته أو أُعيد تفعيلها، في سنة كشفية أو فترة.",
  },
  "moving-up": {
    group: "members",
    title: "الانتقال بين المراحل",
    summary: "من يكون عمره خارج أعمار مرحلته في تاريخ تختارونه، ليقرّر القادة. لا ينقل النظام أحدًا.",
  },
  files: {
    group: "members",
    title: "الملفّات غير الموثّقة",
    summary: "الملفّات التي لم يُتحقَّق منها بعد، وأقسام كلّ ملفّ المطلوب تعديلها أو التي بانتظار التحقّق.",
  },
  positions: {
    group: "progress",
    title: "المهامّ",
    summary: "من يتولّى كلّ مهمّة اليوم ومنذ متى، والمهامّ التي لا يتولّاها أحد.",
  },
  attendance: {
    group: "activities",
    title: "الحضور",
    summary: "نسب الحضور لكلّ وحدة، أو لأعضاء وحدة، في فترة، كما في «ملخّص الحضور».",
  },
  applications: {
    group: "applications",
    title: "طلبات الانتساب",
    summary: "الطلبات حسب الشهر والحالة والمرحلة و«كيف عرفتم بالفوج»، والاشتراكات التي لم تُدفع.",
  },
} as const;

export type ReportKey = keyof typeof REPORTS;
export const isReportKey = (value: string): value is ReportKey => Object.prototype.hasOwnProperty.call(REPORTS, value);

// ==================================================================== types

/** The filters a report reads from the address (each optional; a report ignores those it doesn't use). */
export type ReportFilters = {
  date?: string;
  from?: string;
  to?: string;
  year?: string;
  unit?: string;
  /** «قائمة الأعضاء» (10b): the members list's own filters, and the chosen columns' keys (comma-separated). */
  group?: string;
  status?: "current" | "former" | "all";
  verification?: string;
  q?: string;
  cols?: string;
};

/** A column the reader may choose for «قائمة الأعضاء». */
export type ReportColumnChoice = { key: string; label: string; cls: ListClass; chosen: boolean };

export type ReportColumn = { label: string; kind?: "text" | "number" | "date" | "percent" };

export type ReportTable = {
  title: string;
  description?: string;
  columns: ReportColumn[];
  rows: Cell[][];
  /** A totals line, after the rows. */
  total?: Cell[];
  /** Per row: the member it is about, for a link on the screen (never in a file). */
  memberIds?: (string | null)[];
  /** Shown when there is no row. */
  empty: string;
};

type Body = {
  /** The filters as applied (defaults filled in), for the form and the file. */
  filters: ReportFilters;
  /** The same, in words. */
  applied: { label: string; value: string }[];
  options: {
    units?: { id: string; title: string }[];
    years?: { value: string; label: string }[];
    groups?: { id: string; title: string }[];
    /** Whether former members may be asked for («قائمة الأعضاء»). */
    seeFormer?: boolean;
    columns?: { key: string; label: string; columns: ReportColumnChoice[] }[];
  };
  tables: ReportTable[];
  notes: string[];
  canExport: boolean;
  /** What a download logs instead of the filters (no search text), and the columns' keys. */
  audit?: { filters: Record<string, string>; columns: string };
  /** Lines added to the «معلومات» sheet. */
  info?: [string, string][];
  /** Whether the file holds personal or restricted columns: its warning says so. */
  personal?: boolean;
};

export type ReportResult = Body & { key: ReportKey; title: string; summary: string; group: string };

type Ctx = { db: Tx; actor: Actor; grants: Grants; today: Date; filters: ReportFilters; forExport: boolean };

// ==================================================================== scope

const VIEW = ["reports.view", "members.read"] as const;

/**
 * The members a report covers: those the reader may see with reports.view
 * and with members.read (the members list's filter), and for a download with
 * reports.export too. Null: none.
 */
function memberScope(grants: Grants, forExport: boolean): Prisma.MemberWhereInput | null {
  const parts = [...VIEW, ...(forExport ? (["reports.export"] as const) : [])].map((p) => memberScopeWhere(grants, p));
  if (parts.some((p) => p === null)) return null;
  return { AND: parts as Prisma.MemberWhereInput[] };
}

const unitTarget = (unitId: string): ResolvedTarget => ({ kind: "unit", unitId });
const viewsAt = (grants: Grants, target: ResolvedTarget) => VIEW.every((p) => evaluate(grants, p, target));

type Stage = { id: string; labelAr: string; fromAge: number | null; untilAge: number | null; order: number };
type UnitStage = Stage & NonNullable<TitleUnit["stage"]>;
type Unit = { id: string; title: string; gender: Gender | null; stage: UnitStage | null; whole: boolean };

const STAGE_SELECT = { id: true, labelAr: true, fromAge: true, untilAge: true, order: true, isActive: true } as const;
const UNIT_STAGE_SELECT = { ...STAGE_SELECT, ...TITLE_STAGE_SELECT } as const;

/**
 * Every unit (for titles and stages, in the troop's order) and those the
 * reader's reports cover: the whole unit (`whole`), or one of its groups.
 */
async function loadUnits(ctx: Ctx) {
  const [units, groups] = await Promise.all([
    ctx.db.orgNode.findMany({
      where: { kind: "unit" },
      select: {
        id: true,
        title: true,
        unitProfile: { select: { gender: true } },
        stage: { select: { registryStage: { select: UNIT_STAGE_SELECT } } },
      },
      orderBy: [{ order: "asc" }, { title: "asc" }],
    }),
    ctx.db.scoutGroup.findMany({ select: { id: true, unitId: true } }),
  ]);
  const all: Unit[] = units.map((u) => {
    const s = u.stage?.registryStage;
    return { id: u.id, title: u.title, gender: u.unitProfile?.gender ?? null, stage: s && s.isActive ? s : null, whole: viewsAt(ctx.grants, unitTarget(u.id)) };
  });
  const visible = all.filter(
    (u) => u.whole || groups.some((g) => g.unitId === u.id && viewsAt(ctx.grants, { kind: "group", unitId: u.id, groupId: g.id })),
  );
  return { all, visible, byId: new Map(all.map((u) => [u.id, u])) };
}

/** The unit the filters name: one of the reader's, else refused. */
function chosenUnit(ctx: Ctx, visible: Unit[]): Unit | null {
  if (!ctx.filters.unit) return null;
  const unit = visible.find((u) => u.id === ctx.filters.unit);
  if (!unit) fail("FORBIDDEN");
  return unit;
}

const activeStages = (db: Tx) =>
  db.stageDefinition.findMany({ where: { isActive: true }, select: STAGE_SELECT, orderBy: [{ order: "asc" }] });

const unitOption = (u: Unit) => ({ id: u.id, title: u.title });
const unitApplied = (unit: Unit | null) => ({ label: "الوحدة", value: unit ? unit.title : "كلّ الوحدات" });
const stageText = (s: Stage | null) => (s ? `${s.labelAr}${s.fromAge !== null || s.untilAge !== null ? ` (${stageAgesText(s.fromAge, s.untilAge)})` : ""}` : "—");

const SCOPE_NOTE = "يشمل التقرير الأعضاء الذين يشملهم دورك اليوم.";
const TROOP_LEVEL = "على مستوى الفوج (بلا وحدة)";

function scopeOrRefuse(ctx: Ctx) {
  const where = memberScope(ctx.grants, ctx.forExport);
  if (!where) fail("FORBIDDEN");
  return where;
}

/** Whether the reader may download a members report (reports.export over some of their members). */
const exportsMembers = (grants: Grants) => memberScope(grants, true) !== null;

// ========================================================== shared counting

type GenderCounts = { MALE: number; FEMALE: number; none: number };
const genderOf = (g: Gender | null): keyof GenderCounts => g ?? "none";

/** Rows in the units' order, then the troop level, keeping only those with a figure or that the reader covers. */
function unitLines<T>(units: { all: Unit[] }, counts: Map<string | null, T>, keep: (u: Unit) => boolean) {
  const lines: { unit: Unit | null; counts: T | undefined }[] = units.all
    .filter((u) => keep(u) || counts.has(u.id))
    .map((u) => ({ unit: u, counts: counts.get(u.id) }));
  if (counts.has(null)) lines.push({ unit: null, counts: counts.get(null) });
  return lines;
}

function bump<K>(map: Map<K, Record<string, number>>, key: K, field: string, make: () => Record<string, number>) {
  const row = map.get(key) ?? make();
  row[field] = (row[field] ?? 0) + 1;
  map.set(key, row);
}

const sum = (rows: Record<string, number>[], field: string) => rows.reduce((n, r) => n + (r[field] ?? 0), 0);

/** «المجموع» under rows whose first `labels` cells are words and the rest numbers. */
function totalsRow(rows: Cell[][], labels: number): Cell[] {
  const width = rows[0]?.length ?? 0;
  return Array.from({ length: width }, (_, i) =>
    i === 0 ? "المجموع" : i < labels ? null : rows.reduce((n, r) => n + (typeof r[i] === "number" ? (r[i] as number) : 0), 0),
  );
}

// ============================================================ A1 the troop

async function troopReport(ctx: Ctx): Promise<Body> {
  if (ctx.forExport && !exportsMembers(ctx.grants)) fail("FORBIDDEN");
  const where = scopeOrRefuse(ctx);
  const day = parseIsoDay(ctx.filters.date) ?? ctx.today;
  const [units, stages, members] = await Promise.all([
    loadUnits(ctx),
    activeStages(ctx.db),
    ctx.db.member.findMany({
      where,
      select: {
        gender: true,
        membershipStatus: true,
        createdAt: true,
        unitMemberships: { select: { unitId: true, startDate: true, endDate: true } },
        membershipChanges: { select: { fromStatus: true, toStatus: true, effectiveOn: true, changedAt: true } },
        assignments: { select: { startDate: true, endDate: true } },
      },
    }),
  ]);

  const empty = () => ({ MALE: 0, FEMALE: 0, none: 0, leaders: 0, suspended: 0 });
  const byUnit = new Map<string | null, Record<string, number>>();
  const byStage = new Map<string | null, Record<string, number>>();
  for (const m of members) {
    const place = placeOn({ ...m, placements: m.unitMemberships, changes: m.membershipChanges }, day);
    if (!place) continue;
    const stageId = place.unitId ? (units.byId.get(place.unitId)?.stage?.id ?? null) : null;
    const fields = place.status === "SUSPENDED" ? ["suspended"] : [genderOf(m.gender), ...(m.assignments.some((a) => covers(a, day)) ? ["leaders"] : [])];
    for (const f of fields) {
      bump(byUnit, place.unitId, f, empty);
      bump(byStage, stageId, f, empty);
    }
  }

  const all = [...byUnit.values()];
  const withNone = sum(all, "none") > 0;
  const genderColumns = [
    { label: "ذكور", kind: "number" as const },
    { label: "إناث", kind: "number" as const },
    ...(withNone ? [{ label: "الجنس غير مسجّل", kind: "number" as const }] : []),
    { label: "المجموع", kind: "number" as const },
    { label: "منهم يتولّون مهمّة", kind: "number" as const },
    { label: "عضويتهم معلّقة", kind: "number" as const },
  ];
  const figures = (c: Record<string, number> | undefined) => {
    const r = c ?? empty();
    return [r.MALE ?? 0, r.FEMALE ?? 0, ...(withNone ? [r.none ?? 0] : []), (r.MALE ?? 0) + (r.FEMALE ?? 0) + (r.none ?? 0), r.leaders ?? 0, r.suspended ?? 0];
  };
  const totalFigures = ["MALE", "FEMALE", "none", "leaders", "suspended"].reduce((o, f) => ({ ...o, [f]: sum(all, f) }), {} as Record<string, number>);

  const stageLines: { label: string; counts: Record<string, number> | undefined }[] = stages.map((s) => ({ label: stageText(s), counts: byStage.get(s.id) }));
  for (const [id, counts] of byStage) {
    if (id !== null && !stages.some((s) => s.id === id)) stageLines.push({ label: "—", counts });
  }
  if (byStage.has(null)) stageLines.push({ label: "بلا مرحلة (على مستوى الفوج أو وحدة بلا مرحلة)", counts: byStage.get(null) });

  return {
    filters: { date: isoDay(day) },
    applied: [{ label: "اليوم", value: isoDay(day) }],
    options: {},
    tables: [
      {
        title: "حسب الوحدة",
        columns: [{ label: "الوحدة" }, { label: "المرحلة" }, ...genderColumns],
        rows: unitLines(units, byUnit, (u) => u.whole).map((l) => [l.unit?.title ?? TROOP_LEVEL, l.unit ? stageText(l.unit.stage) : "—", ...figures(l.counts)]),
        total: ["المجموع", null, ...figures(totalFigures)],
        empty: "لا وحدات يشملها دورك.",
      },
      {
        title: "حسب المرحلة",
        columns: [{ label: "المرحلة" }, ...genderColumns],
        rows: stageLines.map((l) => [l.label, ...figures(l.counts)]),
        total: ["المجموع", ...figures(totalFigures)],
        empty: "لا مراحل.",
      },
    ],
    notes: [
      "يُحتسب العضو إن كان قد انتسب قبل اليوم المختار ولم تنتهِ عضويته فيه، في الوحدة التي كان فيها يومها. الانتساب: بداية أوّل وحدة له، أو إنشاء ملفّه لمن هو على مستوى الفوج.",
      "من عضويتهم معلّقة لا يدخلون في المجموع. «يتولّون مهمّة»: من له مهمّة في الفوج أو في وحدة أو مجموعة في ذلك اليوم.",
      SCOPE_NOTE,
    ],
    canExport: exportsMembers(ctx.grants),
  };
}

// ======================================================= A2 the year's movement

function yearOptions(today: Date) {
  const current = scoutingYearOf(today);
  return Array.from({ length: 10 }, (_, i) => current - i).map((y) => ({ value: String(y), label: scoutingYearLabel(y) }));
}

function periodApplied(period: { from: Date; to: Date; year: number | null }) {
  const days = `${isoDay(period.from)} – ${isoDay(period.to)}`;
  return { label: "الفترة", value: period.year !== null ? `السنة الكشفية ${scoutingYearLabel(period.year)} (${days})` : days };
}

const MOVES = [
  { key: "joined", label: "انتسبوا" },
  { key: "ended", label: "انتهت عضويتهم" },
  { key: "suspended", label: "عُلّقت عضويتهم" },
  { key: "reactivated", label: "أُعيد تفعيل عضويتهم" },
  { key: "readmitted", label: "عادوا بعد انتهاء عضويتهم" },
] as const;

async function movementReport(ctx: Ctx): Promise<Body> {
  if (ctx.forExport && !exportsMembers(ctx.grants)) fail("FORBIDDEN");
  const where = scopeOrRefuse(ctx);
  const period = periodOf(ctx.filters, ctx.today);
  const within = (d: Date) => d.getTime() >= period.from.getTime() && d.getTime() <= period.to.getTime();
  const [units, stages, members] = await Promise.all([
    loadUnits(ctx),
    activeStages(ctx.db),
    ctx.db.member.findMany({
      where,
      select: {
        createdAt: true,
        unitMemberships: { select: { unitId: true, startDate: true, endDate: true } },
        membershipChanges: { select: { fromStatus: true, toStatus: true, endReason: true, effectiveOn: true } },
      },
    }),
  ]);

  const empty = () => Object.fromEntries(MOVES.map((m) => [m.key, 0]));
  const byUnit = new Map<string | null, Record<string, number>>();
  const byStage = new Map<string | null, Record<string, number>>();
  const byReason = new Map<MembershipEndReason | null, number>();
  const count = (unitId: string | null, move: string) => {
    bump(byUnit, unitId, move, empty);
    bump(byStage, unitId ? (units.byId.get(unitId)?.stage?.id ?? null) : null, move, empty);
  };
  for (const m of members) {
    const joined = joinedOn(m.unitMemberships, m.createdAt);
    if (within(joined)) count(m.unitMemberships.length ? unitAt(m.unitMemberships, joined) : null, "joined");
    for (const c of m.membershipChanges) {
      if (!within(c.effectiveOn)) continue;
      const move =
        c.toStatus === "ENDED"
          ? "ended"
          : c.toStatus === "SUSPENDED"
            ? "suspended"
            : c.fromStatus === "SUSPENDED"
              ? "reactivated"
              : c.fromStatus === "ENDED"
                ? "readmitted"
                : null;
      if (!move) continue;
      count(unitAt(m.unitMemberships, c.effectiveOn), move);
      if (move === "ended") byReason.set(c.endReason, (byReason.get(c.endReason) ?? 0) + 1);
    }
  }

  const all = [...byUnit.values()];
  const columns = MOVES.map((m) => ({ label: m.label, kind: "number" as const }));
  const figures = (c: Record<string, number> | undefined) => MOVES.map((m) => c?.[m.key] ?? 0);
  const totals = MOVES.map((m) => sum(all, m.key));
  const stageLines: { label: string; counts: Record<string, number> | undefined }[] = stages.map((s) => ({ label: stageText(s), counts: byStage.get(s.id) }));
  for (const [id, counts] of byStage) {
    if (id !== null && !stages.some((s) => s.id === id)) stageLines.push({ label: "—", counts });
  }
  if (byStage.has(null)) stageLines.push({ label: "بلا مرحلة (على مستوى الفوج أو وحدة بلا مرحلة)", counts: byStage.get(null) });
  const reasons = [...byReason].sort((a, b) => b[1] - a[1]);

  return {
    filters: period.year !== null ? { year: String(period.year) } : { from: isoDay(period.from), to: isoDay(period.to) },
    applied: [periodApplied(period)],
    options: { years: yearOptions(ctx.today) },
    tables: [
      {
        title: "حسب الوحدة",
        columns: [{ label: "الوحدة" }, { label: "المرحلة" }, ...columns],
        rows: unitLines(units, byUnit, (u) => u.whole).map((l) => [l.unit?.title ?? TROOP_LEVEL, l.unit ? stageText(l.unit.stage) : "—", ...figures(l.counts)]),
        total: ["المجموع", null, ...totals],
        empty: "لا وحدات يشملها دورك.",
      },
      {
        title: "حسب المرحلة",
        columns: [{ label: "المرحلة" }, ...columns],
        rows: stageLines.map((l) => [l.label, ...figures(l.counts)]),
        total: ["المجموع", ...totals],
        empty: "لا مراحل.",
      },
      {
        title: "أسباب انتهاء العضوية",
        columns: [{ label: "السبب" }, { label: "العدد", kind: "number" }],
        rows: reasons.map(([reason, n]) => [reason ? END_REASON_LABELS[reason] : "غير مسجّل", n]),
        total: reasons.length ? ["المجموع", reasons.reduce((n, [, c]) => n + c, 0)] : undefined,
        empty: "لم تنتهِ عضوية أحد في هذه الفترة.",
      },
    ],
    notes: [
      "الانتساب: بداية أوّل وحدة للعضو، أو إنشاء ملفّه لمن هو على مستوى الفوج. ويُحسب كلّ تغيير في الوحدة التي كان فيها العضو يومها، بتاريخ سريانه.",
      ...(holdsAt(ctx.grants, "members.former.read", ORGANIZATION)
        ? []
        : ["من انتهت عضويتهم لا يُحتسبون إلا لمن يطّلع على الأعضاء السابقين، فقد تكون الأرقام أقلّ من الواقع."]),
      SCOPE_NOTE,
    ],
    canExport: exportsMembers(ctx.grants),
  };
}

// ===================================================== B1 the members list

const LIST_STATUS_LABELS = { current: "الأعضاء الحاليّون", former: "الأعضاء السابقون", all: "الجميع" } as const;

/** Either scope (null when both are). */
function eitherScope(a: Prisma.MemberWhereInput | null, b: Prisma.MemberWhereInput | null): Prisma.MemberWhereInput | null {
  if (!a) return b;
  if (!b) return a;
  return { OR: [a, b] };
}

/**
 * «قائمة الأعضاء» (10b; 10 §2 B1, §3; D113): the members list's filters and
 * the columns the reader chooses among those they may read (member-lists.ts).
 * A download needs, over each row, members.export when a personal or
 * restricted column is chosen, else reports.export or members.export.
 */
async function membersReport(ctx: Ctx): Promise<Body> {
  const base = memberScope(ctx.grants, false);
  if (!base) fail("FORBIDDEN");
  const config = await loadConfig(ctx.db, "published");
  const catalogue = listColumns(config, ctx.grants);
  const offeredColumns = catalogue.flatMap((g) => g.columns);
  const requested = ctx.filters.cols !== undefined ? ctx.filters.cols.split(",").filter(Boolean) : DEFAULT_COLUMNS;
  // In the order asked for (the form's boxes follow the chooser); those not offered to the reader are dropped.
  const byKey = new Map(offeredColumns.map((c) => [c.key, c]));
  let wanted = new Set(requested);
  let columns = [...wanted].flatMap((k) => byKey.get(k) ?? []);
  const dropped = wanted.size - columns.length;
  if (!columns.length) {
    wanted = new Set(DEFAULT_COLUMNS);
    columns = DEFAULT_COLUMNS.flatMap((k) => byKey.get(k) ?? []);
  }
  const personal = columns.some((c) => c.cls !== "G");
  const anyExport = eitherScope(memberScopeWhere(ctx.grants, "reports.export"), memberScopeWhere(ctx.grants, "members.export"));
  const exportScope = personal ? memberScopeWhere(ctx.grants, "members.export") : anyExport;
  if (ctx.forExport && !exportScope) fail("FORBIDDEN");

  const units = await loadUnits(ctx);
  const unit = chosenUnit(ctx, units.visible);
  const groups = (
    await ctx.db.scoutGroup.findMany({ where: { isActive: true }, select: { id: true, name: true, unitId: true }, orderBy: [{ name: "asc" }] })
  ).filter((g) => viewsAt(ctx.grants, { kind: "group", unitId: g.unitId, groupId: g.id }));
  const chosenGroup = ctx.filters.group ? (groups.find((g) => g.id === ctx.filters.group) ?? fail("FORBIDDEN")) : null;
  const seeFormer = holdsAt(ctx.grants, "members.former.read", ORGANIZATION) || ctx.grants.grants.some((g) => g.scope.type === "UNIT");
  const status = ctx.filters.status ?? "current";
  const verification = ctx.filters.verification as RegistryStatus | undefined;
  const q = ctx.filters.q;

  const where: Prisma.MemberWhereInput[] = [base];
  if (ctx.forExport) where.push(exportScope!);
  if (status === "current") where.push({ membershipStatus: { not: "ENDED" } });
  if (status === "former") where.push({ membershipStatus: "ENDED" });
  if (unit) where.push({ unitMemberships: { some: { unitId: unit.id, endDate: null } } });
  if (chosenGroup) where.push({ groupMemberships: { some: { groupId: chosenGroup.id, endDate: null } } });
  if (verification) where.push({ registryStatus: verification });
  if (q) {
    const code = parseMemberCode(q);
    where.push(code ? { memberCode: code } : { fullName: { contains: q, mode: "insensitive" } });
  }
  const list = await memberListRows(ctx.db, { where: { AND: where }, columns, config, grants: ctx.grants, today: ctx.today, forExport: ctx.forExport });

  const keys = columns.map((c) => c.key).join(",");
  const kept: ReportFilters = {
    ...(status !== "current" ? { status } : {}),
    ...(unit ? { unit: unit.id } : {}),
    ...(chosenGroup ? { group: chosenGroup.id } : {}),
    ...(verification ? { verification } : {}),
  };
  return {
    filters: { ...kept, ...(q ? { q } : {}), cols: keys },
    applied: [
      { label: "الأعضاء", value: LIST_STATUS_LABELS[status] },
      unitApplied(unit),
      // No group to choose from (a unit with no groups, or none the reader sees): the line says nothing about groups.
      ...(groups.length > 0 ? [{ label: "المجموعة", value: chosenGroup?.name ?? "كلّ المجموعات" }] : []),
      { label: "حالة الملفّ", value: verification ? REGISTRY_STATUS_LABELS[verification] : "كلّ الحالات" },
      ...(q ? [{ label: "البحث", value: q }] : []),
    ],
    options: {
      units: units.visible.map(unitOption),
      groups: groups.map((g) => ({ id: g.id, title: g.name })),
      seeFormer,
      columns: catalogue.map((g) => ({
        key: g.key,
        label: g.label,
        columns: g.columns.map((c) => ({ key: c.key, label: c.label, cls: c.cls, chosen: wanted.has(c.key) })),
      })),
    },
    tables: [
      {
        title: "قائمة الأعضاء",
        columns: [...FIXED_COLUMNS, ...columns.map((c) => ({ label: c.label, kind: c.kind }))],
        rows: list.rows,
        memberIds: list.memberIds,
        empty: "لا يوجد أعضاء مطابقون.",
      },
    ],
    notes: [
      "يظهر في القائمة من تشملهم أدوارك اليوم، بالتصفية المختارة، مرتّبين بالاسم.",
      "الأعمدة الشخصية والمقيّدة تظهر لمن يحقّ له قراءتها، ولا تُنزَّل إلّا لمن يملك صلاحية تصدير بيانات الأعضاء. لا تظهر البيانات الصحية في أيّ قائمة.",
      "خانة فارغة: لا قيمة في الملفّ، أو حقل لا يُسأل عنه هذا العضو بحسب شروطه. «غير معروف» و«لا ينطبق» كما سُجّلا في الملفّ.",
      ...(list.withheld ? [`«${WITHHELD}»: خانة لا يحقّ لك قراءتها لهذا العضو.`] : []),
      ...(wanted.has("list.age") ? ["العمر بالسنوات الكاملة اليوم."] : []),
      ...(dropped ? [`أُهمل ${dropped} من الأعمدة المطلوبة: لم تعد في الملفّ، أو لا يحقّ لك اختيارها.`] : []),
      ...(personal && !exportScope && anyExport
        ? ["لا يُنزَّل ملفّ فيه أعمدة شخصية أو مقيّدة إلّا لمن يملك صلاحية تصدير بيانات الأعضاء: أزيلوا هذه الأعمدة لتنزيل القائمة."]
        : []),
    ],
    canExport: exportScope !== null,
    audit: { filters: { ...(kept as Record<string, string>), ...(q ? { q: "(بحث)" } : {}) }, columns: keys },
    info: [["الأعمدة", [...FIXED_COLUMNS.map((c) => c.label), ...columns.map((c) => c.label)].join("، ")]],
    personal,
  };
}

// ======================================================== B3 moving up

async function movingUpReport(ctx: Ctx): Promise<Body> {
  if (ctx.forExport && !exportsMembers(ctx.grants)) fail("FORBIDDEN");
  const where = scopeOrRefuse(ctx);
  const units = await loadUnits(ctx);
  const unit = chosenUnit(ctx, units.visible);
  const day = parseIsoDay(ctx.filters.date) ?? nextScoutingYearStart(ctx.today);
  const unitIds = unit ? [unit.id] : units.visible.map((u) => u.id);
  const [stages, members] = await Promise.all([
    activeStages(ctx.db),
    ctx.db.member.findMany({
      where: { AND: [where, { membershipStatus: { not: "ENDED" } }, { unitMemberships: { some: { endDate: null, unitId: { in: unitIds } } } }] },
      select: {
        id: true,
        fullName: true,
        memberCode: true,
        dateOfBirth: true,
        unitMemberships: { where: { endDate: null }, select: { unitId: true } },
        assignments: {
          where: { startDate: { lte: ctx.today }, OR: [{ endDate: null }, { endDate: { gt: ctx.today } }] },
          select: { position: { select: { titleAr: true, titles: { select: { stageId: true, titleAr: true } } } } },
        },
      },
      orderBy: [{ fullName: "asc" }],
    }),
  ]);

  const out: { unit: Unit; row: Cell[]; id: string; above: boolean }[] = [];
  const unknown: { unit: Unit; row: Cell[]; id: string }[] = [];
  const unitsWithoutAges = new Set<Unit>();
  for (const m of members) {
    const u = units.byId.get(m.unitMemberships[0]?.unitId ?? "");
    if (!u || !unitIds.includes(u.id)) continue;
    const stage = u.stage;
    if (!stage || (stage.fromAge === null && stage.untilAge === null)) {
      unitsWithoutAges.add(u);
      continue;
    }
    if (!m.dateOfBirth) {
      unknown.push({ unit: u, id: m.id, row: [m.fullName, m.memberCode, u.title] });
      continue;
    }
    const age = ageOn(m.dateOfBirth, day);
    if (inStage(stage, age)) continue;
    const above = stage.untilAge !== null && age >= stage.untilAge;
    const suits = stageForAge(stages, age);
    const tasks = m.assignments.map((a) => positionTitle(a.position, u)).join("، ");
    out.push({
      unit: u,
      id: m.id,
      above,
      row: [m.fullName, m.memberCode, u.title, stageText(stage), age, suits ? stageText(suits) : "—", above ? "تجاوز أعمار مرحلته" : "دون أعمار مرحلته", tasks || null],
    });
  }
  const order = new Map(units.all.map((u, i) => [u.id, i]));
  out.sort((a, b) => order.get(a.unit.id)! - order.get(b.unit.id)! || Number(b.above) - Number(a.above));
  unknown.sort((a, b) => order.get(a.unit.id)! - order.get(b.unit.id)!);

  return {
    filters: { date: isoDay(day), ...(unit ? { unit: unit.id } : {}) },
    applied: [{ label: "العمر في", value: isoDay(day) }, unitApplied(unit)],
    options: { units: units.visible.map(unitOption) },
    tables: [
      {
        title: "خارج أعمار مرحلتهم",
        columns: [
          { label: "العضو" },
          { label: "رقم العضو" },
          { label: "الوحدة" },
          { label: "مرحلة الوحدة" },
          { label: "العمر", kind: "number" },
          { label: "مرحلة عمره" },
          { label: "الملاحظة" },
          { label: "مهمّته" },
        ],
        rows: out.map((o) => o.row),
        memberIds: out.map((o) => o.id),
        empty: "كلّ الأعضاء في أعمار مراحلهم في ذلك التاريخ.",
      },
      {
        title: "لا يُعرف عمرهم",
        description: "لا تاريخ ميلاد في ملفّهم.",
        columns: [{ label: "العضو" }, { label: "رقم العضو" }, { label: "الوحدة" }],
        rows: unknown.map((o) => o.row),
        memberIds: unknown.map((o) => o.id),
        empty: "لا أحد.",
      },
    ],
    notes: [
      `العمر بالسنوات الكاملة في ${isoDay(day)}${ctx.filters.date ? "" : "، أوّل السنة الكشفية القادمة"}. لا يُعرض تاريخ الميلاد، ولا ينقل النظام أحدًا: القرار للقادة.`,
      "يظهر القادة المسجّلون في الوحدات مع مهمّتهم، ليُستثنوا.",
      ...(unitsWithoutAges.size
        ? [`لا يُحسب أعضاء هذه الوحدات، فليس لمرحلتها أعمار أو ليست مربوطة بمرحلة: ${[...unitsWithoutAges].map((u) => u.title).join("، ")}.`]
        : []),
      SCOPE_NOTE,
    ],
    canExport: exportsMembers(ctx.grants),
  };
}

// ==================================================== B4 files to complete

const FILE_STATUSES: RegistryStatus[] = ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "VERIFIED"];

async function filesReport(ctx: Ctx): Promise<Body> {
  if (ctx.forExport && !exportsMembers(ctx.grants)) fail("FORBIDDEN");
  const where = scopeOrRefuse(ctx);
  const units = await loadUnits(ctx);
  const unit = chosenUnit(ctx, units.visible);
  const [members, config] = await Promise.all([
    ctx.db.member.findMany({
      where: {
        AND: [
          where,
          { membershipStatus: { not: "ENDED" } },
          { registryStatus: { not: "ARCHIVED" } },
          ...(unit ? [{ unitMemberships: { some: { endDate: null, unitId: unit.id } } }] : []),
        ],
      },
      select: {
        id: true,
        fullName: true,
        memberCode: true,
        registryStatus: true,
        unitMemberships: { where: { endDate: null }, select: { unitId: true } },
        groupMemberships: { where: { endDate: null }, select: { groupId: true } },
      },
      orderBy: [{ fullName: "asc" }],
    }),
    loadConfig(ctx.db, "published"),
  ]);
  const open = members.filter((m) => m.registryStatus === "PENDING_REVIEW" || m.registryStatus === "CHANGES_REQUESTED");
  const ids = open.map((m) => m.id);
  // The sections each file's verification covers: those asked of its member (13c).
  const who = hasCategories(config) ? await memberCategories(ctx.db, ids) : null;
  const sectionsOf = (memberId: string) => reviewedSections(who ? forMember(config, who.get(memberId)!) : config);
  const [states, reviews] = await Promise.all([
    ids.length ? ctx.db.sectionState.findMany({ where: { memberId: { in: ids } } }) : [],
    ids.length ? ctx.db.sectionReview.findMany({ where: { memberId: { in: ids } }, orderBy: [{ reviewedAt: "desc" }, { id: "desc" }] }) : [],
  ]);

  const unitOf = (m: (typeof members)[number]) => m.unitMemberships[0]?.unitId ?? null;
  const order = new Map(units.all.map((u, i) => [u.id, i]));
  const rank = (id: string | null) => (id === null ? units.all.length : order.get(id)!);
  const lines = members
    .filter((m) => m.registryStatus !== "VERIFIED")
    .sort((a, b) => rank(unitOf(a)) - rank(unitOf(b)))
    .map((m) => {
      const unitId = unitOf(m);
      let changes = "";
      let pending = "";
      if (m.registryStatus === "DRAFT") {
        pending = "لم يُرسَل الملفّ للتحقّق بعد";
      } else {
        // The sections the reader would see on the member's verification page.
        const target: ResolvedTarget = { kind: "member", ended: false, unitId, groupIds: m.groupMemberships.map((g) => g.groupId), formerUnitIds: [] };
        const seen = sectionsOf(m.id).filter((s) =>
          sectionShown(s.key, {
            G: true,
            P: evaluate(ctx.grants, "members.personal.read", target),
            H: evaluate(ctx.grants, "members.health.read", target),
          }),
        );
        const views = sectionViewsOf(
          seen.map((s) => s.key),
          states.filter((s) => s.memberId === m.id),
          reviews.filter((r) => r.memberId === m.id),
        );
        changes = seen.filter((s) => views[s.key].status === "CHANGES_REQUESTED").map((s) => s.labelAr).join("، ");
        pending = seen.filter((s) => views[s.key].status === "PENDING").map((s) => s.labelAr).join("، ");
      }
      return {
        id: m.id,
        row: [m.fullName, m.memberCode, unitId ? (units.byId.get(unitId)?.title ?? "—") : TROOP_LEVEL, REGISTRY_STATUS_LABELS[m.registryStatus], changes || null, pending || null],
      };
    });

  const byUnit = new Map<string | null, Record<string, number>>();
  const empty = () => Object.fromEntries(FILE_STATUSES.map((s) => [s, 0]));
  for (const m of members) bump(byUnit, unitOf(m), m.registryStatus, empty);
  const all = [...byUnit.values()];
  const figures = (c: Record<string, number> | undefined) => {
    const values = FILE_STATUSES.map((s) => c?.[s] ?? 0);
    return [...values, values.reduce((a, b) => a + b, 0)];
  };

  return {
    filters: unit ? { unit: unit.id } : {},
    applied: [unitApplied(unit)],
    options: { units: units.visible.map(unitOption) },
    tables: [
      {
        title: "الملفّات غير الموثّقة",
        columns: [
          { label: "العضو" },
          { label: "رقم العضو" },
          { label: "الوحدة" },
          { label: "حالة الملفّ" },
          { label: "أقسام مطلوب تعديلها" },
          { label: "أقسام بانتظار التحقّق" },
        ],
        rows: lines.map((l) => l.row),
        memberIds: lines.map((l) => l.id),
        empty: "كلّ الملفّات موثّقة.",
      },
      {
        title: "حسب الوحدة",
        columns: [{ label: "الوحدة" }, ...FILE_STATUSES.map((s) => ({ label: REGISTRY_STATUS_LABELS[s], kind: "number" as const })), { label: "المجموع", kind: "number" }],
        rows: unitLines(units, byUnit, (u) => (unit ? u.id === unit.id : u.whole)).map((l) => [l.unit?.title ?? TROOP_LEVEL, ...figures(l.counts)]),
        total: ["المجموع", ...figures(FILE_STATUSES.reduce((o, s) => ({ ...o, [s]: sum(all, s) }), {} as Record<string, number>))],
        empty: "لا وحدات يشملها دورك.",
      },
    ],
    notes: [
      "الأعضاء الحاليون. لا تظهر الأقسام التي لا يطّلع عليها دورك، كالقسم الصحي لمن لا يقرأ البيانات الصحية.",
      SCOPE_NOTE,
    ],
    canExport: exportsMembers(ctx.grants),
  };
}

// ============================================================ C4 positions

async function positionsReport(ctx: Ctx): Promise<Body> {
  if (ctx.forExport && !exportsMembers(ctx.grants)) fail("FORBIDDEN");
  const where = scopeOrRefuse(ctx);
  const units = await loadUnits(ctx);
  const unit = chosenUnit(ctx, units.visible);
  const today = ctx.today;
  const current = { startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gt: today } }] };
  const troopWide = !unit && VIEW.every((p) => holdsAt(ctx.grants, p, ORGANIZATION));
  const vacancyUnits = (unit ? [unit] : units.visible).filter((u) => u.whole);
  const [assignments, positions, held] = await Promise.all([
    ctx.db.officialAssignment.findMany({
      where: { ...current, member: where },
      select: {
        level: true,
        startDate: true,
        member: { select: { id: true, fullName: true, memberCode: true } },
        position: { select: { titleAr: true, order: true, unitId: true, titles: { select: { stageId: true, titleAr: true } } } },
        unitMembership: { select: { unitId: true } },
        groupMembership: { select: { unitId: true, group: { select: { name: true } } } },
      },
    }),
    // A council has as many members as the troop wants: never a vacancy.
    ctx.db.position.findMany({
      where: { isActive: true, level: { in: ["TROOP", "UNIT"] }, key: { notIn: ["troop_council_member", "unit_council_member"] } },
      select: { id: true, titleAr: true, level: true, unitId: true, order: true, titles: { select: { stageId: true, titleAr: true } } },
      orderBy: [{ order: "asc" }, { titleAr: "asc" }],
    }),
    // Whether a position has a holder (anyone's, counted without a name).
    ctx.db.officialAssignment.findMany({
      where: { ...current, position: { isActive: true, level: { in: ["TROOP", "UNIT"] } } },
      select: { positionId: true, unitMembership: { select: { unitId: true } }, position: { select: { unitId: true } } },
    }),
  ]);

  const order = new Map(units.all.map((u, i) => [u.id, i]));
  const levelRank = { TROOP: 0, UNIT: 1, GROUP: 2 } as const;
  const rows = assignments
    .map((a) => {
      const unitId = a.groupMembership?.unitId ?? a.unitMembership?.unitId ?? a.position.unitId ?? null;
      const u = unitId ? (units.byId.get(unitId) ?? null) : null;
      return { a, u };
    })
    .filter(({ a, u }) => (unit ? u?.id === unit.id : true) && (a.level !== "TROOP" || !unit))
    .sort(
      (x, y) =>
        levelRank[x.a.level] - levelRank[y.a.level] ||
        (x.u ? order.get(x.u.id)! : -1) - (y.u ? order.get(y.u.id)! : -1) ||
        x.a.position.order - y.a.position.order ||
        x.a.member.fullName.localeCompare(y.a.member.fullName, "ar"),
    );

  const vacant: Cell[][] = [];
  if (troopWide) {
    for (const p of positions.filter((p) => p.level === "TROOP")) {
      if (!held.some((h) => h.positionId === p.id)) vacant.push([POSITION_LEVEL_LABELS.TROOP, "—", p.titleAr]);
    }
  }
  for (const u of vacancyUnits) {
    for (const p of positions.filter((p) => p.level === "UNIT" && (p.unitId === null || p.unitId === u.id))) {
      const filled = held.some((h) => h.positionId === p.id && (h.unitMembership?.unitId ?? h.position.unitId) === u.id);
      if (!filled) vacant.push([POSITION_LEVEL_LABELS.UNIT, u.title, positionTitle(p, u)]);
    }
  }

  return {
    filters: unit ? { unit: unit.id } : {},
    applied: [{ label: "اليوم", value: isoDay(today) }, unitApplied(unit)],
    options: { units: units.visible.map(unitOption) },
    tables: [
      {
        title: "من يتولّى المهامّ",
        columns: [{ label: "المستوى" }, { label: "الوحدة" }, { label: "المجموعة" }, { label: "المهمّة" }, { label: "العضو" }, { label: "رقم العضو" }, { label: "منذ", kind: "date" }],
        rows: rows.map(({ a, u }) => [
          POSITION_LEVEL_LABELS[a.level],
          u?.title ?? "—",
          a.groupMembership?.group.name ?? null,
          positionTitle(a.position, u),
          a.member.fullName,
          a.member.memberCode,
          a.startDate,
        ]),
        memberIds: rows.map(({ a }) => a.member.id),
        empty: "لا أحد يتولّى مهمّة.",
      },
      {
        title: "مهامّ لا يتولّاها أحد",
        description: "مهامّ الفوج ومهامّ كلّ وحدة المعرَّفة في «المهامّ والمراحل». لا يعني ذلك أنّ كلّ مهمّة لازمة.",
        columns: [{ label: "المستوى" }, { label: "الوحدة" }, { label: "المهمّة" }],
        rows: vacant,
        empty: "لا مهمّة شاغرة.",
      },
    ],
    notes: [
      "المهامّ في اليوم. مهامّ المجموعات لا تُعدّ في المهامّ الشاغرة، ومهامّ الفوج الشاغرة تظهر لمن يشمل دوره الفوج كلّه.",
      SCOPE_NOTE,
    ],
    canExport: exportsMembers(ctx.grants),
  };
}

// ============================================================= D1 attendance

const STATUS_COLUMNS = [
  { label: "حاضر", kind: "number" as const },
  { label: "متأخّر", kind: "number" as const },
  { label: "غائب", kind: "number" as const },
  { label: "بعذر", kind: "number" as const },
];
const RATE_COLUMNS = [
  { label: "نسبة الحضور دون الأعذار", kind: "percent" as const },
  { label: "نسبة الحضور والعذر غياب", kind: "percent" as const },
];

async function attendanceReport(ctx: Ctx): Promise<Body> {
  const s = await getAttendanceSummaryScreen(ctx.actor, { unitId: ctx.filters.unit, from: ctx.filters.from, to: ctx.filters.to });
  // A unit's table downloads with reports.export for that unit; the troop's overview with it for the troop.
  const canExport = s.unit ? evaluate(ctx.grants, "reports.export", unitTarget(s.unit.id)) : holdsAt(ctx.grants, "reports.export", ORGANIZATION);
  if (ctx.forExport && !canExport) fail("FORBIDDEN");
  const counts = (c: { PRESENT: number; LATE: number; ABSENT: number; EXCUSED: number }) => [c.PRESENT, c.LATE, c.ABSENT, c.EXCUSED];
  const rates = (r: { withoutExcused: number | null; withExcused: number | null }) => [percent(r.withoutExcused), percent(r.withExcused)];
  const unit = s.unit;
  const tables: ReportTable[] = unit
    ? [
        {
          title: unit.title,
          description: "من سُجّل له حضور تحت هذه الوحدة في الفترة، وأعضاؤها الحاليون ولو لم يُسجَّل لهم شيء.",
          columns: [{ label: "العضو" }, { label: "رقم العضو" }, { label: "المجموعة" }, { label: "في الوحدة اليوم" }, ...STATUS_COLUMNS, ...RATE_COLUMNS],
          rows: unit.lines.map((l) => [l.fullName, l.memberCode, l.groups.join("، ") || null, l.inUnit ? "نعم" : "لم يعد في الوحدة", ...counts(l.counts), ...rates(l.rates)]),
          total: ["المجموع", null, null, null, ...counts(unit.counts), ...rates(unit.rates)],
          memberIds: unit.lines.map((l) => (l.open ? l.id : null)),
          empty: "لا أعضاء ولا حضور في هذه الفترة.",
        },
        {
          title: "غياب متكرّر",
          description: unit.repeated.enough
            ? `من غاب دون عذر عن آخر 3 اجتماعات أسبوعية للوحدة سُجّل فيها الحضور: ${unit.repeated.meetings.map(isoDay).join("، ")}.`
            : "لم يُسجَّل الحضور بعد في 3 اجتماعات أسبوعية لهذه الوحدة.",
          columns: [{ label: "العضو" }, { label: "رقم العضو" }],
          rows: unit.repeated.members.map((m) => [m.fullName, m.memberCode]),
          memberIds: unit.repeated.members.map((m) => (m.open ? m.id : null)),
          empty: "لا أحد.",
        },
      ]
    : [
        {
          title: "الوحدات",
          columns: [{ label: "الوحدة" }, { label: "الأعضاء", kind: "number" }, ...STATUS_COLUMNS, ...RATE_COLUMNS, { label: "غياب متكرّر", kind: "number" }],
          rows: (s.overview ?? []).map((u) => [u.title, u.members, ...counts(u.counts), ...rates(u.rates), u.repeated]),
          total: s.total ? ["المجموع", null, ...counts(s.total.counts), ...rates(s.total.rates), null] : undefined,
          empty: "لا وحدات يشملها دورك.",
        },
      ];
  return {
    filters: { from: isoDay(s.period.from), to: isoDay(s.period.to), ...(unit ? { unit: unit.id } : {}) },
    applied: [{ label: "الفترة", value: `${isoDay(s.period.from)} – ${isoDay(s.period.to)}` }, { label: "الوحدة", value: unit ? unit.title : "كلّ الوحدات" }],
    options: { units: s.units.map((u) => ({ id: u.id, title: u.title })) },
    tables,
    notes: [
      "«دون الأعذار»: الحاضرون والمتأخّرون من كلّ من سُجّل حضوره أو غيابه، ولا يُحسب من غاب بعذر. «والعذر غياب»: من كلّ الأيّام المسجّلة. النسب بالمئة.",
      "تُحسب الأرقام ممّا يشمله دورك من سجلّات الحضور، كما في «ملخّص الحضور».",
    ],
    canExport,
  };
}

// ========================================================= E1 applications

const OPEN_STEPS = new Set(["NEW", "IN_PROGRESS", "WAITING"]);
const CLOSED_STEPS = new Set(["DECLINED", "WITHDRAWN", "DISCARDED"]);

async function applicationsReport(ctx: Ctx): Promise<Body> {
  const atTroop = (p: "reports.view" | "applications.read" | "reports.export") => holdsAt(ctx.grants, p, ORGANIZATION);
  if (!atTroop("reports.view") || !atTroop("applications.read")) fail("FORBIDDEN");
  const canExport = atTroop("reports.export");
  if (ctx.forExport && !canExport) fail("FORBIDDEN");
  const period = periodOf(ctx.filters, ctx.today);
  const [stages, rows] = await Promise.all([
    activeStages(ctx.db),
    // Received on a Beirut day of the period (a day around it read, then each moment's day compared).
    ctx.db.joinApplication.findMany({
      where: { submission: { receivedAt: { gte: addDays(period.from, -1), lt: addDays(period.to, 2) } } },
      select: {
        status: true,
        gender: true,
        dateOfBirth: true,
        erasedAt: true,
        feePaidOn: true,
        submissionId: true,
        submission: { select: { receivedAt: true, heardFrom: true, erasedAt: true } },
      },
    }),
  ]);
  const apps = rows
    .map((r) => ({ ...r, day: beirutDayOf(r.submission.receivedAt) }))
    .filter((r) => r.day.getTime() >= period.from.getTime() && r.day.getTime() <= period.to.getTime());

  const statusCounts = new Map<string, number>();
  for (const a of apps) statusCounts.set(a.status, (statusCounts.get(a.status) ?? 0) + 1);
  const forms = new Map<string, (typeof apps)[number]["submission"]>();
  for (const a of apps) forms.set(a.submissionId, a.submission);
  const summary: Cell[][] = [
    ["الطلبات المستلمة", apps.length],
    ["الاستمارات (عائلة قد تقدّم أكثر من طلب في استمارة)", forms.size],
    ...(Object.keys(JOIN_STATUS_LABELS) as (keyof typeof JOIN_STATUS_LABELS)[]).map((s) => [`في مرحلة «${JOIN_STATUS_LABELS[s]}»`, statusCounts.get(s) ?? 0]),
    ["مقبولة لم يُسجَّل دفع اشتراكها", apps.filter((a) => a.status === "ACCEPTED" && a.feePaidOn === null).length],
    ["حُذفت بياناتها", apps.filter((a) => a.erasedAt !== null).length],
  ];

  const months = new Map<string, { all: number; accepted: number; open: number; closed: number }>();
  for (const a of apps) {
    const m = months.get(monthOf(a.day)) ?? { all: 0, accepted: 0, open: 0, closed: 0 };
    m.all += 1;
    if (a.status === "ACCEPTED") m.accepted += 1;
    if (OPEN_STEPS.has(a.status)) m.open += 1;
    if (CLOSED_STEPS.has(a.status)) m.closed += 1;
    months.set(monthOf(a.day), m);
  }
  const monthRows = [...months].sort(([a], [b]) => a.localeCompare(b));

  const byStage = new Map<string, { MALE: number; FEMALE: number }>();
  const stageKey = (a: (typeof apps)[number]) => {
    if (!a.dateOfBirth) return "erased";
    return stageForAge(stages, ageOn(a.dateOfBirth, a.day))?.id ?? "outside";
  };
  for (const a of apps) {
    const k = stageKey(a);
    const c = byStage.get(k) ?? { MALE: 0, FEMALE: 0 };
    c[a.gender] += 1;
    byStage.set(k, c);
  }
  const stageRows: Cell[][] = [
    ...stages.map((s) => ({ label: stageText(s), c: byStage.get(s.id) })),
    ...(byStage.has("outside") ? [{ label: "خارج أعمار المراحل", c: byStage.get("outside") }] : []),
    ...(byStage.has("erased") ? [{ label: "غير معروف (حُذفت البيانات)", c: byStage.get("erased") }] : []),
  ].map(({ label, c }) => [label, c?.MALE ?? 0, c?.FEMALE ?? 0, (c?.MALE ?? 0) + (c?.FEMALE ?? 0)]);

  const heard = new Map<string, number>();
  for (const f of forms.values()) {
    const key = f.erasedAt ? "(حُذفت البيانات)" : heardKey(f.heardFrom) || "لم يُذكر";
    heard.set(key, (heard.get(key) ?? 0) + 1);
  }
  const heardRows = [...heard].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"));
  const monthLines: Cell[][] = monthRows.map(([month, m]) => [month, m.all, m.accepted, m.open, m.closed]);

  return {
    filters: period.year !== null ? { year: String(period.year) } : { from: isoDay(period.from), to: isoDay(period.to) },
    applied: [periodApplied(period)],
    options: { years: yearOptions(ctx.today) },
    tables: [
      {
        title: "ملخّص",
        columns: [{ label: "البند" }, { label: "العدد", kind: "number" }],
        rows: summary,
        empty: "لا طلبات.",
      },
      {
        title: "حسب الشهر",
        columns: [
          { label: "الشهر" },
          { label: "الطلبات", kind: "number" },
          { label: "مقبولة", kind: "number" },
          { label: "قيد المعالجة", kind: "number" },
          { label: "لم تُقبل", kind: "number" },
        ],
        rows: monthLines,
        total: monthLines.length ? totalsRow(monthLines, 1) : undefined,
        empty: "لا طلبات في هذه الفترة.",
      },
      {
        title: "حسب المرحلة",
        description: "مرحلة العمر يوم استلام الطلب.",
        columns: [{ label: "المرحلة" }, { label: "ذكور", kind: "number" }, { label: "إناث", kind: "number" }, { label: "المجموع", kind: "number" }],
        rows: stageRows,
        total: apps.length ? totalsRow(stageRows, 1) : undefined,
        empty: "لا مراحل.",
      },
      {
        title: "كيف عرفتم بالفوج",
        description: "جواب كلّ استمارة كما كُتب، وتُجمع الأجوبة المتطابقة.",
        columns: [{ label: "الجواب" }, { label: "الاستمارات", kind: "number" }],
        rows: heardRows.map(([answer, n]) => [answer, n]),
        empty: "لا استمارات في هذه الفترة.",
      },
    ],
    notes: [
      "تُحسب الطلبات بيوم استلامها. «قيد المعالجة»: جديد، قيد المتابعة، قائمة الانتظار. «لم تُقبل»: معتذَر عنه، انسحب، مُستبعَد.",
      "الطلبات التي حُذفت بياناتها تُعدّ دون أيّ بيان شخصي.",
    ],
    canExport,
  };
}

// ===================================================================== entry

const BUILDERS: Record<ReportKey, (ctx: Ctx) => Promise<Body>> = {
  members: membersReport,
  troop: troopReport,
  movement: movementReport,
  "moving-up": movingUpReport,
  files: filesReport,
  positions: positionsReport,
  attendance: attendanceReport,
  applications: applicationsReport,
};

/** The reports the reader may open. */
async function offered(db: Tx, grants: Grants): Promise<ReportKey[]> {
  const viewer = grants.grants.some((g) => roleGrants(g, "reports.view"));
  if (!viewer) return [];
  const members = memberScope(grants, false) !== null;
  const attendance = (await activityScopes(db, grants)) !== null;
  const applications = holdsAt(grants, "reports.view", ORGANIZATION) && holdsAt(grants, "applications.read", ORGANIZATION);
  return (Object.keys(REPORTS) as ReportKey[]).filter((k) => (k === "attendance" ? attendance : k === "applications" ? applications : members));
}

/** «التقارير»: the reports the reader may open, by group. FORBIDDEN without reports.view. */
export async function getReportsIndex(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!grants.grants.some((g) => roleGrants(g, "reports.view"))) fail("FORBIDDEN");
    const keys = await offered(db, grants);
    const groups: { key: string; label: string; reports: { key: string; title: string; summary: string; href: string }[] }[] = REPORT_GROUPS.map((g) => ({
      ...g,
      reports: keys
        .filter((k) => REPORTS[k].group === g.key)
        .map((k) => ({ key: k, title: REPORTS[k].title, summary: REPORTS[k].summary, href: `/admin/reports/${k}` })),
    })).filter((g) => g.reports.length > 0);
    // F1 (10c) is not a report here: it opens from its activity, on the screen and printed only, never downloaded.
    if (grants.grants.some((g) => roleGrants(g, "members.health.read")) && (await activityScopes(db, grants))) {
      groups.push({
        key: "health",
        label: "الصحّة",
        reports: [
          {
            key: "health-sheet",
            title: "الورقة الصحية لنشاط",
            summary: "تُفتح من صفحة النشاط: لكلّ عضو متوقَّع فيه فئة الدم والأمراض والأدوية والحساسية والنظّارات وجهات الاتصال في الطوارئ. تُعرض وتُطبع فقط، ويُسجَّل كلّ فتح لها.",
            href: "/admin/scouting-activities",
          },
        ],
      });
    }
    return groups;
  });
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** The filters from the address, checked; a wrong one is refused with its name. */
export function parseReportFilters(input: Record<string, unknown>): ReportFilters {
  const out: ReportFilters = {};
  const bad: string[] = [];
  for (const k of ["date", "from", "to"] as const) {
    const v = text(input[k]);
    if (v === undefined) continue;
    if (parseIsoDay(v)) out[k] = v;
    else bad.push(k);
  }
  const year = text(input.year);
  if (year !== undefined) {
    if (/^\d{4}$/.test(year) && Number(year) >= 1950 && Number(year) <= 2100) out.year = year;
    else bad.push("year");
  }
  for (const k of ["unit", "group"] as const) {
    const v = text(input[k]);
    if (v === undefined) continue;
    if (v.length <= 64) out[k] = v;
    else bad.push(k);
  }
  const status = text(input.status);
  if (status !== undefined) {
    if (status === "current" || status === "former" || status === "all") out.status = status;
    else bad.push("status");
  }
  const verification = text(input.verification);
  if (verification !== undefined) {
    if ((FILE_STATUSES as string[]).includes(verification)) out.verification = verification;
    else bad.push("verification");
  }
  const q = text(input.q);
  if (q !== undefined) {
    if (q.length <= 100) out.q = q;
    else bad.push("q");
  }
  // Columns: `cols` (a download's address, comma-separated) and `c` (the form's boxes, repeated).
  if (input.cols !== undefined || input.c !== undefined) {
    const listed = [
      ...(typeof input.cols === "string" ? input.cols.split(",") : []),
      ...(Array.isArray(input.c) ? input.c : typeof input.c === "string" ? [input.c] : []),
    ];
    const keys = [...new Set(listed.map((k) => (typeof k === "string" ? k.trim() : "\u0000")).filter(Boolean))];
    if (keys.length > MAX_COLUMNS || keys.some((k) => !COLUMN_KEY.test(k))) bad.push("cols");
    else out.cols = keys.join(",");
  }
  if (bad.length) fail("INVALID_INPUT", { fields: bad });
  return out;
}

/** A column's key: a field's (`section.name`) or the list's own (`list.name`). */
const COLUMN_KEY = /^[a-z]+\.[A-Za-z0-9_]{1,61}$/;

async function build(db: Tx, actor: Actor, key: string, input: Record<string, unknown>, forExport: boolean): Promise<ReportResult> {
  if (!isReportKey(key)) fail("REPORT_NOT_FOUND");
  const filters = parseReportFilters(input);
  const grants = await actorGrants(db, actor);
  if (!(await offered(db, grants)).includes(key)) fail("FORBIDDEN");
  const body = await BUILDERS[key]({ db, actor, grants, today: beirutToday(), filters, forExport });
  const { title, summary, group } = REPORTS[key];
  return { key, title, summary, group, ...body };
}

/** One report on the screen, in the reader's scope. */
export async function runReport(actor: Actor, key: string, input: Record<string, unknown> = {}): Promise<ReportResult> {
  return read((db) => build(db, actor, key, input, false));
}

export type ReportFile = { filename: string; contentType: string; body: Buffer };

const sheetHeader = (columns: ReportColumn[]) => columns.map((c) => (c.kind === "percent" ? `${c.label} (%)` : c.label));
const allRows = (t: ReportTable) => (t.total ? [...t.rows, t.total] : t.rows);

/**
 * A report as a file, made now and never kept: an Excel workbook with every
 * table and a «معلومات» sheet (the report, its filters, when and by whom),
 * or one table as CSV (`table`, from 0). Needs reports.export over the
 * report's rows; logged as `report.export` with the filters and the number
 * of rows, never a value. The log is written before the file is returned:
 * if it can't be, there is no file.
 */
export async function exportReport(
  actor: Actor,
  key: string,
  input: Record<string, unknown>,
  format: "xlsx" | "csv",
  table = 0,
): Promise<ReportFile> {
  const report = await read((db) => build(db, actor, key, input, true));
  const day = isoDay(beirutToday());
  let file: ReportFile;
  let rows: number;
  if (format === "csv") {
    const t = report.tables[table];
    if (!Number.isInteger(table) || !t) fail("INVALID_INPUT", { fields: ["table"] });
    rows = t.rows.length;
    file = {
      filename: `report-${report.key}${report.tables.length > 1 ? `-${table + 1}` : ""}-${day}.csv`,
      contentType: "text/csv; charset=utf-8",
      body: toCsv(sheetHeader(t.columns), allRows(t)),
    };
  } else {
    rows = report.tables.reduce((n, t) => n + t.rows.length, 0);
    const user = await read((db) => db.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } }));
    const made = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Beirut",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date());
    const info: Cell[][] = [
      ["التقرير", report.title],
      ...report.applied.map((a) => [a.label, a.value]),
      ["أُعِدّ في", `${made.replace(",", "")} (بتوقيت بيروت)`],
      ["أعدّه", user?.displayName ?? ""],
      ...(report.info ?? []),
      ...report.tables.map((t) => [`عدد الصفوف: ${t.title}`, t.rows.length]),
      ...report.notes.map((n) => ["ملاحظة", n]),
      ["تنبيه", report.personal ? "يحتوي بيانات شخصية: لا تشاركه خارج الفوج." : "للاستعمال داخل الفوج."],
    ];
    const sheets: Sheet[] = [
      ...report.tables.map((t) => ({ name: t.title, header: sheetHeader(t.columns), rows: allRows(t), rtl: true })),
      { name: "معلومات", header: ["البند", "القيمة"], rows: info, rtl: true },
    ];
    file = {
      filename: `report-${report.key}-${day}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: toXlsx(sheets),
    };
  }
  await inTransaction((tx) =>
    auditTx(tx, actor, "report.export", { resource: "report", id: report.key }, {
      format,
      table: format === "csv" ? table : null,
      rows,
      filters: JSON.stringify(report.audit?.filters ?? report.filters),
      columns: report.audit?.columns,
    }),
  );
  return file;
}
