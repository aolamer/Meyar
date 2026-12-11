import { describe, expect, it } from "vitest";
import {
  CALL_READINGS,
  ELEMENT_TYPES,
  MEASURE_LABEL,
  MEASURES,
  READINGS,
  RULE_MEASURES,
  TRACKING_MEASURES,
} from "../src/measure.js";

describe("the readings", () => {
  it("give every measure an Arabic and an English label", () => {
    for (const measure of MEASURES) {
      expect(MEASURE_LABEL[measure].ar, measure).not.toBe("");
      expect(MEASURE_LABEL[measure].en, measure).not.toBe("");
    }
  });

  it("keep the tracking-only measures out of every element type and out of the rules", () => {
    for (const measure of TRACKING_MEASURES) {
      expect(RULE_MEASURES).not.toContain(measure);
      for (const type of ELEMENT_TYPES) expect(READINGS[type], type).not.toContain(measure);
      expect(CALL_READINGS).not.toContain(measure);
    }
  });

  it("give a signal its failed calls, console errors and presence", () => {
    expect(READINGS.signal).toEqual(["failed_calls", "console_errors", "present"]);
  });

  it("give a call its made, status, answer time and shape errors", () => {
    expect(CALL_READINGS).toEqual(["made", "status", "answer_ms", "shape_errors"]);
  });
});
