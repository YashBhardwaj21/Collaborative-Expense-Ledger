import { describe, expect, it } from "vitest";
import type {
  Expense,
  ExpensePayer,
  ExpenseShare,
  Group,
  Settlement,
  SplitMode,
} from "../../src/database/types";
import {
  calculateBalancesByCurrency,
  calculateCrossGroupFriendBalances,
  simplifyCurrencyDebts,
} from "../../src/modules/balances";
import {
  calculateExpenseShares,
  validatePayers,
} from "../../src/modules/expenses/split-engine";
import { distributeEqualMinor } from "../../src/modules/expenses/split-engine/rounding";

/**
 * Deterministic Mulberry32 PRNG for reproducible property-based testing.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

const CURRENCIES = ["INR", "USD", "JPY", "KWD"] as const;
const SPLIT_MODES: readonly SplitMode[] = [
  "equal",
  "exact",
  "percentage",
  "shares",
  "adjustment",
];

function generatePayers(
  rng: () => number,
  totalMinor: number,
  memberIds: string[],
): ExpensePayer[] {
  const maxPayers = Math.min(4, memberIds.length, totalMinor);
  const payerCount = randInt(rng, 1, maxPayers);
  const chosen = memberIds.slice(0, payerCount);

  if (payerCount === 1) {
    return [{ memberId: chosen[0]!, paidMinor: totalMinor }];
  }

  let remaining = totalMinor;
  const payers: ExpensePayer[] = [];
  for (let i = 0; i < chosen.length; i++) {
    const memberId = chosen[i]!;
    if (i === chosen.length - 1) {
      payers.push({ memberId, paidMinor: remaining });
    } else {
      const minKeep = chosen.length - 1 - i;
      const maxTake = remaining - minKeep;
      const paidMinor = randInt(rng, 1, maxTake);
      payers.push({ memberId, paidMinor });
      remaining -= paidMinor;
    }
  }
  return payers;
}

function generateShares(
  rng: () => number,
  mode: SplitMode,
  totalMinor: number,
  memberIds: string[],
): ExpenseShare[] {
  switch (mode) {
    case "equal":
      return calculateExpenseShares({
        mode: "equal",
        totalMinor,
        participantIds: memberIds,
      });

    case "exact": {
      let remaining = totalMinor;
      const entries = memberIds.map((memberId, index) => {
        if (index === memberIds.length - 1) {
          return { memberId, owedMinor: remaining };
        }
        const owedMinor = randInt(rng, 0, remaining);
        remaining -= owedMinor;
        return { memberId, owedMinor };
      });
      return calculateExpenseShares({ mode: "exact", totalMinor, entries });
    }

    case "percentage": {
      let remainingBps = 10000;
      const entries = memberIds.map((memberId, index) => {
        if (index === memberIds.length - 1) {
          return { memberId, percentage: remainingBps / 100 };
        }
        const bps = randInt(rng, 0, remainingBps);
        remainingBps -= bps;
        return { memberId, percentage: bps / 100 };
      });
      return calculateExpenseShares({ mode: "percentage", totalMinor, entries });
    }

    case "shares": {
      const entries = memberIds.map((memberId, index) => ({
        memberId,
        weight:
          index === 0
            ? randInt(rng, 1, 500) / 100
            : randInt(rng, 0, 500) / 100,
      }));
      return calculateExpenseShares({ mode: "shares", totalMinor, entries });
    }

    case "adjustment": {
      // Pick any remainder R (including negative, zero, and positive),
      // compute base_i, and pick a non-negative target partition final_i (allowing 0s)
      // so adjustment_i = final_i - base_i covers both negative and positive adjustments.
      const remainder = randInt(rng, -totalMinor, 2 * totalMinor);
      const baseMap = distributeEqualMinor(remainder, memberIds);

      let remainingTarget = totalMinor;
      const entries = memberIds.map((memberId, index) => {
        const target =
          index === memberIds.length - 1
            ? remainingTarget
            : randInt(rng, 0, remainingTarget);
        remainingTarget -= target;
        const base = baseMap.get(memberId) ?? 0;
        return {
          memberId,
          adjustmentMinor: target - base,
        };
      });
      return calculateExpenseShares({ mode: "adjustment", totalMinor, entries });
    }
  }
}

describe("domain invariants property tests (10,000 randomized trials)", () => {
  it("preserves exact share sums, zero-sum net balances, simplification, and cross-group aggregation across 10,000 trials", () => {
    const rng = createRng(0x5a17_c0de);
    const TRIALS = 10000;

    for (let trial = 0; trial < TRIALS; trial++) {
      const participantCount = randInt(rng, 1, 10);
      const memberIds = Array.from({ length: participantCount }, (_, i) =>
        i === 0 ? "me" : `m${i}`,
      );

      const expenseCount = randInt(rng, 1, 3);
      const trialExpenses: Expense[] = [];
      const trialSettlements: Settlement[] = [];

      const trialGroups: Group[] =
        participantCount >= 2
          ? [
              {
                id: `grp-simp-${trial}`,
                name: "Simplified Group",
                type: "trip",
                currency: "INR",
                simplifyDebts: true,
                memberIds,
                createdAt: 1765380000000,
                updatedAt: 1765380000000,
              },
              {
                id: `grp-raw-${trial}`,
                name: "Raw Group",
                type: "flat",
                currency: "INR",
                simplifyDebts: false,
                memberIds,
                createdAt: 1765380000000,
                updatedAt: 1765380000000,
              },
            ]
          : [];

      const pickScopeGroupId = (): string | undefined => {
        if (trialGroups.length === 0) {
          return undefined;
        }
        const roll = randInt(rng, 0, 2);
        if (roll === 0) {
          return undefined;
        }
        return trialGroups[roll - 1]?.id;
      };

      for (let eIdx = 0; eIdx < expenseCount; eIdx++) {
        const currency = CURRENCIES[randInt(rng, 0, CURRENCIES.length - 1)]!;
        const mode = SPLIT_MODES[randInt(rng, 0, SPLIT_MODES.length - 1)]!;
        const totalMinor = randInt(rng, 1, 250000);
        const scopeGroupId = pickScopeGroupId();

        const payers = generatePayers(rng, totalMinor, memberIds);
        validatePayers(totalMinor, payers);

        const shares = generateShares(rng, mode, totalMinor, memberIds);

        // Invariant 1: sum(shares) === totalMinor (0-minor-unit drift)
        const shareSum = shares.reduce((sum, s) => sum + s.owedMinor, 0);
        expect(shareSum).toBe(totalMinor);

        trialExpenses.push({
          id: `exp-${trial}-${eIdx}`,
          ...(scopeGroupId !== undefined ? { groupId: scopeGroupId } : {}),
          description: `Trial ${trial}-${eIdx}`,
          totalMinor,
          currency,
          category: "general",
          date: "2026-12-10",
          splitMode: mode,
          payers,
          shares,
          isRefund: rng() < 0.2,
          createdAt: 1765380000000,
          updatedAt: 1765380000000,
        });

        // Add 0-2 partial or over-settlements in this currency
        if (participantCount >= 2) {
          const settlementCount = randInt(rng, 0, 2);
          for (let sIdx = 0; sIdx < settlementCount; sIdx++) {
            const fromIdx = randInt(rng, 0, participantCount - 1);
            const toIdx =
              (fromIdx + randInt(rng, 1, participantCount - 1)) %
              participantCount;
            const settlementGroupId = pickScopeGroupId();
            trialSettlements.push({
              id: `set-${trial}-${eIdx}-${sIdx}`,
              ...(settlementGroupId !== undefined
                ? { groupId: settlementGroupId }
                : {}),
              fromMemberId: memberIds[fromIdx]!,
              toMemberId: memberIds[toIdx]!,
              amountMinor: randInt(rng, 1, totalMinor + 5000),
              currency,
              method: "upi",
              status: "confirmed",
              confirmedAt: 1765380000000,
              updatedAt: 1765380000000,
            });
          }
        }
      }

      const buckets = calculateBalancesByCurrency(
        trialExpenses,
        trialSettlements,
      );

      for (const [currency, bucket] of Object.entries(buckets)) {
        // Invariant 2: sum(netBalances) === 0 per currency
        const netSum = Object.values(bucket.balances).reduce(
          (sum, val) => sum + val,
          0,
        );
        expect(netSum).toBe(0);

        // Invariant 3: applying simplifyCurrencyDebts transfers zeroes every member
        const transfers = simplifyCurrencyDebts(currency, bucket.balances);
        const settled: Record<string, number> = { ...bucket.balances };
        for (const transfer of transfers) {
          settled[transfer.fromMemberId] =
            (settled[transfer.fromMemberId] ?? 0) + transfer.amountMinor;
          settled[transfer.toMemberId] =
            (settled[transfer.toMemberId] ?? 0) - transfer.amountMinor;
        }

        for (const balance of Object.values(settled)) {
          expect(balance).toBe(0);
        }
      }

      // Invariant 4: cross-group aggregator prunes 0-valued entries and matches meId net per currency
      const cross = calculateCrossGroupFriendBalances(
        "me",
        trialGroups,
        trialExpenses,
        trialSettlements,
      );

      for (const currencyMap of Object.values(cross.friendBalances)) {
        const currencies = Object.keys(currencyMap);
        expect(currencies.length).toBeGreaterThan(0);
        for (const cur of currencies) {
          expect(currencyMap[cur]).not.toBe(0);
        }
      }

      for (const [currency, bucket] of Object.entries(buckets)) {
        const expectedMeNet = bucket.balances["me"] ?? 0;
        const actualMeNet = cross.totalsByCurrency[currency]?.netMinor ?? 0;
        expect(actualMeNet).toBe(expectedMeNet);
      }
    }
  }, 30_000);
});
