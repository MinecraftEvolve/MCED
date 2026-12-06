/** Short relative time such as "5 min ago" or "3 days ago". */
export function timeAgo(then: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return "just now";
  const units: [number, string, boolean][] = [
    [2592000, "month", true],
    [604800, "week", true],
    [86400, "day", true],
    [3600, "h", false],
    [60, "min", false],
  ];
  const [size, label, pluralize] = units.find(([size]) => s >= size)!;
  const n = Math.floor(s / size);
  return `${n} ${label}${pluralize && n !== 1 ? "s" : ""} ago`;
}
