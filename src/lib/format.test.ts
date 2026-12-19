import { describe, expect, it } from "vitest";
import { formatEventDate } from "./format";

describe("formatEventDate", () => {
  it("formats a date without time zone drift", () => {
    expect(formatEventDate("2027-01-01")).toBe("Jan 1, 2027");
  });
  it("returns null for empty or malformed input", () => {
    expect(formatEventDate(null)).toBeNull();
    expect(formatEventDate("")).toBeNull();
    expect(formatEventDate("soon")).toBeNull();
  });
});
