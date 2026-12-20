const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = MONTH_NAMES[monthIdx] ?? "";
  return monthLabel && day ? `${monthLabel} ${day}` : isoDate;
}
