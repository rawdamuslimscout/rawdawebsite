import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageOn,
  ageText,
  ERASABLE_STEPS,
  generateJoinReference,
  isOpenStep,
  nextSteps,
  parseJoinReference,
  reasonRequired,
  type JoinStatus,
} from "@/modules/registry/join-rules";
import { luhnCheckDigit } from "@/modules/registry/member-code";
import { checkFormToken, issueFormToken, JOIN_FORM_PURPOSE } from "@/lib/form-token";

const ALL: JoinStatus[] = ["NEW", "IN_PROGRESS", "WAITING", "ACCEPTED", "DECLINED", "WITHDRAWN", "DISCARDED"];
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

// ------------------------------------------------------------------ references

test("join references are dddd-dddd with a Luhn check digit, never starting with 0, and random", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const ref = generateJoinReference();
    // The same format as the database CHECK JoinSubmission_reference_format.
    assert.match(ref, /^[1-9][0-9]{3}-[0-9]{4}$/);
    const digits = ref.replace("-", "");
    assert.equal(luhnCheckDigit(digits.slice(0, 7)), Number(digits[7]));
    assert.equal(parseJoinReference(ref), ref);
    seen.add(ref);
  }
  assert.ok(seen.size > 1990, "references are random, not sequential");
});

test("references are read however people type them, never as a member code", () => {
  for (const typed of ["1234-5674", "1234 5674", "12345674", " 1234-5674 ", "١٢٣٤٥٦٧٤", "۱۲۳۴-۵۶۷۴", "1234_5674", "1234.5674"]) {
    assert.equal(parseJoinReference(typed), "1234-5674", typed);
  }
  assert.equal(parseJoinReference("RF-1234-5674"), null);
});

test("a mistyped reference is not one", () => {
  assert.equal(parseJoinReference("1234-5675"), null); // check digit wrong
  assert.equal(parseJoinReference("1234-5764"), null); // neighbours swapped
  assert.equal(parseJoinReference("0234-5678"), null); // leading zero never issued
  assert.equal(parseJoinReference("1234-567"), null);
  assert.equal(parseJoinReference("1234-56745"), null);
  assert.equal(parseJoinReference("Ahmad"), null);
  assert.equal(parseJoinReference(""), null);
});

// ------------------------------------------------------------------ steps

test("the steps follow 09 §3; accepting waits for 9b", () => {
  assert.deepEqual(nextSteps("NEW"), ["IN_PROGRESS", "WAITING", "DECLINED", "WITHDRAWN", "DISCARDED"]);
  assert.deepEqual(nextSteps("IN_PROGRESS"), ["WAITING", "DECLINED", "WITHDRAWN", "DISCARDED"]);
  assert.deepEqual(nextSteps("WAITING"), ["IN_PROGRESS", "DECLINED", "WITHDRAWN", "DISCARDED"]);
  assert.deepEqual(nextSteps("DECLINED"), ["IN_PROGRESS"]);
  assert.deepEqual(nextSteps("WITHDRAWN"), ["IN_PROGRESS"]);
  assert.deepEqual(nextSteps("DISCARDED"), []);
  assert.deepEqual(nextSteps("ACCEPTED"), []);
  for (const from of ALL) {
    assert.ok(!nextSteps(from).includes("ACCEPTED"), `${from} → ACCEPTED is 9b`);
    assert.ok(!nextSteps(from).includes(from), `${from} never moves to itself`);
    assert.ok(!nextSteps(from).includes("NEW"), "nothing goes back to «جديد»");
  }
});

test("declining, setting aside and reopening need a reason; the others don't", () => {
  for (const from of ALL) {
    for (const to of nextSteps(from)) {
      const expected = to === "DECLINED" || to === "DISCARDED" || ((from === "DECLINED" || from === "WITHDRAWN") && to === "IN_PROGRESS");
      assert.equal(reasonRequired(from, to), expected, `${from} → ${to}`);
    }
  }
  assert.equal(reasonRequired("NEW", "WITHDRAWN"), false);
  assert.equal(reasonRequired("IN_PROGRESS", "WAITING"), false);
});

