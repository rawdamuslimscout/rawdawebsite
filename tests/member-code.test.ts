import { test } from "node:test";
import assert from "node:assert/strict";
import { generateMemberCode, luhnCheckDigit, parseMemberCode } from "@/modules/registry/member-code";

test("member codes are RF-dddd-dddd with a valid check digit, never starting with 0", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const code = generateMemberCode();
    assert.match(code, /^RF-[1-9]\d{3}-\d{4}$/);
    assert.equal(parseMemberCode(code), code);
    seen.add(code);
  }
  assert.ok(seen.size > 1990, "codes are random, not sequential");
});

test("the check digit is the standard Luhn digit (same rule as the database CHECK)", () => {
  assert.equal(luhnCheckDigit("1234567"), 4);
  assert.equal(luhnCheckDigit("7992739871"), 3); // the textbook example
});

test("codes are read however people type them", () => {
  for (const typed of ["RF-1234-5674", "rf 1234 5674", "12345674", " RF1234-5674 ", "١٢٣٤٥٦٧٤", "rf-۱۲۳۴-۵۶۷۴"]) {
    assert.equal(parseMemberCode(typed), "RF-1234-5674", typed);
  }
});

test("a mistyped digit or two swapped neighbours are caught", () => {
  assert.equal(parseMemberCode("RF-1234-5675"), null); // last digit wrong
  assert.equal(parseMemberCode("RF-1234-5764"), null); // 6 and 7 swapped
  assert.equal(parseMemberCode("RF-1243-5674"), null); // 3 and 4 swapped
  assert.equal(parseMemberCode("RF-0234-5678"), null); // leading zero never issued
  assert.equal(parseMemberCode("RF-1234-567"), null);
  assert.equal(parseMemberCode("RF-ABCD-5674"), null);
  assert.equal(parseMemberCode(""), null);
});
