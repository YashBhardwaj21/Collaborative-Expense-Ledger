import { describe, expect, it } from "vitest";
import type { Expense, Group, Settlement } from "../../src/database/types";
import { AccountingInvariantError } from "../../src/modules/balances";
import { buildSettlementTransferQueue } from "../../src/modules/settlements/transferQueue";

const TS = 1_700_000_000_000;

function makeGroup(overrides: Partial<Group> & { id: string }): Group {
  return {
    name: "Group",
    type: "trip",
    currency: "INR",
    simplifyDebts: true,
    memberIds: ["me", "alice", "bob"],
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
    category: "Food",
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
    confirmedAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

describe("buildSettlementTransferQueue", () => {
  it("simplifies chain debt in simplified groups and exposes metadata", () => {
    const group = makeGroup({
      id: "g1",
      simplifyDebts: true,
      memberIds: ["me", "alice", "bob"],
    });
    const expenses: Expense[] = [
      // alice pays 600 for me (me owes alice 600)
      makeExpense({
        id: "e1",
        groupId: "g1",
        totalMinor: 600,
        payers: [{ memberId: "alice", paidMinor: 600 }],
        shares: [{ memberId: "me", owedMinor: 600 }],
      }),
      // bob pays 600 for alice (alice owes bob 600)
      makeExpense({
        id: "e2",
        groupId: "g1",
        totalMinor: 600,
        payers: [{ memberId: "bob", paidMinor: 600 }],
        shares: [{ memberId: "alice", owedMinor: 600 }],
      }),
    ];

    const result = buildSettlementTransferQueue({
      scope: { type: "group", groupId: "g1" },
      meId: "me",
      groups: [group],
      expenses,
      settlements: [],
    });

    expect(result.simplifyDebts).toBe(true);
    expect(result.rawObligationCount).toBe(2);
    expect(result.transferCount).toBe(1);
    expect(result.transfersByCurrency.INR).toEqual([
      {
        id: "group:g1:INR:me->bob",
        groupId: "g1",
        fromMemberId: "me",
        toMemberId: "bob",
        amountMinor: 600,
        currency: "INR",
      },
    ]);
  });

  it("preserves raw pairwise obligations when simplifyDebts is false and nets opposing direct IOUs", () => {
    const group = makeGroup({
      id: "g1",
      simplifyDebts: false,
      memberIds: ["me", "alice", "bob"],
    });
    const expenses: Expense[] = [
      // me owes alice 600
      makeExpense({
        id: "e1",
        groupId: "g1",
        totalMinor: 600,
        payers: [{ memberId: "alice", paidMinor: 600 }],
        shares: [{ memberId: "me", owedMinor: 600 }],
      }),
      // alice owes me 200 -> net me->alice = 400
      makeExpense({
        id: "e2",
        groupId: "g1",
        totalMinor: 200,
        payers: [{ memberId: "me", paidMinor: 200 }],
        shares: [{ memberId: "alice", owedMinor: 200 }],
      }),
      // bob pays 600 for alice -> alice owes bob 600
      makeExpense({
        id: "e3",
        groupId: "g1",
        totalMinor: 600,
        payers: [{ memberId: "bob", paidMinor: 600 }],
        shares: [{ memberId: "alice", owedMinor: 600 }],
      }),
    ];

    const result = buildSettlementTransferQueue({
      scope: { type: "group", groupId: "g1" },
      meId: "me",
      groups: [group],
      expenses,
      settlements: [],
    });

    expect(result.simplifyDebts).toBe(false);
    expect(result.rawObligationCount).toBe(2);
    expect(result.transferCount).toBe(2);
    expect(result.transfersByCurrency.INR).toEqual([
      // fromMemberId === meId first
      {
        id: "group:g1:INR:me->alice",
        groupId: "g1",
        fromMemberId: "me",
        toMemberId: "alice",
        amountMinor: 400,
        currency: "INR",
      },
      // third-party transfer after me transfers
      {
        id: "group:g1:INR:alice->bob",
        groupId: "g1",
        fromMemberId: "alice",
        toMemberId: "bob",
        amountMinor: 600,
        currency: "INR",
      },
    ]);
  });

  it("keeps INR and USD strictly separated and sorts rows deterministically", () => {
    const group = makeGroup({
      id: "g1",
      simplifyDebts: true,
      memberIds: ["me", "alice", "bob", "charlie"],
    });
    const expenses: Expense[] = [
      // INR: me owes alice 500, me owes bob 1200, charlie owes me 900
      makeExpense({
        id: "e1",
        groupId: "g1",
        currency: "INR",
        totalMinor: 500,
        payers: [{ memberId: "alice", paidMinor: 500 }],
        shares: [{ memberId: "me", owedMinor: 500 }],
      }),
      makeExpense({
        id: "e2",
        groupId: "g1",
        currency: "INR",
        totalMinor: 1200,
        payers: [{ memberId: "bob", paidMinor: 1200 }],
        shares: [{ memberId: "me", owedMinor: 1200 }],
      }),
      makeExpense({
        id: "e3",
        groupId: "g1",
        currency: "INR",
        totalMinor: 900,
        payers: [{ memberId: "me", paidMinor: 900 }],
        shares: [{ memberId: "charlie", owedMinor: 900 }],
      }),
      // USD: alice owes me 4500
      makeExpense({
        id: "e4",
        groupId: "g1",
        currency: "USD",
        totalMinor: 4500,
        payers: [{ memberId: "me", paidMinor: 4500 }],
        shares: [{ memberId: "alice", owedMinor: 4500 }],
      }),
    ];

    const result = buildSettlementTransferQueue({
      scope: { type: "group", groupId: "g1" },
      meId: "me",
      groups: [group],
      expenses,
      settlements: [],
    });

    expect(Object.keys(result.transfersByCurrency).sort()).toEqual(["INR", "USD"]);
    expect(result.transfersByCurrency.USD).toEqual([
      {
        id: "group:g1:USD:alice->me",
        groupId: "g1",
        fromMemberId: "alice",
        toMemberId: "me",
        amountMinor: 4500,
        currency: "USD",
      },
    ]);
    // INR net: me=-800, charlie=-900, alice=+500, bob=+1200
    // Greedy: charlie->bob 900, me->bob 300, me->alice 500
    // Order: me->alice 500, me->bob 300, charlie->bob 900
    expect(result.transfersByCurrency.INR).toEqual([
      {
        id: "group:g1:INR:me->alice",
        groupId: "g1",
        fromMemberId: "me",
        toMemberId: "alice",
        amountMinor: 500,
        currency: "INR",
      },
      {
        id: "group:g1:INR:me->bob",
        groupId: "g1",
        fromMemberId: "me",
        toMemberId: "bob",
        amountMinor: 300,
        currency: "INR",
      },
      {
        id: "group:g1:INR:charlie->bob",
        groupId: "g1",
        fromMemberId: "charlie",
        toMemberId: "bob",
        amountMinor: 900,
        currency: "INR",
      },
    ]);
  });

  it("builds all-friends cross-group queue with directional sorting and zero-balance exclusion", () => {
    const g1 = makeGroup({
      id: "g1",
      simplifyDebts: true,
      memberIds: ["me", "alice", "bob"],
    });
    const expenses: Expense[] = [
      // g1: me owes alice 1200
      makeExpense({
        id: "e1",
        groupId: "g1",
        currency: "INR",
        totalMinor: 1200,
        payers: [{ memberId: "alice", paidMinor: 1200 }],
        shares: [{ memberId: "me", owedMinor: 1200 }],
      }),
      // non-group: bob owes me 2100 INR
      makeExpense({
        id: "e2",
        currency: "INR",
        totalMinor: 2100,
        payers: [{ memberId: "me", paidMinor: 2100 }],
        shares: [{ memberId: "bob", owedMinor: 2100 }],
      }),
      // non-group: me owes bob 4500 USD (must stay separate)
      makeExpense({
        id: "e3",
        currency: "USD",
        totalMinor: 4500,
        payers: [{ memberId: "bob", paidMinor: 4500 }],
        shares: [{ memberId: "me", owedMinor: 4500 }],
      }),
      // non-group: charlie owes me 500 INR (settled below)
      makeExpense({
        id: "e4",
        currency: "INR",
        totalMinor: 500,
        payers: [{ memberId: "me", paidMinor: 500 }],
        shares: [{ memberId: "charlie", owedMinor: 500 }],
      }),
    ];
    const settlements: Settlement[] = [
      makeSettlement({
        id: "s1",
        fromMemberId: "charlie",
        toMemberId: "me",
        amountMinor: 500,
      }),
    ];

    const result = buildSettlementTransferQueue({
      scope: { type: "all-friends" },
      meId: "me",
      groups: [g1],
      expenses,
      settlements,
    });

    expect(result.transfersByCurrency.INR).toEqual([
      {
        id: "all-friends:INR:me->alice",
        fromMemberId: "me",
        toMemberId: "alice",
        amountMinor: 1200,
        currency: "INR",
      },
      {
        id: "all-friends:INR:bob->me",
        fromMemberId: "bob",
        toMemberId: "me",
        amountMinor: 2100,
        currency: "INR",
      },
    ]);
    expect(result.transfersByCurrency.USD).toEqual([
      {
        id: "all-friends:USD:me->bob",
        fromMemberId: "me",
        toMemberId: "bob",
        amountMinor: 4500,
        currency: "USD",
      },
    ]);
  });

  it("allocates multi-payer multi-debtor obligations conservatively when simplifyDebts is false", () => {
    const group = makeGroup({
      id: "g-multi",
      simplifyDebts: false,
      memberIds: ["me", "alice", "bob", "charlie"],
    });
    // Creditors: me (+600), alice (+400); Debtors: bob (-500), charlie (-500)
    const expenses: Expense[] = [
      makeExpense({
        id: "e1",
        groupId: "g-multi",
        totalMinor: 1000,
        payers: [
          { memberId: "me", paidMinor: 600 },
          { memberId: "alice", paidMinor: 400 },
        ],
        shares: [
          { memberId: "bob", owedMinor: 500 },
          { memberId: "charlie", owedMinor: 500 },
        ],
      }),
    ];

    const result = buildSettlementTransferQueue({
      scope: { type: "group", groupId: "g-multi" },
      meId: "me",
      groups: [group],
      expenses,
      settlements: [],
    });

    const transfers = result.transfersByCurrency.INR ?? [];
    expect(transfers.length).toBeGreaterThanOrEqual(2);

    // Verify exact net-balance conservation across all members
    const netByMember = new Map<string, number>();
    for (const t of transfers) {
      netByMember.set(
        t.fromMemberId,
        (netByMember.get(t.fromMemberId) ?? 0) - t.amountMinor,
      );
      netByMember.set(
        t.toMemberId,
        (netByMember.get(t.toMemberId) ?? 0) + t.amountMinor,
      );
    }
    expect(netByMember.get("me")).toBe(600);
    expect(netByMember.get("alice")).toBe(400);
    expect(netByMember.get("bob")).toBe(-500);
    expect(netByMember.get("charlie")).toBe(-500);
  });

  it("ignores soft-deleted expenses and settlements and applies partial settlements in both modes", () => {
    for (const simplifyDebts of [true, false]) {
      const group = makeGroup({
        id: "g-partial",
        simplifyDebts,
        memberIds: ["me", "alice"],
      });
      const expenses: Expense[] = [
        makeExpense({
          id: "e-active",
          groupId: "g-partial",
          totalMinor: 1000,
          payers: [{ memberId: "alice", paidMinor: 1000 }],
          shares: [{ memberId: "me", owedMinor: 1000 }],
        }),
        makeExpense({
          id: "e-deleted",
          groupId: "g-partial",
          totalMinor: 5000,
          payers: [{ memberId: "alice", paidMinor: 5000 }],
          shares: [{ memberId: "me", owedMinor: 5000 }],
          deletedAt: TS + 10,
        }),
      ];
      const settlements: Settlement[] = [
        makeSettlement({
          id: "s-active",
          groupId: "g-partial",
          fromMemberId: "me",
          toMemberId: "alice",
          amountMinor: 400,
        }),
        makeSettlement({
          id: "s-deleted",
          groupId: "g-partial",
          fromMemberId: "me",
          toMemberId: "alice",
          amountMinor: 600,
          deletedAt: TS + 20,
        }),
      ];

      const result = buildSettlementTransferQueue({
        scope: { type: "group", groupId: "g-partial" },
        meId: "me",
        groups: [group],
        expenses,
        settlements,
      });

      expect(result.transfersByCurrency.INR).toEqual([
        {
          id: "group:g-partial:INR:me->alice",
          groupId: "g-partial",
          fromMemberId: "me",
          toMemberId: "alice",
          amountMinor: 600,
          currency: "INR",
        },
      ]);
    }
  });

  it("throws AccountingInvariantError on corrupted non-zero-sum expense in unsimplified group", () => {
    const group = makeGroup({
      id: "g-bad",
      simplifyDebts: false,
      memberIds: ["me", "alice"],
    });
    const badExpense = makeExpense({
      id: "e-bad",
      groupId: "g-bad",
      totalMinor: 1000,
      payers: [{ memberId: "alice", paidMinor: 1000 }],
      shares: [{ memberId: "me", owedMinor: 900 }],
    });

    expect(() =>
      buildSettlementTransferQueue({
        scope: { type: "group", groupId: "g-bad" },
        meId: "me",
        groups: [group],
        expenses: [badExpense],
        settlements: [],
      }),
    ).toThrowError(AccountingInvariantError);
  });
});
