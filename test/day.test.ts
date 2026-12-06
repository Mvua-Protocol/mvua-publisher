import assert from "node:assert/strict";
import { test } from "node:test";
import { lastSettledDay } from "../src/day.js";

const at = (iso: string) => lastSettledDay(new Date(iso));

void test("a normal daytime run reports yesterday", () => {
  assert.equal(at("2026-12-05T06:15:00Z"), "2026-12-04");
  assert.equal(at("2026-12-05T15:31:00Z"), "2026-12-04");
  assert.equal(at("2026-12-05T23:59:00Z"), "2026-12-04");
});

void test("a run started just after midnight does not report the day that just ended", () => {
  // 2026-12-05 00:55 UTC: the delayed 21:15 start. 2026-12-04 ended 55 minutes
  // ago, so the run falls back to 2026-12-03, which is already submitted.
  assert.equal(at("2026-12-05T00:55:00Z"), "2026-12-03");
  assert.equal(at("2026-12-05T05:59:00Z"), "2026-12-03");
  assert.equal(at("2026-12-05T06:00:00Z"), "2026-12-04");
});

void test("it crosses month and year ends", () => {
  assert.equal(at("2027-01-01T03:00:00Z"), "2026-12-30");
  assert.equal(at("2027-01-01T09:00:00Z"), "2026-12-31");
});
