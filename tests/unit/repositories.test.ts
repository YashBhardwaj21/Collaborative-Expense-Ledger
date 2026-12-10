import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import { RepositoryError } from "../../src/database/repositories/errors";
import {
  createExpense,
  getExpenseHistory,
  listActiveExpenses,
  restoreExpense,
  softDeleteExpense,
  updateExpense,
} from "../../src/database/repositories/expenseRepo";
import {
  archiveFriend,
  createFriend,
  listActiveFriends,
  softDeleteFriend,
  updateFriend,
} from "../../src/database/repositories/friendRepo";
import {
  addMember,
  createGroup,
  listActiveGroups,
  removeMember,
  restoreGroup,
  softDeleteGroup,
  updateGroup,
} from "../../src/database/repositories/groupRepo";
import {
  getOrInitProfile,
  updateProfile,
} from "../../src/database/repositories/profileRepo";
import {
  listActiveSettlements,
  recordSettlement,
  softDeleteSettlement,
} from "../../src/database/repositories/settlementRepo";
import { createId } from "../../src/shared/id/id";

let testDb: SplitLocalCoreDB;

describe("Tally repositories", () => {
  beforeEach(async () => {
    testDb = createDatabase(`tally-repo-test-${createId()}`);
    await testDb.open();
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it("initializes profile idempotently and updates profile with changeLog", async () => {
    const first = await getOrInitProfile(
      { displayName: "Yash", upiVpa: "yash@upi", defaultCurrency: "INR" },
      testDb,
    );
    const second = await getOrInitProfile(
      { displayName: "Other Name", defaultCurrency: "USD" },
      testDb,
    );

    expect(second).toEqual(first);
    expect(await testDb.changeLog.count()).toBe(1);

    const updated = await updateProfile(
      { displayName: "Yash B", defaultCurrency: "USD" },
      testDb,
    );
    expect(updated.displayName).toBe("Yash B");
    expect(updated.defaultCurrency).toBe("USD");
    expect(updated.deviceId).toBe(first.deviceId);
    expect(await testDb.changeLog.count()).toBe(2);
  });

  it("supports friend CRUD, archiving, and blocks deletion when referenced", async () => {
    const aarav = await createFriend({ name: "Aarav", upiVpa: "aarav@upi" }, testDb);
    const diya = await createFriend({ name: "Diya" }, testDb);

    const updated = await updateFriend(aarav.id, { name: "Aarav S" }, testDb);
    expect(updated.name).toBe("Aarav S");
    expect((await listActiveFriends(testDb)).map((f) => f.id)).toEqual([
      aarav.id,
      diya.id,
    ]);

    const expense = await createExpense(
      {
        description: "Coffee",
        totalMinor: 20000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 20000 }],
        shares: [
          { memberId: "me", owedMinor: 10000 },
          { memberId: aarav.id, owedMinor: 10000 },
        ],
      },
      testDb,
    );

    await expect(softDeleteFriend(aarav.id, testDb)).rejects.toThrow(
      RepositoryError,
    );

    await archiveFriend(aarav.id, testDb);
    expect((await listActiveFriends(testDb)).map((f) => f.id)).toEqual([diya.id]);

    await softDeleteExpense(expense.id, testDb);
    const settlement = await recordSettlement(
      {
        fromMemberId: aarav.id,
        toMemberId: "me",
        amountMinor: 10000,
        currency: "INR",
        method: "upi",
        status: "confirmed",
      },
      testDb,
    );

    await expect(softDeleteFriend(aarav.id, testDb)).rejects.toThrow(
      RepositoryError,
    );

    await softDeleteSettlement(settlement.id, testDb);
    const deleted = await softDeleteFriend(aarav.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
  });

  it("supports group CRUD, membership updates, soft-delete, and restore with changeLog", async () => {
    const group = await createGroup(
      {
        name: "Goa Trip",
        type: "trip",
        currency: "INR",
        memberIds: ["me", "friend-1"],
      },
      testDb,
    );

    const renamed = await updateGroup(group.id, { name: "Goa 2026" }, testDb);
    expect(renamed.name).toBe("Goa 2026");

    const withMember = await addMember(group.id, "friend-2", testDb);
    expect(withMember.memberIds).toEqual(["me", "friend-1", "friend-2"]);

    const withoutMember = await removeMember(group.id, "friend-1", testDb);
    expect(withoutMember.memberIds).toEqual(["me", "friend-2"]);

    expect(await listActiveGroups(testDb)).toHaveLength(1);

    const deleted = await softDeleteGroup(group.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
    expect(await listActiveGroups(testDb)).toHaveLength(0);

    const restored = await restoreGroup(group.id, testDb);
    expect(restored.deletedAt).toBeUndefined();
    expect(await listActiveGroups(testDb)).toHaveLength(1);

    const logs = await testDb.changeLog.toArray();
    expect(logs.map((entry) => entry.op)).toEqual([
      "CREATE",
      "EDIT",
      "EDIT",
      "EDIT",
      "DELETE",
      "RESTORE",
    ]);
  });

  it("tracks atomic expense create -> edit -> soft-delete -> restore with history versions 1..4", async () => {
    const created = await createExpense(
      {
        description: "Lunch",
        totalMinor: 50000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 50000 }],
        shares: [
          { memberId: "me", owedMinor: 25000 },
          { memberId: "friend-1", owedMinor: 25000 },
        ],
      },
      testDb,
    );

    const edited = await updateExpense(
      created.id,
      {
        description: "Team Lunch",
        totalMinor: 60000,
        payers: [{ memberId: "me", paidMinor: 60000 }],
        shares: [
          { memberId: "me", owedMinor: 30000 },
          { memberId: "friend-1", owedMinor: 30000 },
        ],
      },
      testDb,
    );
    expect(edited.description).toBe("Team Lunch");

    const deleted = await softDeleteExpense(created.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
    expect(await listActiveExpenses(undefined, testDb)).toHaveLength(0);

    const restored = await restoreExpense(created.id, testDb);
    expect(restored.deletedAt).toBeUndefined();
    expect(await listActiveExpenses(undefined, testDb)).toHaveLength(1);

    const history = await getExpenseHistory(created.id, testDb);
    expect(history.map((h) => h.version)).toEqual([1, 2, 3, 4]);
    expect(history.map((h) => h.reason)).toEqual([
      "create",
      "edit",
      "delete",
      "restore",
    ]);
    expect(history[2]?.snapshot.deletedAt).toBeDefined();
    expect(history[3]?.snapshot.deletedAt).toBeUndefined();
  });

  it("rejects unbalanced expense updates during balance validation", async () => {
    const created = await createExpense(
      {
        description: "Lunch",
        totalMinor: 60000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 60000 }],
        shares: [
          { memberId: "me", owedMinor: 30000 },
          { memberId: "friend-1", owedMinor: 30000 },
        ],
      },
      testDb,
    );

    const historyCountBefore = await testDb.expenseHistory.count();
    const changeLogCountBefore = await testDb.changeLog.count();

    await expect(
      updateExpense(
        created.id,
        {
          totalMinor: 70000,
          shares: [
            { memberId: "me", owedMinor: 30000 },
            { memberId: "friend-1", owedMinor: 30000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrow(RepositoryError);

    expect((await testDb.expenses.get(created.id))?.totalMinor).toBe(60000);
    expect(await testDb.expenseHistory.count()).toBe(historyCountBefore);
    expect(await testDb.changeLog.count()).toBe(changeLogCountBefore);
  });

  it("rolls back expense, history, and changeLog when a mid-transaction write fails", async () => {
    const created = await createExpense(
      {
        description: "Dinner",
        totalMinor: 50000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 50000 }],
        shares: [
          { memberId: "me", owedMinor: 25000 },
          { memberId: "friend-1", owedMinor: 25000 },
        ],
      },
      testDb,
    );

    const historyCountBefore = await testDb.expenseHistory.count();
    const changeLogCountBefore = await testDb.changeLog.count();

    const changeLogSpy = vi
      .spyOn(testDb.changeLog, "add")
      .mockRejectedValueOnce(new Error("Simulated changeLog failure"));

    await expect(
      updateExpense(
        created.id,
        {
          description: "Updated Dinner",
          totalMinor: 80000,
          payers: [{ memberId: "me", paidMinor: 80000 }],
          shares: [
            { memberId: "me", owedMinor: 40000 },
            { memberId: "friend-1", owedMinor: 40000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrow("Simulated changeLog failure");

    changeLogSpy.mockRestore();

    const persisted = await testDb.expenses.get(created.id);
    expect(persisted?.description).toBe("Dinner");
    expect(persisted?.totalMinor).toBe(50000);
    expect(await testDb.expenseHistory.count()).toBe(historyCountBefore);
    expect(await testDb.changeLog.count()).toBe(changeLogCountBefore);
  });

  it("blocks restoring an expense when a referenced friend is deleted", async () => {
    const friend = await createFriend({ name: "Rohan" }, testDb);
    const expense = await createExpense(
      {
        description: "Cab",
        totalMinor: 20000,
        currency: "INR",
        category: "travel",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 20000 }],
        shares: [
          { memberId: "me", owedMinor: 10000 },
          { memberId: friend.id, owedMinor: 10000 },
        ],
      },
      testDb,
    );

    await softDeleteExpense(expense.id, testDb);
    await softDeleteFriend(friend.id, testDb);

    await expect(restoreExpense(expense.id, testDb)).rejects.toThrow(
      RepositoryError,
    );
    expect((await testDb.expenses.get(expense.id))?.deletedAt).toBeDefined();
  });

  it("normalizes and deduplicates group memberIds across create, add, and remove", async () => {
    const group = await createGroup(
      {
        name: "Normalized Group",
        type: "custom",
        currency: "INR",
        memberIds: [" me ", "me", " friend-1 "],
      },
      testDb,
    );
    expect(group.memberIds).toEqual(["me", "friend-1"]);

    const changeCountAfterCreate = await testDb.changeLog.count();
    const noOpAdd = await addMember(group.id, "  friend-1  ", testDb);
    expect(noOpAdd.memberIds).toEqual(["me", "friend-1"]);
    expect(await testDb.changeLog.count()).toBe(changeCountAfterCreate);

    const added = await addMember(group.id, " friend-2 ", testDb);
    expect(added.memberIds).toEqual(["me", "friend-1", "friend-2"]);

    const removed = await removeMember(group.id, " friend-1 ", testDb);
    expect(removed.memberIds).toEqual(["me", "friend-2"]);
  });

  it("rejects normalized self-transfers in recordSettlement", async () => {
    await expect(
      recordSettlement(
        {
          fromMemberId: "me",
          toMemberId: " me ",
          amountMinor: 10000,
          currency: "INR",
          method: "upi",
          status: "confirmed",
        },
        testDb,
      ),
    ).rejects.toThrow(RepositoryError);
  });

  it("records confirmed settlements and rejects self-transfers and non-confirmed statuses", async () => {
    await expect(
      recordSettlement(
        {
          fromMemberId: "me",
          toMemberId: "me",
          amountMinor: 10000,
          currency: "INR",
          method: "upi",
          status: "confirmed",
        },
        testDb,
      ),
    ).rejects.toThrow(RepositoryError);

    await expect(
      recordSettlement(
        {
          fromMemberId: "friend-1",
          toMemberId: "me",
          amountMinor: 10000,
          currency: "INR",
          method: "upi",
          status: "pending" as "confirmed",
        },
        testDb,
      ),
    ).rejects.toThrow();

    const recorded = await recordSettlement(
      {
        groupId: "group-1",
        fromMemberId: "friend-1",
        toMemberId: "me",
        amountMinor: 15000,
        currency: "INR",
        method: "cash",
        status: "confirmed",
      },
      testDb,
    );

    expect(recorded.status).toBe("confirmed");
    expect(await listActiveSettlements("group-1", testDb)).toHaveLength(1);
    expect(await listActiveSettlements("other-group", testDb)).toHaveLength(0);
  });
});
