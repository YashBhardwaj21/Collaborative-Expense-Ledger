import type { Expense, Group, Settlement } from "../../database/types";
import {
  AccountingInvariantError,
  calculateCrossGroupFriendBalances,
  calculateGroupBalances,
  simplifyAllCurrencyDebts,
  toSafeNumber,
} from "../balances";
import { distributeProportionalMinor } from "../expenses/split-engine/rounding";

export type SettlementScope =
  | { type: "all-friends" }
  | { type: "group"; groupId: string };

export interface SettlementTransferItem {
  id: string;
  groupId?: string | undefined;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
}

export interface SettlementTransferQueueResult {
  transfersByCurrency: Record<string, SettlementTransferItem[]>;
  simplifyDebts?: boolean | undefined;
  rawObligationCount?: number | undefined;
  transferCount?: number | undefined;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function getTransferPriority(item: SettlementTransferItem, meId: string): number {
  if (item.fromMemberId === meId) {
    return 0;
  }
  if (item.toMemberId === meId) {
    return 1;
  }
  return 2;
}

function sortTransferItems(
  items: SettlementTransferItem[],
  meId: string,
): SettlementTransferItem[] {
  return [...items].sort((a, b) => {
    const prioDiff =
      getTransferPriority(a, meId) - getTransferPriority(b, meId);
    if (prioDiff !== 0) {
      return prioDiff;
    }
    if (b.amountMinor !== a.amountMinor) {
      return b.amountMinor - a.amountMinor;
    }
    const fromCmp = compareIds(a.fromMemberId, b.fromMemberId);
    if (fromCmp !== 0) {
      return fromCmp;
    }
    return compareIds(a.toMemberId, b.toMemberId);
  });
}

function addDirectedPairwiseDelta(
  pairwiseByCurrency: Map<string, Map<string, bigint>>,
  currency: string,
  fromId: string,
  toId: string,
  amount: bigint,
): void {
  if (fromId === toId || amount === 0n) {
    return;
  }
  let pairMap = pairwiseByCurrency.get(currency);
  if (!pairMap) {
    pairMap = new Map<string, bigint>();
    pairwiseByCurrency.set(currency, pairMap);
  }
  // Canonical undirected key: smaller ID -> larger ID
  const [first, second] =
    compareIds(fromId, toId) < 0 ? [fromId, toId] : [toId, fromId];
  const key = `${first}\0${second}`;
  const signedDelta = fromId === first ? amount : -amount;
  pairMap.set(key, (pairMap.get(key) ?? 0n) + signedDelta);
}

function computeRawGroupObligations(
  groupId: string,
  groupExpenses: readonly Expense[],
  groupSettlements: readonly Settlement[],
): Map<string, SettlementTransferItem[]> {
  // Net directed obligations per currency using canonical key (first -> second)
  const pairwiseByCurrency = new Map<string, Map<string, bigint>>();

  for (const expense of groupExpenses) {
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

    if (creditors.length === 0 || debtors.length === 0) {
      continue;
    }

    const sortedDebtors = [...debtors].sort((a, b) =>
      compareIds(a.memberId, b.memberId),
    );
    const creditorById = new Map(creditors.map((c) => [c.memberId, c]));

    for (const debtor of sortedDebtors) {
      const activeCreditors = creditors.filter((c) => c.remaining > 0n);
      if (activeCreditors.length === 0) {
        break;
      }
      if (activeCreditors.length === 1) {
        const onlyCreditor = activeCreditors[0]!;
        onlyCreditor.remaining -= debtor.owed;
        addDirectedPairwiseDelta(
          pairwiseByCurrency,
          expense.currency,
          debtor.memberId,
          onlyCreditor.memberId,
          debtor.owed,
        );
        continue;
      }

      const allocations = distributeProportionalMinor(
        Number(debtor.owed),
        activeCreditors.map((c) => ({
          memberId: c.memberId,
          weight: c.remaining,
        })),
      );
      for (const [creditorId, amountMinor] of allocations.entries()) {
        const amount = BigInt(amountMinor);
        const creditorNode = creditorById.get(creditorId);
        if (creditorNode) {
          creditorNode.remaining -= amount;
        }
        addDirectedPairwiseDelta(
          pairwiseByCurrency,
          expense.currency,
          debtor.memberId,
          creditorId,
          amount,
        );
      }
    }
  }

  for (const settlement of groupSettlements) {
    // Settlement from A -> B reduces A -> B debt
    addDirectedPairwiseDelta(
      pairwiseByCurrency,
      settlement.currency,
      settlement.fromMemberId,
      settlement.toMemberId,
      -BigInt(settlement.amountMinor),
    );
  }

  const result = new Map<string, SettlementTransferItem[]>();

  for (const [currency, pairMap] of pairwiseByCurrency.entries()) {
    const items: SettlementTransferItem[] = [];
    for (const [key, netBig] of pairMap.entries()) {
      if (netBig === 0n) {
        continue;
      }
      const [first = "", second = ""] = key.split("\0");
      const fromMemberId = netBig > 0n ? first : second;
      const toMemberId = netBig > 0n ? second : first;
      const amountMinor = toSafeNumber(
        netBig > 0n ? netBig : -netBig,
        `Group "${groupId}" pairwise balance (${currency})`,
      );

      items.push({
        id: `group:${groupId}:${currency}:${fromMemberId}->${toMemberId}`,
        groupId,
        fromMemberId,
        toMemberId,
        amountMinor,
        currency,
      });
    }
    if (items.length > 0) {
      result.set(currency, items);
    }
  }

  return result;
}

/**
 * Derives a deterministic, currency-bucketed queue of settlement transfers
 * for either a specific group or all friends across groups.
 */
export function buildSettlementTransferQueue(params: {
  scope: SettlementScope;
  meId: string;
  groups: readonly Group[];
  expenses: readonly Expense[];
  settlements: readonly Settlement[];
}): SettlementTransferQueueResult {
  const { scope, meId, groups, expenses, settlements } = params;

  if (scope.type === "group") {
    const group = groups.find(
      (g) => g.id === scope.groupId && g.deletedAt === undefined,
    );
    if (!group) {
      return {
        transfersByCurrency: {},
        simplifyDebts: false,
        rawObligationCount: 0,
        transferCount: 0,
      };
    }

    const groupExpenses = expenses.filter(
      (e) => e.deletedAt === undefined && e.groupId === group.id,
    );
    const groupSettlements = settlements.filter(
      (s) =>
        s.deletedAt === undefined &&
        s.status === "confirmed" &&
        s.groupId === group.id,
    );

    const rawByCurrency = computeRawGroupObligations(
      group.id,
      groupExpenses,
      groupSettlements,
    );
    let rawObligationCount = 0;
    for (const list of rawByCurrency.values()) {
      rawObligationCount += list.length;
    }

    const transfersByCurrency: Record<string, SettlementTransferItem[]> = {};
    let transferCount = 0;

    if (group.simplifyDebts) {
      const buckets = calculateGroupBalances(
        group.id,
        groupExpenses,
        groupSettlements,
      );
      const simplified = simplifyAllCurrencyDebts(buckets);

      for (const [currency, list] of Object.entries(simplified)) {
        const items: SettlementTransferItem[] = list
          .filter((t) => t.amountMinor > 0)
          .map((t) => ({
            id: `group:${group.id}:${currency}:${t.fromMemberId}->${t.toMemberId}`,
            groupId: group.id,
            fromMemberId: t.fromMemberId,
            toMemberId: t.toMemberId,
            amountMinor: t.amountMinor,
            currency,
          }));
        if (items.length > 0) {
          transfersByCurrency[currency] = sortTransferItems(items, meId);
          transferCount += items.length;
        }
      }
    } else {
      for (const [currency, items] of rawByCurrency.entries()) {
        transfersByCurrency[currency] = sortTransferItems(items, meId);
        transferCount += items.length;
      }
    }

    return {
      transfersByCurrency,
      simplifyDebts: group.simplifyDebts,
      rawObligationCount,
      transferCount,
    };
  }

  // scope.type === "all-friends"
  const crossSummary = calculateCrossGroupFriendBalances(
    meId,
    groups,
    expenses,
    settlements,
  );
  const byCurrency = new Map<string, SettlementTransferItem[]>();

  for (const [friendId, currencyMap] of Object.entries(
    crossSummary.friendBalances,
  )) {
    for (const [currency, netMinor] of Object.entries(currencyMap)) {
      if (netMinor === 0) {
        continue;
      }
      const fromMemberId = netMinor < 0 ? meId : friendId;
      const toMemberId = netMinor < 0 ? friendId : meId;
      const amountMinor = Math.abs(netMinor);

      const item: SettlementTransferItem = {
        id: `all-friends:${currency}:${fromMemberId}->${toMemberId}`,
        fromMemberId,
        toMemberId,
        amountMinor,
        currency,
      };
      const existing = byCurrency.get(currency);
      if (existing) {
        existing.push(item);
      } else {
        byCurrency.set(currency, [item]);
      }
    }
  }

  const transfersByCurrency: Record<string, SettlementTransferItem[]> = {};
  for (const [currency, items] of byCurrency.entries()) {
    transfersByCurrency[currency] = sortTransferItems(items, meId);
  }

  return {
    transfersByCurrency,
  };
}
