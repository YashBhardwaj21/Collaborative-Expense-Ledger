import type { Expense, Group, Settlement } from "../../database/types";
import { calculateGroupNetBalancesBigInt } from "./balanceEngine";
import { simplifyCurrencyDebtsBigInt } from "./debtSimplifier";
import { toSafeNumber } from "./errors";
import {
  addFriendDelta,
  applyDirectSettlementObligation,
  applyRawExpenseObligations,
  collectNonGroupPairwiseBalancesBigInt,
  createNullRecord,
  setOwnProperty,
} from "./pairwise";
import type { CurrencyCode, FriendCurrencyBalances } from "./types";

export interface CurrencyTotals {
  totalOwedToMeMinor: number;
  totalIOweMinor: number;
  netMinor: number;
}

export interface CrossGroupFriendBalancesResult {
  friendBalances: FriendCurrencyBalances;
  totalsByCurrency: Record<CurrencyCode, CurrencyTotals>;
}

/**
 * Aggregates `meId`'s net balance with each friend per currency across:
 * 1. Non-group 1-to-1 expenses & settlements (`groupId === undefined`).
 * 2. Every active group (`!deletedAt`), honoring `group.simplifyDebts`.
 *
 * `friendBalances` strictly contains non-zero outstanding positions
 * (consistent with `simplifyCurrencyDebts`), pruning zero-net currencies
 * and omitting friends with no outstanding balances.
 */
export function calculateCrossGroupFriendBalancesBigInt(
  meId: string,
  groups: readonly Group[],
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Map<string, Map<CurrencyCode, bigint>> {
  // 1. Non-group 1-to-1 expenses & settlements (retained as bigint until merged)
  const friendMap = collectNonGroupPairwiseBalancesBigInt(
    meId,
    expenses,
    settlements,
  );

  // 2. Pre-index active group expenses and confirmed settlements by groupId
  const expensesByGroup = new Map<string, Expense[]>();
  for (const expense of expenses) {
    if (expense.deletedAt !== undefined || expense.groupId === undefined) {
      continue;
    }
    const list = expensesByGroup.get(expense.groupId);
    if (list) {
      list.push(expense);
    } else {
      expensesByGroup.set(expense.groupId, [expense]);
    }
  }

  const settlementsByGroup = new Map<string, Settlement[]>();
  for (const settlement of settlements) {
    if (
      settlement.deletedAt !== undefined ||
      settlement.status !== "confirmed" ||
      settlement.groupId === undefined
    ) {
      continue;
    }
    const list = settlementsByGroup.get(settlement.groupId);
    if (list) {
      list.push(settlement);
    } else {
      settlementsByGroup.set(settlement.groupId, [settlement]);
    }
  }

  // 3. Active groups
  for (const group of groups) {
    if (group.deletedAt !== undefined) {
      continue;
    }

    const groupExpenses = expensesByGroup.get(group.id) ?? [];
    const groupSettlements = settlementsByGroup.get(group.id) ?? [];

    if (group.simplifyDebts) {
      const groupBalances = calculateGroupNetBalancesBigInt(
        group.id,
        groupExpenses,
        groupSettlements,
      );
      for (const [currency, balances] of groupBalances.entries()) {
        const transfers = simplifyCurrencyDebtsBigInt(currency, balances);
        for (const transfer of transfers) {
          if (transfer.toMemberId === meId && transfer.fromMemberId !== meId) {
            addFriendDelta(
              friendMap,
              transfer.fromMemberId,
              currency,
              transfer.amountMinor,
            );
          } else if (
            transfer.fromMemberId === meId &&
            transfer.toMemberId !== meId
          ) {
            addFriendDelta(
              friendMap,
              transfer.toMemberId,
              currency,
              -transfer.amountMinor,
            );
          }
        }
      }
    } else {
      for (const expense of groupExpenses) {
        applyRawExpenseObligations(meId, expense, friendMap);
      }
      for (const settlement of groupSettlements) {
        applyDirectSettlementObligation(meId, settlement, friendMap);
      }
    }
  }

  return friendMap;
}

/**
 * Aggregates `meId`'s net balance with each friend per currency across:
 * 1. Non-group 1-to-1 expenses & settlements (`groupId === undefined`).
 * 2. Every active group (`!deletedAt`), honoring `group.simplifyDebts`.
 *
 * `friendBalances` strictly contains non-zero outstanding positions
 * (consistent with `simplifyCurrencyDebts`), pruning zero-net currencies
 * and omitting friends with no outstanding balances.
 */
export function calculateCrossGroupFriendBalances(
  meId: string,
  groups: readonly Group[],
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): CrossGroupFriendBalancesResult {
  const friendMap = calculateCrossGroupFriendBalancesBigInt(
    meId,
    groups,
    expenses,
    settlements,
  );

  const friendBalances = createNullRecord<Record<CurrencyCode, number>>();
  const totalsBigMap = new Map<
    CurrencyCode,
    { owedToMe: bigint; iOwe: bigint; net: bigint }
  >();

  for (const [friendId, currencyMap] of friendMap.entries()) {
    const friendRecord = createNullRecord<number>();
    let hasNonZeroCurrency = false;

    for (const [currency, netBig] of currencyMap.entries()) {
      if (netBig === 0n) {
        continue;
      }
      hasNonZeroCurrency = true;

      setOwnProperty(
        friendRecord,
        currency,
        toSafeNumber(
          netBig,
          `Cross-group balance with "${friendId}" in ${currency}`,
        ),
      );

      let totals = totalsBigMap.get(currency);
      if (!totals) {
        totals = { owedToMe: 0n, iOwe: 0n, net: 0n };
        totalsBigMap.set(currency, totals);
      }

      if (netBig > 0n) {
        totals.owedToMe += netBig;
      } else {
        totals.iOwe += -netBig;
      }
      totals.net += netBig;
    }

    if (hasNonZeroCurrency) {
      setOwnProperty(friendBalances, friendId, friendRecord);
    }
  }

  const totalsByCurrency = createNullRecord<CurrencyTotals>();
  for (const [currency, totals] of totalsBigMap.entries()) {
    setOwnProperty(totalsByCurrency, currency, {
      totalOwedToMeMinor: toSafeNumber(
        totals.owedToMe,
        `Total owed to me in ${currency}`,
      ),
      totalIOweMinor: toSafeNumber(
        totals.iOwe,
        `Total I owe in ${currency}`,
      ),
      netMinor: toSafeNumber(totals.net, `Net balance in ${currency}`),
    });
  }

  return {
    friendBalances,
    totalsByCurrency,
  };
}
