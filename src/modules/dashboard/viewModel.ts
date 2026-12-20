import type {
  Expense,
  Friend,
  Group,
  Settlement,
  SettlementMethod,
} from "../../database/types";
import {
  calculateCrossGroupFriendBalances,
  calculateGroupBalances,
} from "../balances";
import type {
  DashboardActivityItem,
  DashboardGroupCard,
  DashboardKpiBucket,
  DashboardViewModel,
} from "./types";

const METHOD_LABELS: Readonly<Record<SettlementMethod, string>> = {
  upi: "UPI",
  cash: "Cash",
  bank: "Bank",
  other: "Other",
};

function toIsoDate(epochMs: number): string {
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return "1970-01-01";
  }
  return date.toISOString().slice(0, 10);
}

function compareDesc(a: string, b: string): number {
  return b < a ? -1 : b > a ? 1 : 0;
}

/**
 * Derives the pure, currency-bucketed Dashboard view model from ledger records.
 */
export function buildDashboardViewModel(params: {
  meId: string;
  defaultCurrency: string;
  friends: readonly Friend[];
  groups: readonly Group[];
  expenses: readonly Expense[];
  settlements: readonly Settlement[];
}): DashboardViewModel {
  const { meId, defaultCurrency, friends, groups, expenses, settlements } =
    params;

  const activeGroups = groups.filter((g) => g.deletedAt === undefined);
  const activeExpenses = expenses.filter((e) => e.deletedAt === undefined);
  const activeSettlements = settlements.filter(
    (s) => s.deletedAt === undefined && s.status === "confirmed",
  );

  const friendsById = new Map(friends.map((f) => [f.id, f]));
  const groupsById = new Map(groups.map((g) => [g.id, g]));

  // 1. Currency-bucketed KPIs (defaultCurrency first, then alphabetical)
  const crossGroup = calculateCrossGroupFriendBalances(
    meId,
    activeGroups,
    activeExpenses,
    activeSettlements,
  );

  const kpis: DashboardKpiBucket[] = Object.entries(crossGroup.totalsByCurrency)
    .filter(
      ([, totals]) =>
        totals.totalOwedToMeMinor !== 0 ||
        totals.totalIOweMinor !== 0 ||
        totals.netMinor !== 0,
    )
    .map(([currency, totals]) => ({
      currency,
      owedToMeMinor: totals.totalOwedToMeMinor,
      iOweMinor: totals.totalIOweMinor,
      netMinor: totals.netMinor,
    }))
    .sort((a, b) => {
      if (a.currency === defaultCurrency && b.currency !== defaultCurrency) {
        return -1;
      }
      if (b.currency === defaultCurrency && a.currency !== defaultCurrency) {
        return 1;
      }
      return a.currency.localeCompare(b.currency);
    });

  // 2. Active group cards & group counts
  let groupsOwedToMeCount = 0;
  let groupsIOweCount = 0;
  let settledGroupCount = 0;

  const activeGroupCards: DashboardGroupCard[] = activeGroups.map((group) => {
    const buckets = calculateGroupBalances(
      group.id,
      activeExpenses,
      activeSettlements,
    );
    const myBalancesByCurrency: Record<string, number> = {};
    let hasPositive = false;
    let hasNegative = false;

    for (const [currency, bucket] of Object.entries(buckets)) {
      const net = bucket.balances[meId] ?? 0;
      if (net !== 0) {
        myBalancesByCurrency[currency] = net;
        if (net > 0) {
          hasPositive = true;
        } else {
          hasNegative = true;
        }
      }
    }

    if (hasPositive) {
      groupsOwedToMeCount += 1;
    }
    if (hasNegative) {
      groupsIOweCount += 1;
    }
    if (!hasPositive && !hasNegative) {
      settledGroupCount += 1;
    }

    return {
      group,
      memberCount: group.memberIds.length,
      myBalancesByCurrency,
    };
  });

  // 3. Unified chronological recentActivity
  const resolveMemberName = (memberId: string): string => {
    if (memberId === meId) {
      return "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const expenseItems: DashboardActivityItem[] = activeExpenses.map(
    (expense) => {
      let paid = 0;
      let owed = 0;
      let involved = false;

      for (const payer of expense.payers) {
        if (payer.memberId === meId) {
          paid += payer.paidMinor;
          involved = true;
        }
      }
      for (const share of expense.shares) {
        if (share.memberId === meId) {
          owed += share.owedMinor;
          involved = true;
        }
      }

      const groupName = expense.groupId
        ? groupsById.get(expense.groupId)?.name
        : undefined;

      return {
        kind: "expense",
        id: expense.id,
        date: expense.date,
        sortTimestamp: expense.updatedAt || expense.createdAt,
        title: expense.description,
        subtitle: groupName ?? "1-to-1",
        currency: expense.currency,
        amountMinor: expense.totalMinor,
        myImpactMinor: involved ? paid - owed : null,
        ...(expense.groupId !== undefined ? { groupId: expense.groupId } : {}),
        ...(expense.isRefund !== undefined
          ? { isRefund: expense.isRefund }
          : {}),
      };
    },
  );

  const settlementItems: DashboardActivityItem[] = activeSettlements.map(
    (settlement) => {
      const fromName = resolveMemberName(settlement.fromMemberId);
      const toName = resolveMemberName(settlement.toMemberId);
      const groupName = settlement.groupId
        ? groupsById.get(settlement.groupId)?.name
        : undefined;

      const myImpactMinor =
        settlement.toMemberId === meId
          ? settlement.amountMinor
          : settlement.fromMemberId === meId
            ? -settlement.amountMinor
            : null;

      return {
        kind: "settlement",
        id: settlement.id,
        date: toIsoDate(settlement.confirmedAt),
        sortTimestamp: settlement.confirmedAt,
        title: `${fromName} paid ${toName} (${METHOD_LABELS[settlement.method]})`,
        subtitle: groupName ?? "Settlement",
        currency: settlement.currency,
        amountMinor: settlement.amountMinor,
        myImpactMinor,
        ...(settlement.groupId !== undefined
          ? { groupId: settlement.groupId }
          : {}),
        method: settlement.method,
      };
    },
  );

  const recentActivity = [...expenseItems, ...settlementItems].sort((a, b) => {
    const dateCmp = compareDesc(a.date, b.date);
    if (dateCmp !== 0) {
      return dateCmp;
    }
    if (b.sortTimestamp !== a.sortTimestamp) {
      return b.sortTimestamp - a.sortTimestamp;
    }
    return compareDesc(a.id, b.id);
  });

  return {
    kpis,
    activeGroupCards,
    groupsOwedToMeCount,
    groupsIOweCount,
    settledGroupCount,
    recentActivity,
  };
}