test("open steps and erasable steps don't overlap", () => {
  assert.deepEqual(
    ALL.filter((s) => isOpenStep(s)),
    ["NEW", "IN_PROGRESS", "WAITING"],
  );
  for (const s of ERASABLE_STEPS) assert.equal(isOpenStep(s), false, s);
  assert.ok(!ERASABLE_STEPS.includes("ACCEPTED"), "an accepted application is a member's history, never erased here");
});

// ------------------------------------------------------------------ ages

test("ages are whole years on the day, the birthday counting", () => {
  assert.equal(ageOn(day("2015-06-10"), day("2026-06-09")), 10);
  assert.equal(ageOn(day("2015-06-10"), day("2026-06-10")), 11);
  assert.equal(ageOn(day("2015-06-10"), day("2026-12-14")), 11);
  assert.equal(ageOn(day("2009-12-15"), day("2026-12-14")), 16);
  assert.equal(ageOn(day("2009-12-14"), day("2026-12-14")), 17);
  // Born on 29 February: a year older on 1 March in other years.
  assert.equal(ageOn(day("2016-02-29"), day("2026-02-28")), 9);
  assert.equal(ageOn(day("2016-02-29"), day("2026-03-01")), 10);
  assert.equal(ageOn(day("2026-12-01"), day("2026-12-14")), 0);
  assert.equal(ageOn(day("2027-01-01"), day("2026-12-14")), 0, "never negative");
});

test("ages read as Arabic", () => {
  assert.equal(ageText(0), "أقلّ من سنة");
  assert.equal(ageText(1), "سنة واحدة");
  assert.equal(ageText(2), "سنتان");
  assert.equal(ageText(9), "9 سنوات");
  assert.equal(ageText(10), "10 سنوات");
  assert.equal(ageText(11), "11 سنة");
  assert.equal(ageText(17), "17 سنة");
});

// ------------------------------------------------------------------ the form's timing token

const SECRET = "x".repeat(40);

function withSecret<T>(value: string | undefined, fn: () => T): T {
  const before = process.env.NEXTAUTH_SECRET;
  if (value === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = value;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = before;
  }
}

test("a form sent within seconds is too fast; within hours it is fine; after 12 hours it has expired", () => {
  withSecret(SECRET, () => {
    const served = Date.UTC(2026, 11, 14, 10, 0, 0);
    const token = issueFormToken(JOIN_FORM_PURPOSE, served);
    assert.match(token, /^\d{10}\.[A-Za-z0-9_-]{32}$/);
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 1_000), "too-fast");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 3_999), "too-fast");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 4_000), "ok");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 3 * 3_600_000), "ok");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 12 * 3_600_000), "ok");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, served + 12 * 3_600_000 + 1_000), "expired");
  });
});

test("a token is refused when forged, altered, for another form or signed with another secret", () => {
  const served = Date.UTC(2026, 11, 14, 10, 0, 0);
  const later = served + 60_000;
  const token = withSecret(SECRET, () => issueFormToken(JOIN_FORM_PURPOSE, served));
  withSecret(SECRET, () => {
    const [time, sig] = token.split(".");
    // An earlier time with the same signature (to skip the wait) is refused.
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, `${Number(time) - 60}.${sig}`, later), "invalid");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, `${time}.${"A".repeat(32)}`, later), "invalid");
    assert.equal(checkFormToken("contact", token, later), "invalid");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, "", later), "invalid");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, `${time}.unsigned`, later), "invalid");
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, "garbage", later), "invalid");
  });
  withSecret("y".repeat(40), () => assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token, later), "invalid"));
});

test("without a usable secret the timing check is skipped (the rate limits still apply)", () => {
  withSecret(undefined, () => {
    const token = issueFormToken(JOIN_FORM_PURPOSE);
    assert.match(token, /\.unsigned$/);
    assert.equal(checkFormToken(JOIN_FORM_PURPOSE, token), "ok");
  });
  withSecret("short", () => assert.equal(checkFormToken(JOIN_FORM_PURPOSE, "anything"), "ok"));
});
