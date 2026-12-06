import { describe, expect, it } from "vitest";
import { timeAgo } from "../timeAgo";

const now = 1_000_000_000_000;
describe("timeAgo", () => {
  it.each([
    [30_000, "just now"],
    [5 * 60_000, "5 min ago"],
    [3 * 3600_000, "3 h ago"],
    [86400_000, "1 day ago"],
    [3 * 86400_000, "3 days ago"],
    [14 * 86400_000, "2 weeks ago"],
    [90 * 86400_000, "3 months ago"],
  ])("%i ms -> %s", (ms, text) => {
    expect(timeAgo(now - ms, now)).toBe(text);
  });
});
