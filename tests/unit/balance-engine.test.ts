import { describe, expect, it } from "vitest";
import type { Expense, Settlement } from "../../src/database/types";
import {
  AccountingInvariantError,
  calculateBalancesByCurrency,
  calculateGroupBalances,
  calculateNonGroupPairwiseBalances,
} from "../../src/modules/balances/balanceEngine";

const NOW = 1765380000000;

function makeExpense(overrides: Partial<Expense> & { id: string }): Expense {
  return {
    description: "Test Expense",
    totalMinor: 10000,
    currency: "INR",
    category: "food",
    date: "2026-12-10",
    splitMode: "equal",
    payers: [{ memberId: "me", paidMinor: 10000 }],
    shares: [
      { memberId: "me", owedMinor: 5000 },
      { memberId: "alice", owedMinor: 5000 },
    ],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeSettlement(
  overrides: Partial<Settlement> & { id: string },
): Settlement {
  return {
    fromMemberId: "alice",
    toMemberId: "me",
    amountMinor: 5000,
    currency: "INR",
    method: "upi",
    status: "confirmed",
    confirmedAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("calculateBalancesByCurrency", () => {
  it("computes single-payer and multi-payer net balances and totalSpendMinor", () => {
    const e1 = makeExpense({
      id: "e1",
      totalMinor: 10000,
      payers: [{ memberId: "me", paidMinor: 10000 }],
      shares: [
        { memberId: "me", owedMinor: 5000 },
        { memberId: "alice", owedMinor: 5000 },
      ],
    });
    const e2 = makeExpense({
      id: "e2",
      totalMinor: 10000,
      payers: [
        { memberId: "me", paidMinor: 7000 },
        { memberId: "alice", paidMinor: 3000 },
      ],
      shares: [
        { memberId: "me", owedMinor: 5000 },
        { memberId: "alice", owedMinor: 5000 },
      ],
    });

    const result = calculateBalancesByCurrency([e1, e2], []);
    expect(result["INR"]).toEqual({
      currency: "INR",
      balances: {
        me: 7000,
        alice: -7000,
      },
      totalSpendMinor: 20000,
    });
  });

  it("handles refunds in net balances without adding to totalSpendMinor", () => {
    const expense = makeExpense({
      id: "e1",
      totalMinor: 10000,
      payers: [{ memberId: "me", paidMinor: 10000 }],
      shares: [
        { memberId: "me", owedMinor: 5000 },
        { memberId: "alice", owedMinor: 5000 },
      ],
    });
    // Refund: alice returns 2000 to me (payer = alice, share = me)
    const refund = makeExpense({
      id: "e2",
      description: "Partial Refund",
      totalMinor: 2000,
      isRefund: true,
      payers: [{ memberId: "alice", paidMinor: 2000 }],
      shares: [{ memberId: "me", owedMinor: 2000 }],
    });

    const result = calculateBalancesByCurrency([expense, refund], []);
    expect(result["INR"]).toEqual({
      currency: "INR",
      balances: {
        me: 3000,
        alice: -3000,
      },
      totalSpendMinor: 10000,
    });
  });

  it("ignores soft-deleted expenses and soft-deleted settlements", () => {
    const active = makeExpense({ id: "e1" });
    const deletedExpense = makeExpense({
      id: "e2",
      totalMinor: 90000,
      payers: [{ memberId: "alice", paidMinor: 90000 }],
      shares: [
        { memberId: "me", owedMinor: 45000 },
        { memberId: "alice", owedMinor: 45000 },
      ],
      deletedAt: NOW,
    });
    const deletedSettlement = makeSettlement({
      id: "s1",
      amountMinor: 5000,
      deletedAt: NOW,
    });

    const result = calculateBalancesByCurrency(
      [active, deletedExpense],
      [deletedSettlement],
    );
    expect(result["INR"]).toEqual({
      currency: "INR",
      balances: {
        me: 5000,
        alice: -5000,
      },
      totalSpendMinor: 10000,
    });
  });

  it("applies partial and full settlements accurately", () => {
    const expense = makeExpense({ id: "e1", totalMinor: 10000 });
    const partial = makeSettlement({ id: "s1", amountMinor: 3000 });

    const afterPartial = calculateBalancesByCurrency([expense], [partial]);
    expect(afterPartial["INR"]?.balances).toEqual({
      me: 2000,
      alice: -2000,
    });

    const remaining = makeSettlement({ id: "s2", amountMinor: 2000 });
    const afterFull = calculateBalancesByCurrency(
      [expense],
      [partial, remaining],
    );
    expect(afterFull["INR"]?.balances).toEqual({
      me: 0,
      alice: 0,
    });
  });

  it("isolates multiple currencies (INR and USD) with zero cross-netting", () => {
    const inrExpense = makeExpense({
      id: "e-inr",
      currency: "INR",
      totalMinor: 10000,
      payers: [{ memberId: "me", paidMinor: 10000 }],
      shares: [
        { memberId: "me", owedMinor: 5000 },
        { memberId: "alice", owedMinor: 5000 },
      ],
    });
    const usdExpense = makeExpense({
      id: "e-usd",
      currency: "USD",
      totalMinor: 4000,
      payers: [{ memberId: "alice", paidMinor: 4000 }],
      shares: [
        { memberId: "me", owedMinor: 2000 },
        { memberId: "alice", owedMinor: 2000 },
      ],
    });

    const result = calculateBalancesByCurrency([inrExpense, usdExpense], []);
    expect(Object.keys(result).sort()).toEqual(["INR", "USD"]);
    expect(result["INR"]).toEqual({
      currency: "INR",
      balances: { me: 5000, alice: -5000 },
      totalSpendMinor: 10000,
    });
    expect(result["USD"]).toEqual({
      currency: "USD",
      balances: { alice: 2000, me: -2000 },
      totalSpendMinor: 4000,
    });
  });

  it("throws AccountingInvariantError when zero-sum invariant is violated", () => {
    const malformedExpense = makeExpense({
      id: "e-bad",
      totalMinor: 10000,
      payers: [{ memberId: "me", paidMinor: 10000 }],
      shares: [
        { memberId: "me", owedMinor: 4000 },
        { memberId: "alice", owedMinor: 4000 },
      ],
    });

    expect(() => calculateBalancesByCurrency([malformedExpense], [])).toThrow(
      AccountingInvariantError,
    );
  });
});

describe("calculateGroupBalances", () => {
  it("scopes strictly to the requested groupId", () => {
    const g1Expense = makeExpense({ id: "e1", groupId: "g1" });
    const g2Expense = makeExpense({
      id: "e2",
      groupId: "g2",
      totalMinor: 20000,
      payers: [{ memberId: "alice", paidMinor: 20000 }],
      shares: [
        { memberId: "me", owedMinor: 10000 },
        { memberId: "alice", owedMinor: 10000 },
      ],
    });
    const nonGroupExpense = makeExpense({ id: "e3" });
    const g1Settlement = makeSettlement({
      id: "s1",
      groupId: "g1",
      amountMinor: 2000,
    });

    const result = calculateGroupBalances(
      "g1",
      [g1Expense, g2Expense, nonGroupExpense],
      [g1Settlement],
    );
    expect(result["INR"]).toEqual({
      currency: "INR",
      balances: { me: 3000, alice: -3000 },
      totalSpendMinor: 10000,
    });
  });
});

describe("calculateNonGroupPairwiseBalances", () => {
  it("computes non-group 1-to-1 balances from meId perspective across currencies", () => {
    // Non-group: alice owes me 5000 INR
    const eAlice = makeExpense({
      id: "e1",
      currency: "INR",
      totalMinor: 10000,
      payers: [{ memberId: "me", paidMinor: 10000 }],
      shares: [
        { memberId: "me", owedMinor: 5000 },
        { memberId: "alice", owedMinor: 5000 },
      ],
    });
    // Non-group: me owes bob 2000 USD
    const eBob = makeExpense({
      id: "e2",
      currency: "USD",
      totalMinor: 4000,
      payers: [{ memberId: "bob", paidMinor: 4000 }],
      shares: [
        { memberId: "me", owedMinor: 2000 },
        { memberId: "bob", owedMinor: 2000 },
      ],
    });
    // Group expense should be ignored
    const groupExpense = makeExpense({
      id: "e3",
      groupId: "g1",
      currency: "INR",
      totalMinor: 50000,
      payers: [{ memberId: "me", paidMinor: 50000 }],
      shares: [
        { memberId: "me", owedMinor: 25000 },
        { memberId: "alice", owedMinor: 25000 },
      ],
    });
    // Non-group settlement: alice pays me 2000 INR
    const sAlice = makeSettlement({
      id: "s1",
      fromMemberId: "alice",
      toMemberId: "me",
      amountMinor: 2000,
      currency: "INR",
    });

    const pairwise = calculateNonGroupPairwiseBalances(
      "me",
      [eAlice, eBob, groupExpense],
      [sAlice],
    );

    expect(pairwise).toEqual({
      alice: { INR: 3000 },
      bob: { USD: -2000 },
    });
  });

  it("allocates multi-participant non-group expenses pairwise without misattributing third-party debts", () => {
    const threeWayNonGroup = makeExpense({
      id: "e-3way",
      currency: "INR",
      totalMinor: 900,
      payers: [{ memberId: "alice", paidMinor: 900 }],
      shares: [
        { memberId: "me", owedMinor: 300 },
        { memberId: "alice", owedMinor: 300 },
        { memberId: "bob", owedMinor: 300 },
      ],
    });

    expect(
      calculateNonGroupPairwiseBalances("me", [threeWayNonGroup], []),
    ).toEqual({
      alice: { INR: -300 },
    });
  });

  it("handles __proto__, constructor, and toString memberIds without prototype pollution", () => {
    const expense = makeExpense({
      id: "e-proto-keys",
      currency: "INR",
      totalMinor: 1200,
      payers: [{ memberId: "constructor", paidMinor: 1200 }],
      shares: [
        { memberId: "__proto__", owedMinor: 400 },
        { memberId: "constructor", owedMinor: 400 },
        { memberId: "toString", owedMinor: 400 },
      ],
    });

    const buckets = calculateBalancesByCurrency([expense], []);
    const balances = buckets["INR"]!.balances;

    expect(Object.getPrototypeOf(balances)).toBeNull();
    expect(Object.hasOwn(balances, "__proto__")).toBe(true);
    expect(Object.hasOwn(balances, "constructor")).toBe(true);
    expect(Object.hasOwn(balances, "toString")).toBe(true);
    expect(balances["__proto__"]).toBe(-400);
    expect(balances["constructor"]).toBe(800);
    expect(balances["toString"]).toBe(-400);
  });

  it("flips sign on over-settlement while preserving zero-sum invariant", () => {
    const expense = makeExpense({
      id: "e-over",
      totalMinor: 1000,
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });
    const overSettlement = makeSettlement({
      id: "s-over",
      fromMemberId: "alice",
      toMemberId: "me",
      amountMinor: 800,
    });

    const buckets = calculateBalancesByCurrency([expense], [overSettlement]);
    expect(buckets["INR"]?.balances).toEqual({
      me: -300,
      alice: 300,
    });
  });
});
