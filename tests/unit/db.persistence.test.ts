import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import {
  changeLogEntrySchema,
  expenseHistorySchema,
  expenseSchema,
  friendSchema,
  groupSchema,
  localProfileSchema,
  settlementSchema,
} from "../../src/database/schemas";
import type {
  ChangeLogEntry,
  Expense,
  ExpenseHistory,
  Friend,
  Group,
  LocalProfile,
  Settlement,
} from "../../src/database/types";
import { createId } from "../../src/shared/id/id";

let testDb: SplitLocalCoreDB;
let testDbName: string;

const now = 1765380000000;

function makeSampleProfile(): LocalProfile {
  return {
    id: "me",
    displayName: "Yash",
    upiVpa: "yash@upi",
    deviceId: createId(),
    defaultCurrency: "INR",
    createdAt: now,
    updatedAt: now,
  };
}

function makeSampleFriend(): Friend {
  return {
    id: createId(),
    name: "Aarav",
    upiVpa: "aarav@upi",
    createdAt: now,
    updatedAt: now,
  };
}

function makeSampleGroup(memberIds: string[]): Group {
  return {
    id: createId(),
    name: "Goa Trip",
    type: "trip",
    currency: "INR",
    simplifyDebts: true,
    memberIds,
    createdAt: now,
    updatedAt: now,
  };
}

function makeSampleExpense(groupId: string, friendId: string): Expense {
  return {
    id: createId(),
    groupId,
    description: "Dinner at shack",
    totalMinor: 245000,
    currency: "INR",
    category: "food",
    date: "2026-12-10",
    splitMode: "equal",
    payers: [{ memberId: "me", paidMinor: 245000 }],
    shares: [
      { memberId: "me", owedMinor: 122500 },
      { memberId: friendId, owedMinor: 122500 },
    ],
    note: "Split evenly",
    isRefund: false,
    createdAt: now,
    updatedAt: now,
  };
}

function makeSampleSettlement(groupId: string, friendId: string): Settlement {
  return {
    id: createId(),
    groupId,
    fromMemberId: friendId,
    toMemberId: "me",
    amountMinor: 122500,
    currency: "INR",
    method: "upi",
    status: "confirmed",
    upiRef: "UTR123456789",
    confirmedAt: now,
    updatedAt: now,
  };
}

