import type { Expense, Settlement } from "../../database/types";
import { distributeProportionalMinor } from "../expenses/split-engine/rounding";
import { AccountingInvariantError, toSafeNumber } from "./errors";
import type { CurrencyCode } from "./types";

export function createNullRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

export function setOwnProperty<T>(
  record: Record<string, T>,
  key: string,
  value: T,
): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function compareMemberIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function addFriendDelta(
  friendMap: Map<string, Map<CurrencyCode, bigint>>,
  friendId: string,
  currency: CurrencyCode,
  delta: bigint,
): void {
  let currencyMap = friendMap.get(friendId);
  if (!currencyMap) {
    currencyMap = new Map<CurrencyCode, bigint>();
    friendMap.set(friendId, currencyMap);
  }
  const current = currencyMap.get(currency) ?? 0n;
  currencyMap.set(currency, current + delta);
}

/**
 * Allocates raw pairwise obligations for a single expense involving `meId`,
 * decrementing each creditor's remaining capacity across debtors so both
 * debtor totals and creditor totals are preserved.
 */
export function applyRawExpenseObligations(
  meId: string,
  expense: Expense,
  friendMap: Map<string, Map<CurrencyCode, bigint>>,
): void {
  const memberNets = new Map<string, bigint>();

  for (const payer of expense.payers) {
    memberNets.set(
      payer.memberId,
      (memberNets.get(payer.memberId) ?? 0n) + BigInt(payer.paidMinor),
    );
  }

  for (const share of expense.shares) {
    memberNets.set(
      share.memberId,
      (memberNets.get(share.memberId) ?? 0n) - BigInt(share.owedMinor),
    );
  }

  let totalNet = 0n;
  const creditors: Array<{ memberId: string; remaining: bigint }> = [];
  const debtors: Array<{ memberId: string; owed: bigint }> = [];

  for (const [memberId, net] of memberNets.entries()) {
    totalNet += net;
    if (net > 0n) {
      creditors.push({ memberId, remaining: net });
    } else if (net < 0n) {
      debtors.push({ memberId, owed: -net });
    }
  }

  if (totalNet !== 0n) {
    throw new AccountingInvariantError(
      `Zero-sum invariant violated for expense "${expense.id}" in ${expense.currency}: net sum is ${totalNet}`,
    );
  }

  const meNet = memberNets.get(meId) ?? 0n;
  if (meNet === 0n) {
    return;
  }

  if (creditors.length === 0 || debtors.length === 0) {
    return;
  }

  const creditorById = new Map(creditors.map((c) => [c.memberId, c]));
  const sortedDebtors = [...debtors].sort((a, b) =>
    compareMemberIds(a.memberId, b.memberId),
  );

  for (const debtor of sortedDebtors) {
    const activeCreditors = creditors.filter((c) => c.remaining > 0n);
    if (activeCreditors.length === 0) {
      break;
    }

    if (activeCreditors.length === 1) {
      const onlyCreditor = activeCreditors[0]!;
      const amount = debtor.owed;
      onlyCreditor.remaining -= amount;
      if (onlyCreditor.memberId === meId && debtor.memberId !== meId) {
        addFriendDelta(friendMap, debtor.memberId, expense.currency, amount);
      } else if (debtor.memberId === meId && onlyCreditor.memberId !== meId) {
        addFriendDelta(
          friendMap,
          onlyCreditor.memberId,
          expense.currency,
          -amount,
        );
      }
      continue;
    }

    const debtorOwedNum = toSafeNumber(
      debtor.owed,
      `Debtor "${debtor.memberId}" owed amount in ${expense.currency}`,
    );
    const allocations = distributeProportionalMinor(
      debtorOwedNum,
      activeCreditors.map((c) => ({ memberId: c.memberId, weight: c.remaining })),
    );

    for (const [creditorId, amountMinor] of allocations.entries()) {
      const amount = BigInt(amountMinor);
      const creditorNode = creditorById.get(creditorId);
      if (creditorNode) {
        creditorNode.remaining -= amount;
      }
      if (creditorId === meId && debtor.memberId !== meId) {
        addFriendDelta(friendMap, debtor.memberId, expense.currency, amount);
      } else if (debtor.memberId === meId && creditorId !== meId) {
        addFriendDelta(friendMap, creditorId, expense.currency, -amount);
      }
    }
  }
}

export function applyDirectSettlementObligation(
  meId: string,
  settlement: Settlement,
  friendMap: Map<string, Map<CurrencyCode, bigint>>,
): void {
  const amount = BigInt(settlement.amountMinor);
  if (settlement.toMemberId === meId && settlement.fromMemberId !== meId) {
    addFriendDelta(
      friendMap,
      settlement.fromMemberId,
      settlement.currency,
      -amount,
    );
  } else if (
    settlement.fromMemberId === meId &&
    settlement.toMemberId !== meId
  ) {
    addFriendDelta(
      friendMap,
      settlement.toMemberId,
      settlement.currency,
      amount,
    );
  }
}

export function collectNonGroupPairwiseBalancesBigInt(
  meId: string,
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
  friendMap: Map<string, Map<CurrencyCode, bigint>> = new Map(),
): Map<string, Map<CurrencyCode, bigint>> {
  for (const expense of expenses) {
    if (expense.deletedAt !== undefined || expense.groupId !== undefined) {
      continue;
    }
    applyRawExpenseObligations(meId, expense, friendMap);
  }

  for (const settlement of settlements) {
    if (
      settlement.deletedAt !== undefined ||
      settlement.groupId !== undefined ||
      settlement.status !== "confirmed"
    ) {
      continue;
    }
    applyDirectSettlementObligation(meId, settlement, friendMap);
  }

  return friendMap;
}
