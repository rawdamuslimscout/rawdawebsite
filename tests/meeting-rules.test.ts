import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, bodyTitle, followUpState, hijriDate, invitationText, longDate, minutesNumber, splitLines, weekdayOf } from "@/modules/registry/meeting-rules";
import { approvesMeetings, keepsMeetings, readsMeetings, seesContent } from "@/modules/registry/meetings";
import type { Grants, ScopeRef } from "@/modules/access";

// The councils' minutes (increment 12b2, D119): the parts with no database.

const date = (iso: string) => new Date(`${iso}T00:00:00Z`);

test("the minutes' number, and the body's name", () => {
  assert.equal(minutesNumber({ number: 5, year: 2026 }), "5/2026");
  assert.equal(minutesNumber({ number: null, year: 2026 }), null);
  assert.equal(bodyTitle({ level: "TROOP", title: "الفوج", stage: null }), "مجلس الفوج");
  assert.equal(bodyTitle({ level: "UNIT", title: "فرقة عمر", stage: "scouts" }), "مجلس فرقة عمر");
  assert.equal(bodyTitle({ level: "UNIT", title: "وحدة بلا مرحلة", stage: null }), "مجلس وحدة بلا مرحلة");
  // The cubs' units' is «مجلس الصخرة», and a group is its own council (the user, 2026-12-17; D120).
  assert.equal(bodyTitle({ level: "UNIT", title: "قطيع النمر", stage: "cubs" }), "مجلس الصخرة (قطيع النمر)");
  assert.equal(bodyTitle({ level: "GROUP", title: "طليعة النسر (فرقة عمر)", stage: null }), "طليعة النسر (فرقة عمر)");
});

test("one line each, without the marks people put before them", () => {
  assert.deepEqual(splitLines("- المخيم الربيعي\r\n\r\n  2. الموازنة  \n• اللباس\n3) النقل"), ["المخيم الربيعي", "الموازنة", "اللباس", "النقل"]);
  // A number that belongs to the sentence stays.
  assert.deepEqual(splitLines("2026 سنة المخيم\n12 عضوًا يسافرون\n10:30 موعد الانطلاق\n-5 درجات"), ["2026 سنة المخيم", "12 عضوًا يسافرون", "10:30 موعد الانطلاق", "-5 درجات"]);
  assert.deepEqual(splitLines(" \n\n"), []);
});

test("the dates, Gregorian and Hijri, of a calendar day whatever the server's time zone", () => {
  assert.equal(weekdayOf(date("2026-12-16")), "الأربعاء");
  assert.match(longDate(date("2026-12-16")), /^16 كانون الأول 2026$/);
  // Umm al-Qura: 1 Muharram 1448 is 16 June 2026.
  assert.equal(hijriDate(date("2026-06-16")), "1 محرم 1448 هـ");
  assert.equal(hijriDate(date("2026-06-16"), 1), "2 محرم 1448 هـ");
  assert.match(hijriDate(date("2026-06-16"), -1), /^(?:29|30) ذو الحجة 1447 هـ$/);
  assert.equal(addDays(date("2026-12-31"), 1).toISOString(), "2027-01-01T00:00:00.000Z");
});

test("the invitation says what is known, and leaves the rest out", () => {
  const m = {
    body: "مجلس فرقة عمر",
    group: false,
    date: date("2026-12-18"),
    hijriOffset: 0,
    startTime: "18:30",
    location: "مقرّ الفوج",
    topics: ["المخيم الربيعي", "اللباس\nوالشارات"],
    invited: ["سامر", "كريم"],
    secretary: "هادي",
  };
  const text = invitationText(m);
  assert.match(text, /يُدعى أعضاء مجلس فرقة عمر إلى جلسة يوم الجمعة 18 كانون الأول 2026 \(\d+ رجب 1448 هـ\)، الساعة 18:30، في مقرّ الفوج\./);
  assert.match(text, /المواضيع:\n1\. المخيم الربيعي\n2\. اللباس والشارات\n/);
  assert.match(text, /المدعوّون:\n- سامر\n- كريم\n/);
  assert.match(text, /أمين السرّ: هادي$/);
  const bare = invitationText({ ...m, body: "طليعة النسر", group: true, startTime: "", location: "", topics: [], invited: [], secretary: "" });
  assert.match(bare, /يُدعى أعضاء طليعة النسر إلى اجتماع يوم/);
  assert.doesNotMatch(bare, /الساعة|، في |المواضيع|المدعوّون|أمين السرّ|undefined|null/);
});

