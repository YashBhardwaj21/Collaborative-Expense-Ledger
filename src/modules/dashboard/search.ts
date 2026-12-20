import type {
  Expense,
  Friend,
  Group,
  Settlement,
} from "../../database/types";

export interface SearchLedgerResult {
  expenses: Expense[];
  settlements: Settlement[];
}

function compareDesc(a: string, b: string): number {
  return b < a ? -1 : b > a ? 1 : 0;
}

/**
 * Pure full-text filter across active expenses and confirmed settlements.
 */
export function searchLedger(
  query: string,
  params: {
    meId: string;
    meName: string;
    friends: readonly Friend[];
    groups: readonly Group[];
    expenses: readonly Expense[];
    settlements: readonly Settlement[];
  },
): SearchLedgerResult {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return { expenses: [], settlements: [] };
  }

  const { meId, meName, friends, groups, expenses, settlements } = params;

  const friendsById = new Map(friends.map((f) => [f.id, f]));
  const groupsById = new Map(groups.map((g) => [g.id, g]));

  const resolveMemberNames = (memberId: string): string => {
    if (memberId === meId) {
      return `${meName} you`.toLowerCase();
    }
    return (friendsById.get(memberId)?.name ?? "").toLowerCase();
  };

  const matchedExpenses = expenses
    .filter((expense) => {
      if (expense.deletedAt !== undefined) {
        return false;
      }

      if (
        expense.description.toLowerCase().includes(needle) ||
        expense.category.toLowerCase().includes(needle) ||
        (expense.note?.toLowerCase().includes(needle) ?? false)
      ) {
        return true;
      }

      const groupName = expense.groupId
        ? groupsById.get(expense.groupId)?.name
        : undefined;
      if (groupName?.toLowerCase().includes(needle)) {
        return true;
      }

      for (const payer of expense.payers) {
        if (resolveMemberNames(payer.memberId).includes(needle)) {
          return true;
        }
      }
      for (const share of expense.shares) {
        if (resolveMemberNames(share.memberId).includes(needle)) {
          return true;
        }
      }

      return false;
    })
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

  const matchedSettlements = settlements
    .filter((settlement) => {
      if (settlement.deletedAt !== undefined || settlement.status !== "confirmed") {
        return false;
      }

      if (
        settlement.method.toLowerCase().includes(needle) ||
        (settlement.upiRef?.toLowerCase().includes(needle) ?? false) ||
        resolveMemberNames(settlement.fromMemberId).includes(needle) ||
        resolveMemberNames(settlement.toMemberId).includes(needle)
      ) {
        return true;
      }

      const groupName = settlement.groupId
        ? groupsById.get(settlement.groupId)?.name
        : undefined;
      if (groupName?.toLowerCase().includes(needle)) {
        return true;
      }

      return false;
    })
    .sort((a, b) => {
      if (b.confirmedAt !== a.confirmedAt) {
        return b.confirmedAt - a.confirmedAt;
      }
      return compareDesc(a.id, b.id);
    });

  return {
    expenses: matchedExpenses,
    settlements: matchedSettlements,
  };
}
