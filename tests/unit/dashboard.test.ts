import { describe, expect, it } from "vitest";
import type {
  Expense,
  Friend,
  Group,
  Settlement,
} from "../../src/database/types";
import {
  buildDashboardViewModel,
  buildGroupTextSummary,
  searchLedger,
} from "../../src/modules/dashboard";

const TS = 1_765_400_000_000; // 2025-12-10-ish UTC

function makeFriend(overrides: Partial<Friend> & { id: string; name: string }): Friend {
  return {
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeGroup(overrides: Partial<Group> & { id: string; name: string }): Group {
  return {
    type: "trip",
    currency: "INR",
    simplifyDebts: true,
    memberIds: ["me", "priya"],
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeExpense(
  overrides: Partial<Expense> & {
    id: string;
    totalMinor: number;
    payers: Expense["payers"];
    shares: Expense["shares"];
  },
): Expense {
  return {
    description: "Expense",
    currency: "INR",
    category: "food",
    date: "2026-12-10",
    splitMode: "exact",
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeSettlement(
  overrides: Partial<Settlement> & {
    id: string;
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
  },
): Settlement {
  return {
    currency: "INR",
    method: "upi",
    status: "confirmed",
    confirmedAt: Date.UTC(2026, 11, 9, 10, 0, 0),
    updatedAt: TS,
    ...overrides,
  };
}

describe("buildDashboardViewModel", () => {
  it("orders KPIs with defaultCurrency first, isolates currencies, and derives group cards", () => {
    const priya = makeFriend({ id: "priya", name: "Priya Sharma" });
    const rohan = makeFriend({ id: "rohan", name: "Rohan Verma" });

    const gGoa = makeGroup({
      id: "g-goa",
      name: "Goa Road Trip 2026",
      memberIds: ["me", "priya"],
    });
    const gFlat = makeGroup({
      id: "g-flat",
      name: "Koramangala Flat 4B",
      type: "flat",
      memberIds: ["me", "rohan"],
    });
    const gTokyo = makeGroup({
      id: "g-tokyo",
      name: "Tokyo Weekend",
      currency: "USD",
      memberIds: ["me", "priya"],
    });
    const gSettled = makeGroup({
      id: "g-settled",
      name: "Settled Coffee",
      memberIds: ["me", "rohan"],
    });
    const gDeleted = makeGroup({
      id: "g-deleted",
      name: "Old Trip",
      deletedAt: TS + 1,
    });

    const expenses: Expense[] = [
      // Goa: Priya owes me 3450 INR
      makeExpense({
        id: "e1",
        groupId: "g-goa",
        description: "Baga Beach Shack Dinner",
        totalMinor: 690000,
        payers: [{ memberId: "me", paidMinor: 690000 }],
        shares: [
          { memberId: "me", owedMinor: 345000 },
          { memberId: "priya", owedMinor: 345000 },
        ],
      }),
      // Flat: I owe Rohan 1200 INR
      makeExpense({
        id: "e2",
        groupId: "g-flat",
        description: "Electricity & Broadband",
        totalMinor: 120000,
        payers: [{ memberId: "rohan", paidMinor: 120000 }],
        shares: [{ memberId: "me", owedMinor: 120000 }],
      }),
      // Tokyo: Priya owes me $45.00 USD
      makeExpense({
        id: "e3",
        groupId: "g-tokyo",
        description: "Shinjuku Ramen",
        currency: "USD",
        totalMinor: 4500,
        payers: [{ memberId: "me", paidMinor: 4500 }],
        shares: [{ memberId: "priya", owedMinor: 4500 }],
      }),
      // Soft-deleted expense must be ignored
      makeExpense({
        id: "e-del",
        groupId: "g-settled",
        description: "Deleted",
        totalMinor: 99900,
        payers: [{ memberId: "me", paidMinor: 99900 }],
        shares: [{ memberId: "rohan", owedMinor: 99900 }],
        deletedAt: TS + 5,
      }),
    ];

    const vm = buildDashboardViewModel({
      meId: "me",
      defaultCurrency: "INR",
      friends: [priya, rohan],
      groups: [gGoa, gFlat, gTokyo, gSettled, gDeleted],
      expenses,
      settlements: [],
    });

    expect(vm.kpis).toEqual([
      {
        currency: "INR",
        owedToMeMinor: 345000,
        iOweMinor: 120000,
        netMinor: 225000,
      },
      {
        currency: "USD",
        owedToMeMinor: 4500,
        iOweMinor: 0,
        netMinor: 4500,
      },
    ]);

    expect(vm.activeGroupCards).toHaveLength(4);
    expect(vm.groupsOwedToMeCount).toBe(2);
    expect(vm.groupsIOweCount).toBe(1);
    expect(vm.settledGroupCount).toBe(1);

    const goaCard = vm.activeGroupCards.find((c) => c.group.id === "g-goa");
    expect(goaCard?.myBalancesByCurrency).toEqual({ INR: 345000 });

    const settledCard = vm.activeGroupCards.find(
      (c) => c.group.id === "g-settled",
    );
    expect(settledCard?.myBalancesByCurrency).toEqual({});
  });

  it("sorts mixed expenses and settlements newest-first and computes myImpactMinor accurately", () => {
    const priya = makeFriend({ id: "priya", name: "Priya Sharma" });
    const rohan = makeFriend({ id: "rohan", name: "Rohan Verma" });
    const group = makeGroup({
      id: "g1",
      name: "Goa Trip",
      memberIds: ["me", "priya", "rohan"],
    });

    const expenses: Expense[] = [
      // Creditor: paid 1000, owed 400 -> +600
      makeExpense({
        id: "e-creditor",
        groupId: "g1",
        description: "Dinner",
        date: "2026-12-11",
        updatedAt: TS + 100,
        totalMinor: 1000,
        payers: [{ memberId: "me", paidMinor: 1000 }],
        shares: [
          { memberId: "me", owedMinor: 400 },
          { memberId: "priya", owedMinor: 600 },
        ],
      }),
      // Not involved: null impact
      makeExpense({
        id: "e-third",
        groupId: "g1",
        description: "Taxi",
        date: "2026-12-10",
        updatedAt: TS + 200,
        totalMinor: 500,
        payers: [{ memberId: "priya", paidMinor: 500 }],
        shares: [{ memberId: "rohan", owedMinor: 500 }],
      }),
      // Debtor: paid 0, owed 300 -> -300
      makeExpense({
        id: "e-debtor",
        groupId: "g1",
        description: "Coffee",
        date: "2026-12-08",
        updatedAt: TS + 50,
        totalMinor: 300,
        payers: [{ memberId: "priya", paidMinor: 300 }],
        shares: [{ memberId: "me", owedMinor: 300 }],
      }),
    ];

    const settlements: Settlement[] = [
      makeSettlement({
        id: "s1",
        fromMemberId: "priya",
        toMemberId: "me",
        amountMinor: 800,
        confirmedAt: Date.UTC(2026, 11, 10, 18, 0, 0),
      }),
    ];

    const vm = buildDashboardViewModel({
      meId: "me",
      defaultCurrency: "INR",
      friends: [priya, rohan],
      groups: [group],
      expenses,
      settlements,
    });

    expect(vm.recentActivity.map((item) => item.id)).toEqual([
      "e-creditor",
      "s1", // 2026-12-10 with newer sortTimestamp (Date.UTC 2026-12-10 > TS)
      "e-third",
      "e-debtor",
    ]);

    expect(vm.recentActivity[0]?.myImpactMinor).toBe(600);
    expect(vm.recentActivity[1]?.kind).toBe("settlement");
    expect(vm.recentActivity[1]?.myImpactMinor).toBe(800);
    expect(vm.recentActivity[2]?.myImpactMinor).toBeNull();
    expect(vm.recentActivity[3]?.myImpactMinor).toBe(-300);
  });
});

describe("searchLedger", () => {
  it("matches notes, categories, group names, friend names, and upiRef while excluding soft-deleted records", () => {
    const priya = makeFriend({ id: "priya", name: "Priya Sharma" });
    const rohan = makeFriend({ id: "rohan", name: "Rohan Verma" });
    const group = makeGroup({ id: "g1", name: "Manali Trip" });

    const expenses: Expense[] = [
      makeExpense({
        id: "e1",
        groupId: "g1",
        description: "Hotel Booking",
        category: "stay",
        note: "Includes breakfast buffet",
        date: "2026-12-10",
        totalMinor: 2000,
        payers: [{ memberId: "me", paidMinor: 2000 }],
        shares: [{ memberId: "priya", owedMinor: 2000 }],
      }),
      makeExpense({
        id: "e-del",
        description: "Deleted Buffet",
        note: "buffet",
        totalMinor: 1000,
        payers: [{ memberId: "me", paidMinor: 1000 }],
        shares: [{ memberId: "rohan", owedMinor: 1000 }],
        deletedAt: TS + 1,
      }),
    ];

    const settlements: Settlement[] = [
      makeSettlement({
        id: "s1",
        groupId: "g1",
        fromMemberId: "priya",
        toMemberId: "me",
        amountMinor: 1500,
        upiRef: "434512345678",
      }),
      makeSettlement({
        id: "s-del",
        fromMemberId: "rohan",
        toMemberId: "me",
        amountMinor: 500,
        upiRef: "434512345678",
        deletedAt: TS + 2,
      }),
    ];

    expect(
      searchLedger("   ", {
        meId: "me",
        meName: "Aarav",
        friends: [priya, rohan],
        groups: [group],
        expenses,
        settlements,
      }),
    ).toEqual({ expenses: [], settlements: [] });

    const byNote = searchLedger("BUFFET", {
      meId: "me",
      meName: "Aarav",
      friends: [priya, rohan],
      groups: [group],
      expenses,
      settlements,
    });
    expect(byNote.expenses.map((e) => e.id)).toEqual(["e1"]);

    const byRrn = searchLedger("43451234", {
      meId: "me",
      meName: "Aarav",
      friends: [priya, rohan],
      groups: [group],
      expenses,
      settlements,
    });
    expect(byRrn.settlements.map((s) => s.id)).toEqual(["s1"]);

    const byFriend = searchLedger("priya", {
      meId: "me",
      meName: "Aarav",
      friends: [priya, rohan],
      groups: [group],
      expenses,
      settlements,
    });
    expect(byFriend.expenses.map((e) => e.id)).toEqual(["e1"]);
    expect(byFriend.settlements.map((s) => s.id)).toEqual(["s1"]);
  });
});

describe("buildGroupTextSummary", () => {
  it("formats WhatsApp-ready summary with UPI ID only for valid INR payees and skips refunds from total spend", () => {
    const priya = makeFriend({
      id: "priya",
      name: "Priya",
      upiVpa: "priya@okicici",
    });
    const rohan = makeFriend({ id: "rohan", name: "Rohan" });
    const group = makeGroup({
      id: "g1",
      name: "Goa Road Trip",
      memberIds: ["me", "priya", "rohan"],
    });

    const expenses: Expense[] = [
      makeExpense({
        id: "e1",
        groupId: "g1",
        totalMinor: 1240000,
        payers: [{ memberId: "priya", paidMinor: 1240000 }],
        shares: [{ memberId: "rohan", owedMinor: 1240000 }],
      }),
      // Refund should not increase Total Spend
      makeExpense({
        id: "e-refund",
        groupId: "g1",
        totalMinor: 1120000,
        isRefund: true,
        payers: [{ memberId: "rohan", paidMinor: 1120000 }],
        shares: [{ memberId: "priya", owedMinor: 1120000 }],
      }),
    ];

    const summary = buildGroupTextSummary({
      group,
      meId: "me",
      meName: "Aarav",
      friends: [priya, rohan],
      expenses,
      settlements: [],
    });

    expect(summary).toContain("Goa Road Trip — Untangle Summary");
    expect(summary).toContain("Total Spend: ₹12,400.00");
    expect(summary).toContain(
      "- Rohan owes Priya: ₹1,200.00 (UPI: priya@okicici)",
    );
    expect(summary).toContain(
      "Tracked offline with Untangle (no account required).",
    );
  });

  it("omits UPI ID for non-INR currencies or missing VPAs and handles all-settled groups", () => {
    const priya = makeFriend({
      id: "priya",
      name: "Priya",
      upiVpa: "priya@okicici",
    });
    const usdGroup = makeGroup({
      id: "g-usd",
      name: "Tokyo Weekend",
      currency: "USD",
      memberIds: ["me", "priya"],
    });

    const usdSummary = buildGroupTextSummary({
      group: usdGroup,
      meId: "me",
      meName: "Aarav",
      friends: [priya],
      expenses: [
        makeExpense({
          id: "e1",
          groupId: "g-usd",
          currency: "USD",
          totalMinor: 4500,
          payers: [{ memberId: "priya", paidMinor: 4500 }],
          shares: [{ memberId: "me", owedMinor: 4500 }],
        }),
      ],
      settlements: [],
    });

    expect(usdSummary).toContain("- Aarav owes Priya: $45.00");
    expect(usdSummary).not.toContain("(UPI:");

    const settledSummary = buildGroupTextSummary({
      group: usdGroup,
      meId: "me",
      meName: "Aarav",
      friends: [priya],
      expenses: [],
      settlements: [],
    });

    expect(settledSummary).toContain("All settled up!");
  });
});