test("a task is late once its day has passed, not on it", () => {
  const today = date("2026-12-16");
  const state = (dueDate: string | null, doneOn: string | null = null) => followUpState({ dueDate: dueDate ? date(dueDate) : null, doneOn: doneOn ? date(doneOn) : null }, today);
  assert.deepEqual([state(null), state("2026-12-16"), state("2026-12-15"), state("2026-12-15", "2026-12-16")], ["OPEN", "OPEN", "LATE", "DONE"]);
});

const TROOP = { level: "TROOP", unitId: null, groupId: null } as const;
const U1 = { level: "UNIT", unitId: "u1", groupId: null } as const;
const U2 = { level: "UNIT", unitId: "u2", groupId: null } as const;
const G1 = { level: "GROUP", unitId: "u1", groupId: "g1" } as const;
const ALL = [TROOP, U1, U2, G1];

const grants = (scope: ScopeRef, ...permissions: string[]): Grants => ({
  userId: "x",
  grants: [{ assignmentId: "a", roleId: "r", roleKey: "k", grantsAll: false, permissions: new Set(permissions), scope }],
});
const where = (test: (g: Grants, p: (typeof ALL)[number]) => boolean, g: Grants) => ALL.filter((p) => test(g, p)).map((p) => p.groupId ?? p.unitId ?? "troop");
const troop = { type: "ORGANIZATION" } as const;
const unit = { type: "UNIT", unitId: "u1" } as const;

test("reading is of one's own body; overseeing of those below; writing and approving never of another's", () => {
  assert.deepEqual(where(readsMeetings, grants(troop, "meetings.read")), ["troop"], "a member of the troop's council reads no unit's minutes");
  assert.deepEqual(where(readsMeetings, grants(troop, "meetings.read", "meetings.oversee")), ["troop", "u1", "u2", "g1"]);
  assert.deepEqual(where(readsMeetings, grants(unit, "meetings.read")), ["u1"]);
  assert.deepEqual(where(readsMeetings, grants(unit, "letters.read", "members.read")), []);
  assert.deepEqual(where(keepsMeetings, grants(troop, "meetings.oversee", "meetings.manage")), ["troop"]);
  assert.deepEqual(where(approvesMeetings, grants(troop, "meetings.oversee", "meetings.approve")), ["troop"]);
  assert.deepEqual(where(approvesMeetings, grants(unit, "meetings.read", "meetings.approve")), ["u1"]);
  assert.deepEqual(where(approvesMeetings, grants(unit, "meetings.manage")), []);
});

test("what is being written is the secretary's and the leader's, until it is closed", () => {
  const sees = (g: Grants, state: "PLANNED" | "DRAFT" | "CLOSED" | "APPROVED") => seesContent(g, { ...U1, state, cancelledAt: null });
  for (const g of [grants(unit, "meetings.read"), grants(troop, "meetings.read", "meetings.oversee")]) {
    assert.deepEqual([sees(g, "PLANNED"), sees(g, "DRAFT"), sees(g, "CLOSED"), sees(g, "APPROVED")], [true, false, true, true]);
  }
  assert.equal(sees(grants(unit, "meetings.manage"), "DRAFT"), true);
  assert.equal(sees(grants(unit, "meetings.approve"), "DRAFT"), true);
  assert.equal(sees(grants({ type: "UNIT", unitId: "u2" }, "meetings.manage"), "APPROVED"), false);
});
