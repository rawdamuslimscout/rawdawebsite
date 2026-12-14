import { test } from "node:test";
import assert from "node:assert/strict";
import { ageOn, ageText, daysSince, daysText, sinceText } from "../src/modules/registry/join-age";
import * as rules from "../src/modules/registry/join-rules";

test("join-age: the rules module still offers the same age functions", () => {
  assert.equal(rules.ageOn, ageOn);
  assert.equal(rules.ageText, ageText);
});

test("join-age: days in words, as they read after «خلال» or «منذ»", () => {
  assert.equal(daysText(1), "يوم واحد");
  assert.equal(daysText(2), "يومين");
  assert.equal(daysText(3), "3 أيّام");
  assert.equal(daysText(10), "10 أيّام");
  assert.equal(daysText(11), "11 يومًا");
  assert.equal(daysText(60), "60 يومًا");
});

test("join-age: how long ago an application arrived", () => {
  assert.equal(sinceText(0), "اليوم");
  assert.equal(sinceText(-1), "اليوم", "a clock a little ahead never says the future");
  assert.equal(sinceText(1), "أمس");
  assert.equal(sinceText(2), "منذ يومين");
  assert.equal(sinceText(5), "منذ 5 أيّام");
  assert.equal(sinceText(14), "منذ 14 يومًا");
});

test("join-age: whole days since a moment, never negative", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  assert.equal(daysSince(new Date("2026-12-14T08:00:00Z"), now), 0);
  assert.equal(daysSince(new Date("2026-12-13T12:00:00Z"), now), 1);
  assert.equal(daysSince(new Date("2026-12-13T12:00:01Z"), now), 0);
  assert.equal(daysSince(new Date("2026-12-07T11:00:00Z"), now), 7);
  assert.equal(daysSince(new Date("2026-12-15T00:00:00Z"), now), 0);
});