describe("SplitLocalCoreDB persistence", () => {
  beforeEach(async () => {
    testDbName = `splitlocal-test-${createId()}`;
    testDb = createDatabase(testDbName);
    await testDb.open();
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it("opens cleanly and stores & reads records across all 7 tables", async () => {
    expect(testDb.isOpen()).toBe(true);

    const profile = localProfileSchema.parse(makeSampleProfile());
    const friend = friendSchema.parse(makeSampleFriend());
    const group = groupSchema.parse(makeSampleGroup(["me", friend.id]));
    const expense = expenseSchema.parse(makeSampleExpense(group.id, friend.id));
    const settlement = settlementSchema.parse(
      makeSampleSettlement(group.id, friend.id),
    );
    const history: ExpenseHistory = expenseHistorySchema.parse({
      historyId: createId(),
      expenseId: expense.id,
      version: 1,
      snapshot: expense,
      changedAt: now,
      reason: "create",
    });
    const change: ChangeLogEntry = changeLogEntrySchema.parse({
      changeId: createId(),
      entityType: "expense",
      entityId: expense.id,
      op: "CREATE",
      actorId: "me",
      deviceId: profile.deviceId,
      createdAt: now,
    });

    await testDb.profile.put(profile);
    await testDb.friends.put(friend);
    await testDb.groups.put(group);
    await testDb.expenses.put(expense);
    await testDb.settlements.put(settlement);
    await testDb.expenseHistory.put(history);
    await testDb.changeLog.put(change);

    expect(await testDb.profile.get("me")).toEqual(profile);
    expect(await testDb.friends.get(friend.id)).toEqual(friend);
    expect(await testDb.groups.get(group.id)).toEqual(group);
    expect(await testDb.expenses.get(expense.id)).toEqual(expense);
    expect(await testDb.settlements.get(settlement.id)).toEqual(settlement);
    expect(await testDb.expenseHistory.get(history.historyId)).toEqual(history);
    expect(await testDb.changeLog.get(change.changeId)).toEqual(change);
  });

  it("supports compound index queries on expenseHistory and changeLog", async () => {
    const friend = makeSampleFriend();
    const expense = expenseSchema.parse(makeSampleExpense(createId(), friend.id));

    const h1 = expenseHistorySchema.parse({
      historyId: createId(),
      expenseId: expense.id,
      version: 1,
      snapshot: expense,
      changedAt: now,
      reason: "create",
    });
    const h2 = expenseHistorySchema.parse({
      historyId: createId(),
      expenseId: expense.id,
      version: 2,
      snapshot: { ...expense, description: "Updated" },
      changedAt: now + 1000,
      reason: "edit",
    });

    const c1 = changeLogEntrySchema.parse({
      changeId: createId(),
      entityType: "expense",
      entityId: expense.id,
      op: "CREATE",
      actorId: "me",
      deviceId: createId(),
      createdAt: now,
    });

    await testDb.expenseHistory.bulkPut([h1, h2]);
    await testDb.changeLog.put(c1);

    const foundHistory = await testDb.expenseHistory
      .where("[expenseId+version]")
      .equals([expense.id, 2])
      .toArray();
    expect(foundHistory).toEqual([h2]);

    const foundLogs = await testDb.changeLog
      .where("[entityType+entityId]")
      .equals(["expense", expense.id])
      .toArray();
    expect(foundLogs).toEqual([c1]);
  });
});

describe("Zod boundary schemas", () => {
  it("rejects float minor amounts", () => {
    const friend = makeSampleFriend();
    const expense = {
      ...makeSampleExpense(createId(), friend.id),
      totalMinor: 199.99,
    };
    expect(() => expenseSchema.parse(expense)).toThrow();

    const settlement = {
      ...makeSampleSettlement(createId(), friend.id),
      amountMinor: 50.5,
    };
    expect(() => settlementSchema.parse(settlement)).toThrow();
  });

  it("rejects zero and negative amounts", () => {
    const friend = makeSampleFriend();
    const baseExpense = makeSampleExpense(createId(), friend.id);
    expect(() =>
      expenseSchema.parse({ ...baseExpense, totalMinor: 0 }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({ ...baseExpense, totalMinor: -100 }),
    ).toThrow();

    const baseSettlement = makeSampleSettlement(createId(), friend.id);
    expect(() =>
      settlementSchema.parse({ ...baseSettlement, amountMinor: 0 }),
    ).toThrow();
    expect(() =>
      settlementSchema.parse({ ...baseSettlement, amountMinor: -500 }),
    ).toThrow();
  });

  it("rejects invalid currency codes", () => {
    const profile = makeSampleProfile();
    expect(() =>
      localProfileSchema.parse({ ...profile, defaultCurrency: "inr" }),
    ).toThrow();
    expect(() =>
      localProfileSchema.parse({ ...profile, defaultCurrency: "US" }),
    ).toThrow();
    expect(() =>
      localProfileSchema.parse({ ...profile, defaultCurrency: "123" }),
    ).toThrow();

    const group = makeSampleGroup(["me"]);
    expect(() =>
      groupSchema.parse({ ...group, currency: "USDX" }),
    ).toThrow();
    expect(() =>
      groupSchema.parse({ ...group, currency: "XYZ" }),
    ).toThrow();
  });

  it("rejects invalid YYYY-MM-DD dates, non-confirmed settlements, and empty names", () => {
    const friend = makeSampleFriend();
    const baseExpense = makeSampleExpense(createId(), friend.id);
    expect(() =>
      expenseSchema.parse({ ...baseExpense, date: "2026-02-30" }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({ ...baseExpense, date: "10-12-2026" }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({ ...baseExpense, description: "   " }),
    ).toThrow();

    const baseSettlement = makeSampleSettlement(createId(), friend.id);
    expect(() =>
      settlementSchema.parse({ ...baseSettlement, status: "pending" }),
    ).toThrow();

    expect(() =>
      friendSchema.parse({ ...friend, name: "" }),
    ).toThrow();
  });

  it("validates real calendar dates including leap years and rejects invalid dates", () => {
    const friend = makeSampleFriend();
    const baseExpense = makeSampleExpense(createId(), friend.id);

    expect(() =>
      expenseSchema.parse({ ...baseExpense, date: "2024-02-29" }),
    ).not.toThrow();

    for (const invalidDate of [
      "2026-02-29",
      "2026-04-31",
      "2026-00-10",
      "2026-13-01",
    ]) {
      expect(() =>
        expenseSchema.parse({ ...baseExpense, date: invalidDate }),
      ).toThrow();
    }
  });

  it("rejects empty payers/shares and invalid expenseHistory version or timestamps", () => {
    const friend = makeSampleFriend();
    const baseExpense = makeSampleExpense(createId(), friend.id);

    expect(() =>
      expenseSchema.parse({ ...baseExpense, payers: [] }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({ ...baseExpense, shares: [] }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({
        ...baseExpense,
        totalMinor: 1000,
        payers: [
          { memberId: "me", paidMinor: 1000 },
          { memberId: "alice", paidMinor: 0 },
        ],
      }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({
        ...baseExpense,
        totalMinor: 1000,
        payers: [
          { memberId: "me", paidMinor: 500 },
          { memberId: "me", paidMinor: 500 },
        ],
      }),
    ).toThrow();
    expect(() =>
      expenseSchema.parse({
        ...baseExpense,
        totalMinor: 1000,
        shares: [
          { memberId: "me", owedMinor: 500 },
          { memberId: "me", owedMinor: 500 },
        ],
      }),
    ).toThrow();

    const baseGroup = makeSampleGroup(["me"]);
    expect(() =>
      groupSchema.parse({ ...baseGroup, memberIds: [] }),
    ).toThrow();
    expect(() =>
      groupSchema.parse({ ...baseGroup, memberIds: ["me", "me"] }),
    ).toThrow();

    const baseHistory = {
      historyId: createId(),
      expenseId: baseExpense.id,
      version: 1,
      snapshot: baseExpense,
      changedAt: now,
      reason: "create" as const,
    };

    expect(() =>
      expenseHistorySchema.parse({ ...baseHistory, version: 0 }),
    ).toThrow();
    expect(() =>
      expenseHistorySchema.parse({ ...baseHistory, version: -1 }),
    ).toThrow();
    expect(() =>
      expenseHistorySchema.parse({ ...baseHistory, version: 1.5 }),
    ).toThrow();
    expect(() =>
      expenseHistorySchema.parse({ ...baseHistory, changedAt: -1 }),
    ).toThrow();
    expect(() =>
      expenseHistorySchema.parse({ ...baseHistory, changedAt: 123.45 }),
    ).toThrow();
  });
});
