import { test } from "node:test";
import assert from "node:assert/strict";
import { PHONE_TYPED, toE164 } from "@/modules/registry/phone";

test("Lebanese numbers as people type them become E.164", () => {
  const cases: [string, string][] = [
    ["03 123 456", "+9613123456"],
    ["03123456", "+9613123456"],
    ["3123456", "+9613123456"],
    ["06-123456", "+9616123456"],
    ["01/234567", "+9611234567"],
    ["70 123 456", "+96170123456"],
    ["81123456", "+96181123456"],
    ["+961 3 123 456", "+9613123456"],
    ["00961 70 123 456", "+96170123456"],
    ["+961 03 123 456", "+9613123456"], // the 0 is often kept after +961
    ["٠٣ ١٢٣ ٤٥٦", "+9613123456"],
    ["۰۳۱۲۳۴۵۶", "+9613123456"],
    ["(03) 123.456", "+9613123456"],
  ];
  for (const [typed, e164] of cases) assert.equal(toE164(typed), e164, typed);
});

test("other countries need an explicit + or 00; nothing is guessed", () => {
  assert.equal(toE164("+33 6 12 34 56 78"), "+33612345678");
  assert.equal(toE164("0033612345678"), "+33612345678");
  assert.equal(toE164("612345678"), null, "a foreign number without its country code");
  assert.equal(toE164("12"), null);
  assert.equal(toE164("+0123456789"), null);
  assert.equal(toE164(""), null);
  assert.equal(toE164(null), null);
  assert.equal(toE164("   "), null);
});

test("the characters a phone may be typed with", () => {
  for (const ok of ["03 123 456", "+961-3-123456", "(03) 123.456", "٠٣ ١٢٣", "۰۳/۱۲۳", ""]) assert.ok(PHONE_TYPED.test(ok), ok);
  for (const bad of ["03 123 456 ext 2", "phone", "<script>", "03123456;"]) assert.ok(!PHONE_TYPED.test(bad), bad);
});
