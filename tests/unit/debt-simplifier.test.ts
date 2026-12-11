import { describe, expect, it } from "vitest";
import type { Expense, Group, Settlement } from "../../src/database/types";
import {
  AccountingInvariantError,
  calculateBalancesByCurrency,
  calculateCrossGroupFriendBalances,
  calculateNonGroupPairwiseBalances,
  simplifyAllCurrencyDebts,
  simplifyCurrencyDebts,
} from "../../src/modules/balances";

const NOW = 1765380000000;

function makeGroup(overrides: Partial<Group> & { id: string }): Group {
  return {
    name: "Group",
    type: "trip",
    currency: "INR",
    simplifyDebts: true,
    memberIds: ["me", "alice", "bob"],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> & { id: string }): Expense {
  return {
    description: "Expense",
    totalMinor: 1000,
    currency: "INR",
    category: "food",
    date: "2026-12-10",
    splitMode: "equal",
    payers: [{ memberId: "me", paidMinor: 1000 }],
    shares: [
      { memberId: "me", owedMinor: 500 },
      { memberId: "alice", owedMinor: 500 },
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
    amountMinor: 500,
    currency: "INR",
    method: "upi",
    status: "confirmed",
    confirmedAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("simplifyCurrencyDebts", () => {
  it("collapses classic A->B 600, B->C 600 chain into single A->C 600 transfer", () => {
    // A owes 600, B is net 0 (owed 600 by A, owes 600 to C), C is owed 600
    const transfers = simplifyCurrencyDebts("INR", {
      A: -600,
      B: 0,
      C: 600,
    });

    expect(transfers).toEqual([
      { fromMemberId: "A", toMemberId: "C", amountMinor: 600, currency: "INR" },
    ]);
  });

  it("simplifies 4-person mixed IOUs deterministically and zeroes all balances", () => {
    const balances: Record<string, number> = {
      alice: -700,
      bob: -300,
      charlie: 600,
      dave: 400,
    };

    const transfers = simplifyCurrencyDebts("INR", balances);
    const after = { ...balances };
    for (const t of transfers) {
      after[t.fromMemberId] = (after[t.fromMemberId] ?? 0) + t.amountMinor;
      after[t.toMemberId] = (after[t.toMemberId] ?? 0) - t.amountMinor;
    }

    expect(after).toEqual({ alice: 0, bob: 0, charlie: 0, dave: 0 });
    expect(transfers.length).toBeLessThanOrEqual(3);
  });

  it("returns [] for already-settled groups", () => {
    expect(simplifyCurrencyDebts("INR", { me: 0, alice: 0 })).toEqual([]);
    expect(simplifyCurrencyDebts("INR", {})).toEqual([]);
  });

  it("throws AccountingInvariantError when balances are not zero-sum", () => {
    expect(() =>
      simplifyCurrencyDebts("INR", { alice: -500, bob: 400 }),
    ).toThrow(AccountingInvariantError);
  });
});

describe("simplifyAllCurrencyDebts", () => {
  it("keeps INR and USD buckets isolated without cross-netting", () => {
    const eInr = makeExpense({
      id: "e1",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });
    const eUsd = makeExpense({
      id: "e2",
      currency: "USD",
      totalMinor: 2000,
      payers: [{ memberId: "alice", paidMinor: 2000 }],
      shares: [
        { memberId: "me", owedMinor: 1000 },
        { memberId: "alice", owedMinor: 1000 },
      ],
    });

    const buckets = calculateBalancesByCurrency([eInr, eUsd], []);
    const simplified = simplifyAllCurrencyDebts(buckets);

    expect(simplified).toEqual({
      INR: [
        {
          fromMemberId: "alice",
          toMemberId: "me",
          amountMinor: 500,
          currency: "INR",
        },
      ],
      USD: [
        {
          fromMemberId: "me",
          toMemberId: "alice",
          amountMinor: 1000,
          currency: "USD",
        },
      ],
    });
  });
});

describe("calculateCrossGroupFriendBalances", () => {
  it("aggregates across 2 groups (simplified & non-simplified) plus 1 non-group expense", () => {
    const gSimplified = makeGroup({
      id: "g1",
      simplifyDebts: true,
      memberIds: ["me", "alice", "bob"],
    });
    const gRaw = makeGroup({
      id: "g2",
      simplifyDebts: false,
      memberIds: ["me", "alice", "bob"],
    });

    // Group 1 (simplified): me paid 900 split 300 each -> alice->me 300, bob->me 300
    const eG1 = makeExpense({
      id: "e-g1",
      groupId: "g1",
      currency: "INR",
      totalMinor: 900,
      payers: [{ memberId: "me", paidMinor: 900 }],
      shares: [
        { memberId: "me", owedMinor: 300 },
        { memberId: "alice", owedMinor: 300 },
        { memberId: "bob", owedMinor: 300 },
      ],
    });

    // Group 2 (non-simplified, multi-payer): me paid 600, alice paid 300; bob owes 900
    // me net = +600, alice net = +300 -> bob owes me 600 and alice 300
    const eG2 = makeExpense({
      id: "e-g2",
      groupId: "g2",
      currency: "INR",
      totalMinor: 900,
      payers: [
        { memberId: "me", paidMinor: 600 },
        { memberId: "alice", paidMinor: 300 },
      ],
      shares: [{ memberId: "bob", owedMinor: 900 }],
    });
    const sG2 = makeSettlement({
      id: "s-g2",
      groupId: "g2",
      fromMemberId: "bob",
      toMemberId: "me",
      amountMinor: 200,
      currency: "INR",
    });

    // Non-group: alice paid 1000 USD split 500/500 with me -> me owes alice 500 USD
    const eNonGroup = makeExpense({
      id: "e-ng",
      currency: "USD",
      totalMinor: 1000,
      payers: [{ memberId: "alice", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });

    const result = calculateCrossGroupFriendBalances(
      "me",
      [gSimplified, gRaw],
      [eG1, eG2, eNonGroup],
      [sG2],
    );

    // INR:
    // alice: +300 (from g1)
    // bob: +300 (from g1) + 600 (from g2) - 200 (settlement in g2) = +700
    // USD:
    // alice: -500
    expect(result.friendBalances).toEqual({
      alice: { INR: 300, USD: -500 },
      bob: { INR: 700 },
    });
    expect(result.totalsByCurrency).toEqual({
      INR: { totalOwedToMeMinor: 1000, totalIOweMinor: 0, netMinor: 1000 },
      USD: { totalOwedToMeMinor: 0, totalIOweMinor: 500, netMinor: -500 },
    });
  });

  it("preserves creditor capacities in two-debtor/two-creditor raw group expenses (simplifyDebts: false)", () => {
    const group = makeGroup({
      id: "g-2x2",
      simplifyDebts: false,
      memberIds: ["alice", "bob", "charlie", "dave"],
    });

    // alice paid 1, bob paid 1; charlie owes 1, dave owes 1
    // Creditors: alice (+1), bob (+1); Debtors: charlie (-1), dave (-1)
    const expense = makeExpense({
      id: "e-2x2",
      groupId: "g-2x2",
      currency: "INR",
      totalMinor: 2,
      payers: [
        { memberId: "alice", paidMinor: 1 },
        { memberId: "bob", paidMinor: 1 },
      ],
      shares: [
        { memberId: "charlie", owedMinor: 1 },
        { memberId: "dave", owedMinor: 1 },
      ],
    });

    const aliceView = calculateCrossGroupFriendBalances(
      "alice",
      [group],
      [expense],
      [],
    );
    const bobView = calculateCrossGroupFriendBalances(
      "bob",
      [group],
      [expense],
      [],
    );

    expect(aliceView.totalsByCurrency["INR"]).toEqual({
      totalOwedToMeMinor: 1,
      totalIOweMinor: 0,
      netMinor: 1,
    });
    expect(bobView.totalsByCurrency["INR"]).toEqual({
      totalOwedToMeMinor: 1,
      totalIOweMinor: 0,
      netMinor: 1,
    });
  });

  it("throws AccountingInvariantError when cross-group totals exceed MAX_SAFE_INTEGER", () => {
    const g1 = makeGroup({
      id: "g-big-1",
      simplifyDebts: true,
      memberIds: ["me", "alice"],
    });
    const g2 = makeGroup({
      id: "g-big-2",
      simplifyDebts: true,
      memberIds: ["me", "bob"],
    });

    const e1 = makeExpense({
      id: "e-big-1",
      groupId: "g-big-1",
      currency: "INR",
      totalMinor: Number.MAX_SAFE_INTEGER,
      payers: [{ memberId: "me", paidMinor: Number.MAX_SAFE_INTEGER }],
      shares: [{ memberId: "alice", owedMinor: Number.MAX_SAFE_INTEGER }],
    });
    const e2 = makeExpense({
      id: "e-big-2",
      groupId: "g-big-2",
      currency: "INR",
      totalMinor: 10,
      payers: [{ memberId: "me", paidMinor: 10 }],
      shares: [{ memberId: "bob", owedMinor: 10 }],
    });

    expect(() =>
      calculateCrossGroupFriendBalances("me", [g1, g2], [e1, e2], []),
    ).toThrow(AccountingInvariantError);
  });

  it("preserves __proto__ member IDs as own enumerable data properties", () => {
    const expense = makeExpense({
      id: "e-proto",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "__proto__", owedMinor: 500 },
      ],
    });

    const buckets = calculateBalancesByCurrency([expense], []);
    const balances = buckets["INR"]!.balances;
    expect(Object.hasOwn(balances, "__proto__")).toBe(true);
    expect(balances["__proto__"]).toBe(-500);

    const nonGroup = calculateNonGroupPairwiseBalances("me", [expense], []);
    expect(Object.hasOwn(nonGroup, "__proto__")).toBe(true);
    expect(nonGroup["__proto__"]).toEqual({ INR: 500 });

    const cross = calculateCrossGroupFriendBalances("me", [], [expense], []);
    expect(Object.hasOwn(cross.friendBalances, "__proto__")).toBe(true);
    expect(cross.friendBalances["__proto__"]).toEqual({ INR: 500 });
    expect(cross.totalsByCurrency["INR"]).toEqual({
      totalOwedToMeMinor: 500,
      totalIOweMinor: 0,
      netMinor: 500,
    });
  });

  it("simplifies __proto__, constructor, and toString memberIds without prototype mutation", () => {
    const balances = Object.create(null) as Record<string, number>;
    Object.defineProperty(balances, "__proto__", {
      value: -600,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(balances, "constructor", {
      value: 400,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(balances, "toString", {
      value: 200,
      enumerable: true,
      writable: true,
      configurable: true,
    });

    const transfers = simplifyCurrencyDebts("INR", balances);
    expect(transfers).toEqual([
      {
        fromMemberId: "__proto__",
        toMemberId: "constructor",
        amountMinor: 400,
        currency: "INR",
      },
      {
        fromMemberId: "__proto__",
        toMemberId: "toString",
        amountMinor: 200,
        currency: "INR",
      },
    ]);
  });

  it("allows intermediate non-group totals > MAX_SAFE_INTEGER when merged with group offsets", () => {
    const group = makeGroup({
      id: "g-offset",
      simplifyDebts: true,
      memberIds: ["me", "alice"],
    });

    // Non-group: alice owes me MAX_SAFE_INTEGER + 100 (across two expenses)
    const ng1 = makeExpense({
      id: "ng-1",
      currency: "INR",
      totalMinor: Number.MAX_SAFE_INTEGER,
      payers: [{ memberId: "me", paidMinor: Number.MAX_SAFE_INTEGER }],
      shares: [{ memberId: "alice", owedMinor: Number.MAX_SAFE_INTEGER }],
    });
    const ng2 = makeExpense({
      id: "ng-2",
      currency: "INR",
      totalMinor: 100,
      payers: [{ memberId: "me", paidMinor: 100 }],
      shares: [{ memberId: "alice", owedMinor: 100 }],
    });

    // Group: me owes alice 200 -> final merged balance = MAX_SAFE_INTEGER - 100
    const gExp = makeExpense({
      id: "g-1",
      groupId: "g-offset",
      currency: "INR",
      totalMinor: 200,
      payers: [{ memberId: "alice", paidMinor: 200 }],
      shares: [{ memberId: "me", owedMinor: 200 }],
    });

    const result = calculateCrossGroupFriendBalances(
      "me",
      [group],
      [ng1, ng2, gExp],
      [],
    );

    expect(result.friendBalances["alice"]).toEqual({
      INR: Number.MAX_SAFE_INTEGER - 100,
    });
  });

  it("does not reject simplified groups whose combined totalSpendMinor exceeds MAX_SAFE_INTEGER", () => {
    const group = makeGroup({
      id: "g-high-spend",
      simplifyDebts: true,
      memberIds: ["me", "alice"],
    });

    const e1 = makeExpense({
      id: "e-hs-1",
      groupId: "g-high-spend",
      currency: "INR",
      totalMinor: Number.MAX_SAFE_INTEGER,
      payers: [{ memberId: "me", paidMinor: Number.MAX_SAFE_INTEGER }],
      shares: [{ memberId: "alice", owedMinor: Number.MAX_SAFE_INTEGER }],
    });
    const e2 = makeExpense({
      id: "e-hs-2",
      groupId: "g-high-spend",
      currency: "INR",
      totalMinor: Number.MAX_SAFE_INTEGER,
      payers: [{ memberId: "alice", paidMinor: Number.MAX_SAFE_INTEGER }],
      shares: [{ memberId: "me", owedMinor: Number.MAX_SAFE_INTEGER }],
    });

    const result = calculateCrossGroupFriendBalances(
      "me",
      [group],
      [e1, e2],
      [],
    );
    expect(result.friendBalances).toEqual({});
    expect(result.totalsByCurrency).toEqual({});
  });

  it("sorts debtors canonically so share insertion order cannot alter creditor allocations", () => {
    const group = makeGroup({
      id: "g-order",
      simplifyDebts: false,
      memberIds: ["alice", "bob", "charlie", "dave"],
    });

    const expOrderA = makeExpense({
      id: "e-order-a",
      groupId: "g-order",
      currency: "INR",
      totalMinor: 2,
      payers: [
        { memberId: "alice", paidMinor: 1 },
        { memberId: "bob", paidMinor: 1 },
      ],
      shares: [
        { memberId: "charlie", owedMinor: 1 },
        { memberId: "dave", owedMinor: 1 },
      ],
    });

    const expOrderB = makeExpense({
      ...expOrderA,
      id: "e-order-b",
      shares: [
        { memberId: "dave", owedMinor: 1 },
        { memberId: "charlie", owedMinor: 1 },
      ],
    });

    const viewA = calculateCrossGroupFriendBalances(
      "alice",
      [group],
      [expOrderA],
      [],
    );
    const viewB = calculateCrossGroupFriendBalances(
      "alice",
      [group],
      [expOrderB],
      [],
    );

    expect(viewA).toEqual(viewB);
  });

  it("excludes soft-deleted groups and prunes zero-net currencies and empty friends", () => {
    const activeGroup = makeGroup({
      id: "g-active",
      simplifyDebts: true,
      memberIds: ["me", "alice"],
    });
    const deletedGroup = makeGroup({
      id: "g-deleted",
      simplifyDebts: true,
      memberIds: ["me", "bob"],
      deletedAt: NOW,
    });

    // Non-group: alice owes me 500 INR
    const ngExpense = makeExpense({
      id: "ng-cancel",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });
    // Active group: me owes alice 500 INR -> net with alice is 0 (pruned)
    const gActiveExpense = makeExpense({
      id: "g-cancel",
      groupId: "g-active",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "alice", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });
    // Deleted group: bob owes me 500 INR -> ignored
    const gDeletedExpense = makeExpense({
      id: "g-del-exp",
      groupId: "g-deleted",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "bob", owedMinor: 500 },
      ],
    });

    const result = calculateCrossGroupFriendBalances(
      "me",
      [activeGroup, deletedGroup],
      [ngExpense, gActiveExpense, gDeletedExpense],
      [],
    );

    expect(result.friendBalances).toEqual({});
    expect(result.totalsByCurrency).toEqual({});
  });

  it("reconciles multi-payer non-group expenses with calculateBalancesByCurrency", () => {
    const ngMultiPayer = makeExpense({
      id: "ng-mp",
      currency: "INR",
      totalMinor: 1000,
      payers: [
        { memberId: "me", paidMinor: 700 },
        { memberId: "alice", paidMinor: 300 },
      ],
      shares: [
        { memberId: "me", owedMinor: 500 },
        { memberId: "alice", owedMinor: 500 },
      ],
    });

    const buckets = calculateBalancesByCurrency([ngMultiPayer], []);
    const cross = calculateCrossGroupFriendBalances("me", [], [ngMultiPayer], []);

    expect(cross.totalsByCurrency["INR"]?.netMinor).toBe(
      buckets["INR"]?.balances["me"],
    );
    expect(cross.friendBalances["alice"]).toEqual({ INR: 200 });
  });

  it("compares simplifyDebts enabled vs disabled on a 3-person chain (alice pays 600 for me, bob pays 600 for alice)", () => {
    const simplifiedGroup = makeGroup({
      id: "g-chain-simp",
      simplifyDebts: true,
      memberIds: ["me", "alice", "bob"],
    });
    const rawGroup = makeGroup({
      id: "g-chain-raw",
      simplifyDebts: false,
      memberIds: ["me", "alice", "bob"],
    });

    const buildExpenses = (groupId: string) => [
      makeExpense({
        id: `e1-${groupId}`,
        groupId,
        currency: "INR",
        totalMinor: 600,
        payers: [{ memberId: "alice", paidMinor: 600 }],
        shares: [{ memberId: "me", owedMinor: 600 }],
      }),
      makeExpense({
        id: `e2-${groupId}`,
        groupId,
        currency: "INR",
        totalMinor: 600,
        payers: [{ memberId: "bob", paidMinor: 600 }],
        shares: [{ memberId: "alice", owedMinor: 600 }],
      }),
    ];

    const simplifiedResult = calculateCrossGroupFriendBalances(
      "me",
      [simplifiedGroup],
      buildExpenses(simplifiedGroup.id),
      [],
    );
    expect(simplifiedResult.friendBalances).toEqual({
      bob: { INR: -600 },
    });
    expect("alice" in simplifiedResult.friendBalances).toBe(false);

    const rawResult = calculateCrossGroupFriendBalances(
      "me",
      [rawGroup],
      buildExpenses(rawGroup.id),
      [],
    );
    expect(rawResult.friendBalances).toEqual({
      alice: { INR: -600 },
    });
    expect("bob" in rawResult.friendBalances).toBe(false);
  });

  it("retains group nets and transfers as bigint before merging with non-group offsets", () => {
    const group = makeGroup({
      id: "g-bigint-merge",
      simplifyDebts: true,
      memberIds: ["me", "alice"],
    });

    // Group: alice owes me MAX_SAFE_INTEGER + 500
    const g1 = makeExpense({
      id: "g-big-1",
      groupId: "g-bigint-merge",
      currency: "INR",
      totalMinor: Number.MAX_SAFE_INTEGER,
      payers: [{ memberId: "me", paidMinor: Number.MAX_SAFE_INTEGER }],
      shares: [{ memberId: "alice", owedMinor: Number.MAX_SAFE_INTEGER }],
    });
    const g2 = makeExpense({
      id: "g-big-2",
      groupId: "g-bigint-merge",
      currency: "INR",
      totalMinor: 500,
      payers: [{ memberId: "me", paidMinor: 500 }],
      shares: [{ memberId: "alice", owedMinor: 500 }],
    });

    // Non-group: me owes alice 1000 -> final merged balance = MAX_SAFE_INTEGER - 500
    const ng = makeExpense({
      id: "ng-offset",
      currency: "INR",
      totalMinor: 1000,
      payers: [{ memberId: "alice", paidMinor: 1000 }],
      shares: [{ memberId: "me", owedMinor: 1000 }],
    });

    const result = calculateCrossGroupFriendBalances(
      "me",
      [group],
      [g1, g2, ng],
      [],
    );
    expect(result.friendBalances["alice"]).toEqual({
      INR: Number.MAX_SAFE_INTEGER - 500,
    });
  });
});
