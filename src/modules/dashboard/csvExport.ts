import type { Expense, Friend, Group } from "../../database/types";
import { formatMinorToMajor } from "../../shared/currency/money";

const CSV_HEADER =
  "Date,Description,Group,Category,Currency,Total,SplitMode,Payers,Shares,IsRefund,Note";

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function escapeCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function compareDesc(a: string, b: string): number {
  return b < a ? -1 : b > a ? 1 : 0;
}

/**
 * Exports active expenses as an RFC-4180 CSV string with spreadsheet formula-injection protection.
 */
export function buildExpensesCsv(params: {
  meId: string;
  meName: string;
  friends: readonly Friend[];
  groups: readonly Group[];
  expenses: readonly Expense[];
}): string {
  const { meId, meName, friends, groups, expenses } = params;
  const friendsById = new Map(friends.map((f) => [f.id, f]));
  const groupsById = new Map(groups.map((g) => [g.id, g]));

  const resolveMemberName = (memberId: string): string => {
    if (memberId === meId) {
      return meName.trim() || "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const activeExpenses = expenses
    .filter((e) => e.deletedAt === undefined)
    .sort((a, b) => {
      const dateCmp = compareDesc(a.date, b.date);
      if (dateCmp !== 0) {
        return dateCmp;
      }
      if (b.updatedAt !== a.updatedAt) {
        return b.updatedAt - a.updatedAt;
      }
      return compareDesc(a.id, b.id);
    });

  const rows = [CSV_HEADER];

  for (const expense of activeExpenses) {
    const groupName = expense.groupId
      ? (groupsById.get(expense.groupId)?.name ?? "Unknown Group")
      : "1-to-1";

    const payersStr = expense.payers
      .map(
        (p) =>
          `${resolveMemberName(p.memberId)}: ${formatMinorToMajor(p.paidMinor, expense.currency)}`,
      )
      .join("; ");

    const sharesStr = expense.shares
      .map(
        (s) =>
          `${resolveMemberName(s.memberId)}: ${formatMinorToMajor(s.owedMinor, expense.currency)}`,
      )
      .join("; ");

    const cells = [
      expense.date,
      expense.description,
      groupName,
      expense.category,
      expense.currency,
      formatMinorToMajor(expense.totalMinor, expense.currency),
      expense.splitMode,
      payersStr,
      sharesStr,
      expense.isRefund ? "true" : "false",
      expense.note ?? "",
    ];

    rows.push(cells.map(escapeCsvCell).join(","));
  }

  return rows.join("\r\n");
}
