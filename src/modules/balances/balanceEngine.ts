import type { Expense, Settlement } from "../../database/types";
import { AccountingInvariantError, toSafeNumber } from "./errors";
import {
  collectNonGroupPairwiseBalancesBigInt,
  createNullRecord,
  setOwnProperty,
} from "./pairwise";
import type {
  CurrencyBalanceBucket,
  CurrencyCode,
  FriendCurrencyBalances,
} from "./types";

export { AccountingInvariantError };

interface MutableCurrencyBucket {
  balances: Map<string, bigint>;
  totalSpendMinor: bigint;
}

function getOrCreateBucket(
  buckets: Map<CurrencyCode, MutableCurrencyBucket>,
  currency: CurrencyCode,
): MutableCurrencyBucket {
  let bucket = buckets.get(currency);
  if (!bucket) {
    bucket = {
      balances: new Map<string, bigint>(),
      totalSpendMinor: 0n,
    };
    buckets.set(currency, bucket);
  }
  return bucket;
}

function addMemberDelta(
  balances: Map<string, bigint>,
  memberId: string,
  delta: bigint,
): void {
  const current = balances.get(memberId) ?? 0n;
  balances.set(memberId, current + delta);
}

function computeCurrencyBuckets(
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Map<CurrencyCode, { balances: Record<string, number>; totalSpendMinor: bigint }> {
  const buckets = new Map<CurrencyCode, MutableCurrencyBucket>();

  for (const expense of expenses) {
    if (expense.deletedAt !== undefined) {
      continue;
    }

    const bucket = getOrCreateBucket(buckets, expense.currency);
    if (!expense.isRefund) {
      bucket.totalSpendMinor += BigInt(expense.totalMinor);
    }

    for (const payer of expense.payers) {
      addMemberDelta(bucket.balances, payer.memberId, BigInt(payer.paidMinor));
    }

    for (const share of expense.shares) {
      addMemberDelta(bucket.balances, share.memberId, -BigInt(share.owedMinor));
    }
  }

  for (const settlement of settlements) {
    if (settlement.deletedAt !== undefined || settlement.status !== "confirmed") {
      continue;
    }

    const bucket = getOrCreateBucket(buckets, settlement.currency);
    const amount = BigInt(settlement.amountMinor);
    addMemberDelta(bucket.balances, settlement.fromMemberId, amount);
    addMemberDelta(bucket.balances, settlement.toMemberId, -amount);
  }

  const computed = new Map<
    CurrencyCode,
    { balances: Record<string, number>; totalSpendMinor: bigint }
  >();

  for (const [currency, bucket] of buckets.entries()) {
    let netSum = 0n;
    const balancesRecord = createNullRecord<number>();

    for (const [memberId, netBig] of bucket.balances.entries()) {
      netSum += netBig;
      setOwnProperty(
        balancesRecord,
        memberId,
        toSafeNumber(netBig, `Balance for "${memberId}" in ${currency}`),
      );
    }

    if (netSum !== 0n) {
      throw new AccountingInvariantError(
        `Zero-sum invariant violated for currency "${currency}": net sum is ${netSum}`,
      );
    }

    computed.set(currency, {
      balances: balancesRecord,
      totalSpendMinor: bucket.totalSpendMinor,
    });
  }

  return computed;
}

/**
 * Computes pure, currency-isolated member net balances and total non-refund spend
 * from active (non-deleted) expenses and confirmed settlements.
 *
 * Canonical net formula per member, per currency:
 * `netMinor = sum(paidMinor) - sum(owedMinor) + sum(settlementsSent) - sum(settlementsReceived)`
 */
export function calculateBalancesByCurrency(
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Record<CurrencyCode, CurrencyBalanceBucket> {
  const computed = computeCurrencyBuckets(expenses, settlements);
  const result = createNullRecord<CurrencyBalanceBucket>();

  for (const [currency, bucket] of computed.entries()) {
    setOwnProperty(result, currency, {
      currency,
      balances: bucket.balances,
      totalSpendMinor: toSafeNumber(
        bucket.totalSpendMinor,
        `Total spend in ${currency}`,
      ),
    });
  }

  return result;
}

/**
 * Computes per-currency net balances for a group without enforcing a safe-integer
 * bound on aggregate `totalSpendMinor`.
 */
export function calculateGroupNetBalances(
  groupId: string,
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Record<CurrencyCode, Record<string, number>> {
  const groupExpenses = expenses.filter((expense) => expense.groupId === groupId);
  const groupSettlements = settlements.filter(
    (settlement) => settlement.groupId === groupId,
  );
  const computed = computeCurrencyBuckets(groupExpenses, groupSettlements);
  const result = createNullRecord<Record<string, number>>();

  for (const [currency, bucket] of computed.entries()) {
    setOwnProperty(result, currency, bucket.balances);
  }

  return result;
}

/**
 * Computes currency-bucketed balances strictly scoped to `groupId`.
 */
export function calculateGroupBalances(
  groupId: string,
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Record<CurrencyCode, CurrencyBalanceBucket> {
  const groupExpenses = expenses.filter((expense) => expense.groupId === groupId);
  const groupSettlements = settlements.filter(
    (settlement) => settlement.groupId === groupId,
  );
  return calculateBalancesByCurrency(groupExpenses, groupSettlements);
}

/**
 * Computes non-group (`groupId === undefined`) pairwise balances from `meId`'s perspective.
 * Positive values indicate the friend owes `meId`; negative values indicate `meId` owes the friend.
 */
export function calculateNonGroupPairwiseBalances(
  meId: string,
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): FriendCurrencyBalances {
  const friendMap = collectNonGroupPairwiseBalancesBigInt(
    meId,
    expenses,
    settlements,
  );

  const result = createNullRecord<Record<CurrencyCode, number>>();

  for (const [friendId, currencyMap] of friendMap.entries()) {
    const friendRecord = createNullRecord<number>();
    for (const [currency, netBig] of currencyMap.entries()) {
      setOwnProperty(
        friendRecord,
        currency,
        toSafeNumber(
          netBig,
          `Non-group balance with "${friendId}" in ${currency}`,
        ),
      );
    }
    setOwnProperty(result, friendId, friendRecord);
  }

  return result;
}
