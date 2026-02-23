import { describe, expect, test } from "vitest";
import { applyTagCommit } from "../../src/domain/tagInput";

describe("applyTagCommit", () => {
  test("preserves one trailing space when finalized with space and line has preceding text", () => {
    const text = "Task #alpha next";
    const next = applyTagCommit(text, { start: 5, end: 11, query: "alpha" }, { preserveTrailingSpace: true });
    expect(next).toBe("Task next");
  });

  test("removes tag and keeps one trailing space when there is no right-side text", () => {
    const text = "Task #alpha";
    const next = applyTagCommit(text, { start: 5, end: 11, query: "alpha" }, { preserveTrailingSpace: true });
    expect(next).toBe("Task ");
  });
});
