import { AccountingInvariantError } from "./balanceEngine";
import { createNullRecord, setOwnProperty } from "./pairwise";
import type { CurrencyBalanceBucket, PairwiseTransfer } from "./types";

interface BalanceNode {
  memberId: string;
  remaining: bigint;
}

function compareMemberIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function popLargestNode(nodes: BalanceNode[]): BalanceNode {
  let bestIndex = 0;
  let best = nodes[0]!;

  for (let i = 1; i < nodes.length; i++) {
    const candidate = nodes[i]!;
    if (
      candidate.remaining > best.remaining ||
      (candidate.remaining === best.remaining &&
        compareMemberIds(candidate.memberId, best.memberId) < 0)
    ) {
      best = candidate;
      bestIndex = i;
    }
  }

  nodes.splice(bestIndex, 1);
  return best;
}

export interface BigIntPairwiseTransfer {
  fromMemberId: string;
  toMemberId: string;
  amountMinor: bigint;
  currency: string;
}

/**
 * Simplifies net `bigint` balances within a single currency into deterministic
 * greedy transfers while preserving every member's net balance.
 */
export function simplifyCurrencyDebtsBigInt(
  currency: string,
  balances: ReadonlyMap<string, bigint>,
): BigIntPairwiseTransfer[] {
  const debtors: BalanceNode[] = [];
  const creditors: BalanceNode[] = [];
  let sum = 0n;

  for (const [memberId, netBig] of balances.entries()) {
    sum += netBig;
    if (netBig < 0n) {
      debtors.push({ memberId, remaining: -netBig });
    } else if (netBig > 0n) {
      creditors.push({ memberId, remaining: netBig });
    }
  }

  if (sum !== 0n) {
    throw new AccountingInvariantError(
      `Zero-sum invariant violated for currency "${currency}": net sum is ${sum}`,
    );
  }

  const transfers: BigIntPairwiseTransfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    const debtor = popLargestNode(debtors);
    const creditor = popLargestNode(creditors);

    const amount =
      debtor.remaining < creditor.remaining
        ? debtor.remaining
        : creditor.remaining;

    transfers.push({
      fromMemberId: debtor.memberId,
      toMemberId: creditor.memberId,
      amountMinor: amount,
      currency,
    });

    const debtorLeft = debtor.remaining - amount;
    if (debtorLeft > 0n) {
      debtors.push({ memberId: debtor.memberId, remaining: debtorLeft });
    }

    const creditorLeft = creditor.remaining - amount;
    if (creditorLeft > 0n) {
      creditors.push({ memberId: creditor.memberId, remaining: creditorLeft });
    }
  }

  return transfers.sort((a, b) => {
    if (b.amountMinor !== a.amountMinor) {
      return b.amountMinor > a.amountMinor ? 1 : -1;
    }
    const fromCmp = compareMemberIds(a.fromMemberId, b.fromMemberId);
    if (fromCmp !== 0) {
      return fromCmp;
    }
    return compareMemberIds(a.toMemberId, b.toMemberId);
  });
}

/**
 * Simplifies net balances within a single currency into deterministic greedy
 * `PairwiseTransfer`s while preserving every member's net balance.
 */
export function simplifyCurrencyDebts(
  currency: string,
  balances: Record<string, number>,
): PairwiseTransfer[] {
  const balanceMap = new Map<string, bigint>();

  for (const memberId of Object.keys(balances)) {
    const descriptor = Object.getOwnPropertyDescriptor(balances, memberId);
    const netMinor = descriptor?.value as number;
    if (!Number.isSafeInteger(netMinor)) {
      throw new AccountingInvariantError(
        `Balance for "${memberId}" in ${currency} must be a safe integer, got: ${netMinor}`,
      );
    }
    balanceMap.set(memberId, BigInt(netMinor));
  }

  return simplifyCurrencyDebtsBigInt(currency, balanceMap).map((transfer) => {
    if (transfer.amountMinor > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new AccountingInvariantError(
        `Transfer amount in ${currency} exceeds safe integer range: ${transfer.amountMinor}`,
      );
    }
    return {
      fromMemberId: transfer.fromMemberId,
      toMemberId: transfer.toMemberId,
      amountMinor: Number(transfer.amountMinor),
      currency: transfer.currency,
    };
  });
}

/**
 * Runs `simplifyCurrencyDebts` independently per currency bucket,
 * never netting across different currencies.
 */
export function simplifyAllCurrencyDebts(
  buckets: Record<string, CurrencyBalanceBucket>,
): Record<string, PairwiseTransfer[]> {
  const result = createNullRecord<PairwiseTransfer[]>();

  for (const currency of Object.keys(buckets)) {
    const bucket = Object.getOwnPropertyDescriptor(buckets, currency)
      ?.value as CurrencyBalanceBucket;
    setOwnProperty(
      result,
      currency,
      simplifyCurrencyDebts(bucket.currency, bucket.balances),
    );
  }

  return result;
}
