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
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
    const f2 = await createFriend({ name: "Friend 2" }, testDb);

    const group = await createGroup(
      {
        name: "Goa Trip",
        type: "trip",
        currency: "INR",
        memberIds: ["me", f1.id],
      },
      testDb,
    );

    const renamed = await updateGroup(group.id, { name: "Goa 2026" }, testDb);
    expect(renamed.name).toBe("Goa 2026");

    const withMember = await addMember(group.id, f2.id, testDb);
    expect(withMember.memberIds).toEqual(["me", f1.id, f2.id]);

    const withoutMember = await removeMember(group.id, f1.id, testDb);
    expect(withoutMember.memberIds).toEqual(["me", f2.id]);

    expect(await listActiveGroups(testDb)).toHaveLength(1);

    const deleted = await softDeleteGroup(group.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
    expect(await listActiveGroups(testDb)).toHaveLength(0);

    const restored = await restoreGroup(group.id, testDb);
    expect(restored.deletedAt).toBeUndefined();
    expect(await listActiveGroups(testDb)).toHaveLength(1);

    const logs = await testDb.changeLog.toArray();
    // 2 friend creates + 6 group ops
    expect(logs.slice(2).map((entry) => entry.op)).toEqual([
      "CREATE",
      "EDIT",
      "EDIT",
      "EDIT",
      "DELETE",
      "RESTORE",
    ]);
  });

  it("tracks atomic expense create -> edit -> soft-delete -> restore with history versions 1..4", async () => {
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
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
          { memberId: f1.id, owedMinor: 25000 },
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
          { memberId: f1.id, owedMinor: 30000 },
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
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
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
          { memberId: f1.id, owedMinor: 30000 },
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
            { memberId: f1.id, owedMinor: 30000 },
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
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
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
          { memberId: f1.id, owedMinor: 25000 },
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
            { memberId: f1.id, owedMinor: 40000 },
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

  it("blocks restoring an expense when a referenced friend, group, or group membership is invalid", async () => {
    const friend = await createFriend({ name: "Rohan" }, testDb);
    const other = await createFriend({ name: "Other" }, testDb);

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

    // 1. Blocked if referenced friend is deleted
    await softDeleteFriend(friend.id, testDb);
    await expect(restoreExpense(expense.id, testDb)).rejects.toThrow(
      RepositoryError,
    );

    // 2. Blocked if member was removed from group
    const activeFriend = await createFriend({ name: "Neha" }, testDb);
    const group2 = await createGroup(
      {
        name: "Dinner",
        type: "dining",
        currency: "INR",
        memberIds: ["me", activeFriend.id, other.id],
      },
      testDb,
    );
    const exp2 = await createExpense(
      {
        groupId: group2.id,
        description: "Pizza",
        totalMinor: 10000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 10000 }],
        shares: [
          { memberId: "me", owedMinor: 5000 },
          { memberId: activeFriend.id, owedMinor: 5000 },
        ],
      },
      testDb,
    );
    await softDeleteExpense(exp2.id, testDb);
    await removeMember(group2.id, activeFriend.id, testDb);

    await expect(restoreExpense(exp2.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );

    // 3. Blocked if group is soft-deleted
    await addMember(group2.id, activeFriend.id, testDb);
    await softDeleteGroup(group2.id, testDb);
    await expect(restoreExpense(exp2.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "NOT_FOUND" }),
    );
  });

  it("normalizes group memberIds and rejects empty or duplicate memberIds", async () => {
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
    const f2 = await createFriend({ name: "Friend 2" }, testDb);

    await expect(
      createGroup(
        {
          name: "Empty",
          type: "custom",
          currency: "INR",
          memberIds: [],
        },
        testDb,
      ),
    ).rejects.toThrow();

    await expect(
      createGroup(
        {
          name: "Dup",
          type: "custom",
          currency: "INR",
          memberIds: [" me ", "me"],
        },
        testDb,
      ),
    ).rejects.toThrow();

    const group = await createGroup(
      {
        name: "Normalized Group",
        type: "custom",
        currency: "INR",
        memberIds: [" me ", ` ${f1.id} `],
      },
      testDb,
    );
    expect(group.memberIds).toEqual(["me", f1.id]);

    const changeCountAfterCreate = await testDb.changeLog.count();
    const noOpAdd = await addMember(group.id, `  ${f1.id}  `, testDb);
    expect(noOpAdd.memberIds).toEqual(["me", f1.id]);
    expect(await testDb.changeLog.count()).toBe(changeCountAfterCreate);

    const added = await addMember(group.id, ` ${f2.id} `, testDb);
    expect(added.memberIds).toEqual(["me", f1.id, f2.id]);

    const removed = await removeMember(group.id, ` ${f1.id} `, testDb);
    expect(removed.memberIds).toEqual(["me", f2.id]);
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
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
    const g1 = await createGroup(
      { name: "G1", type: "trip", currency: "INR", memberIds: ["me", f1.id] },
      testDb,
    );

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
          fromMemberId: f1.id,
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
        groupId: g1.id,
        fromMemberId: f1.id,
        toMemberId: "me",
        amountMinor: 15000,
        currency: "INR",
        method: "cash",
        status: "confirmed",
      },
      testDb,
    );

    expect(recorded.status).toBe("confirmed");
    expect(await listActiveSettlements(g1.id, testDb)).toHaveLength(1);
    expect(await listActiveSettlements("other-group", testDb)).toHaveLength(0);
  });

  it("rejects duplicate memberIds in payers/shares, zero paidMinor, and unbalanced payer sums", async () => {
    const f1 = await createFriend({ name: "Friend 1" }, testDb);

    await expect(
      createExpense(
        {
          description: "Dup Payer",
          totalMinor: 10000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [
            { memberId: "me", paidMinor: 5000 },
            { memberId: " me ", paidMinor: 5000 },
          ],
          shares: [
            { memberId: "me", owedMinor: 5000 },
            { memberId: f1.id, owedMinor: 5000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrow();

    await expect(
      createExpense(
        {
          description: "Dup Share",
          totalMinor: 10000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "exact",
          payers: [{ memberId: "me", paidMinor: 10000 }],
          shares: [
            { memberId: f1.id, owedMinor: 5000 },
            { memberId: ` ${f1.id} `, owedMinor: 5000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrow();

    await expect(
      createExpense(
        {
          description: "Zero Payer",
          totalMinor: 10000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [
            { memberId: "me", paidMinor: 10000 },
            { memberId: f1.id, paidMinor: 0 },
          ],
          shares: [
            { memberId: "me", owedMinor: 5000 },
            { memberId: f1.id, owedMinor: 5000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrow();

    await expect(
      createExpense(
        {
          description: "Unbalanced Payers",
          totalMinor: 50000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [{ memberId: "me", paidMinor: 40000 }],
          shares: [
            { memberId: "me", owedMinor: 25000 },
            { memberId: f1.id, owedMinor: 25000 },
          ],
        },
        testDb,
      ),
    ).rejects.toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("enforces referential integrity for friends, groups, and group membership across writes", async () => {
    const activeFriend = await createFriend({ name: "Active" }, testDb);
    const deletedFriend = await createFriend({ name: "Deleted" }, testDb);
    await softDeleteFriend(deletedFriend.id, testDb);

    const outsider = await createFriend({ name: "Outsider" }, testDb);
    const group = await createGroup(
      {
        name: "Active Group",
        type: "trip",
        currency: "INR",
        memberIds: ["me", activeFriend.id],
      },
      testDb,
    );

    const deletedGroup = await createGroup(
      {
        name: "Deleted Group",
        type: "trip",
        currency: "INR",
        memberIds: ["me"],
      },
      testDb,
    );
    await softDeleteGroup(deletedGroup.id, testDb);

    // Missing or deleted friend rejected
    await expect(
      createExpense(
        {
          description: "Missing friend",
          totalMinor: 1000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [{ memberId: "me", paidMinor: 1000 }],
          shares: [{ memberId: "missing-friend", owedMinor: 1000 }],
        },
        testDb,
      ),
    ).rejects.toThrowError(expect.objectContaining({ code: "NOT_FOUND" }));

    await expect(
      recordSettlement(
        {
          fromMemberId: deletedFriend.id,
          toMemberId: "me",
          amountMinor: 1000,
          currency: "INR",
          method: "cash",
          status: "confirmed",
        },
        testDb,
      ),
    ).rejects.toThrowError(expect.objectContaining({ code: "NOT_FOUND" }));

    // Missing or deleted groupId rejected
    await expect(
      createExpense(
        {
          groupId: deletedGroup.id,
          description: "Deleted group",
          totalMinor: 1000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [{ memberId: "me", paidMinor: 1000 }],
          shares: [{ memberId: "me", owedMinor: 1000 }],
        },
        testDb,
      ),
    ).rejects.toThrowError(expect.objectContaining({ code: "NOT_FOUND" }));

    // Non-member in group rejected
    await expect(
      createExpense(
        {
          groupId: group.id,
          description: "Outsider in group",
          totalMinor: 1000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "equal",
          payers: [{ memberId: "me", paidMinor: 1000 }],
          shares: [{ memberId: outsider.id, owedMinor: 1000 }],
        },
        testDb,
      ),
    ).rejects.toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));

    await expect(
      recordSettlement(
        {
          groupId: group.id,
          fromMemberId: outsider.id,
          toMemberId: "me",
          amountMinor: 1000,
          currency: "INR",
          method: "upi",
          status: "confirmed",
        },
        testDb,
      ),
    ).rejects.toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("blocks softDeleteGroup and removeMember when active references or last member exist", async () => {
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
    const singleGroup = await createGroup(
      {
        name: "Solo",
        type: "custom",
        currency: "INR",
        memberIds: ["me"],
      },
      testDb,
    );

    await expect(removeMember(singleGroup.id, "me", testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "CONFLICT" }),
    );

    const group = await createGroup(
      {
        name: "Flat",
        type: "flat",
        currency: "INR",
        memberIds: ["me", f1.id],
      },
      testDb,
    );

    const exp = await createExpense(
      {
        groupId: group.id,
        description: "WiFi",
        totalMinor: 2000,
        currency: "INR",
        category: "utilities",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 2000 }],
        shares: [
          { memberId: "me", owedMinor: 1000 },
          { memberId: f1.id, owedMinor: 1000 },
        ],
      },
      testDb,
    );

    await expect(removeMember(group.id, f1.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );
    await expect(softDeleteGroup(group.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );

    await softDeleteExpense(exp.id, testDb);

    const settlement = await recordSettlement(
      {
        groupId: group.id,
        fromMemberId: f1.id,
        toMemberId: "me",
        amountMinor: 1000,
        currency: "INR",
        method: "upi",
        status: "confirmed",
      },
      testDb,
    );

    await expect(removeMember(group.id, f1.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );
    await expect(softDeleteGroup(group.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );

    await softDeleteSettlement(settlement.id, testDb);
    const deleted = await softDeleteGroup(group.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
  });

  it("clears optional fields when explicitly passed undefined while preserving omitted fields", async () => {
    const profile = await getOrInitProfile(
      { displayName: "Yash", upiVpa: "yash@upi", defaultCurrency: "INR" },
      testDb,
    );
    const profileSameUpi = await updateProfile({ displayName: "Yash 2" }, testDb);
    expect(profileSameUpi.upiVpa).toBe("yash@upi");

    const profileCleared = await updateProfile({ upiVpa: undefined }, testDb);
    expect(profileCleared.upiVpa).toBeUndefined();
    expect("upiVpa" in (await testDb.profile.get("me"))!).toBe(false);

    const friend = await createFriend(
      { name: "Sam", upiVpa: "sam@upi" },
      testDb,
    );
    const friendSameUpi = await updateFriend(
      friend.id,
      { name: "Sam K" },
      testDb,
    );
    expect(friendSameUpi.upiVpa).toBe("sam@upi");

    const friendCleared = await updateFriend(
      friend.id,
      { upiVpa: undefined },
      testDb,
    );
    expect(friendCleared.upiVpa).toBeUndefined();
    expect("upiVpa" in (await testDb.friends.get(friend.id))!).toBe(false);

    const expense = await createExpense(
      {
        description: "Lunch",
        totalMinor: 2000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 2000 }],
        shares: [
          { memberId: "me", owedMinor: 1000 },
          { memberId: friend.id, owedMinor: 1000 },
        ],
        note: "Initial note",
      },
      testDb,
    );
    const expSameNote = await updateExpense(
      expense.id,
      { description: "Lunch 2" },
      testDb,
    );
    expect(expSameNote.note).toBe("Initial note");

    const expCleared = await updateExpense(
      expense.id,
      { note: undefined },
      testDb,
    );
    expect(expCleared.note).toBeUndefined();
    expect("note" in (await testDb.expenses.get(expense.id))!).toBe(false);

    // Verify changeLog captured profile's deviceId atomically inside transactions
    const logs = await testDb.changeLog.toArray();
    expect(logs.every((l) => l.deviceId === profile.deviceId)).toBe(true);
  });

  it("supports full create -> edit -> softDelete -> restore lifecycle for isRefund expenses", async () => {
    const f1 = await createFriend({ name: "Friend 1" }, testDb);
    const refund = await createExpense(
      {
        description: "Refund",
        totalMinor: 1500,
        currency: "INR",
        category: "refund",
        date: "2026-12-10",
        splitMode: "exact",
        payers: [{ memberId: f1.id, paidMinor: 1500 }],
        shares: [{ memberId: "me", owedMinor: 1500 }],
        isRefund: true,
      },
      testDb,
    );

    const edited = await updateExpense(
      refund.id,
      {
        totalMinor: 2000,
        payers: [{ memberId: f1.id, paidMinor: 2000 }],
        shares: [{ memberId: "me", owedMinor: 2000 }],
      },
      testDb,
    );
    expect(edited.isRefund).toBe(true);

    await softDeleteExpense(refund.id, testDb);
    const restored = await restoreExpense(refund.id, testDb);
    expect(restored.isRefund).toBe(true);

    const history = await getExpenseHistory(refund.id, testDb);
    expect(history.map((h) => h.version)).toEqual([1, 2, 3, 4]);
    expect(history.every((h) => h.snapshot.isRefund === true)).toBe(true);
  });

  it("treats restoreExpense and restoreGroup on active records as idempotent no-ops", async () => {
    const group = await createGroup(
      { name: "Active Group", type: "flat", currency: "INR", memberIds: ["me"] },
      testDb,
    );
    const expense = await createExpense(
      {
        description: "Rent",
        totalMinor: 10000,
        currency: "INR",
        category: "rent",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 10000 }],
        shares: [{ memberId: "me", owedMinor: 10000 }],
      },
      testDb,
    );

    const historyBefore = await testDb.expenseHistory.count();
    const changeLogBefore = await testDb.changeLog.count();

    expect(await restoreGroup(group.id, testDb)).toEqual(group);
    expect(await restoreExpense(expense.id, testDb)).toEqual(expense);

    expect(await testDb.expenseHistory.count()).toBe(historyBefore);
    expect(await testDb.changeLog.count()).toBe(changeLogBefore);
  });

  it("throws NOT_FOUND across all mutation methods for missing or soft-deleted records", async () => {
    await expect(updateProfile({ displayName: "New" }, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "NOT_FOUND" }),
    );

    const friend = await createFriend({ name: "Karan" }, testDb);
    await softDeleteFriend(friend.id, testDb);

    for (const op of [
      () => updateFriend("missing", { name: "X" }, testDb),
      () => updateFriend(friend.id, { name: "X" }, testDb),
      () => archiveFriend("missing", testDb),
      () => archiveFriend(friend.id, testDb),
      () => softDeleteFriend("missing", testDb),
      () => softDeleteFriend(friend.id, testDb),
    ]) {
      await expect(op()).rejects.toThrowError(
        expect.objectContaining({ code: "NOT_FOUND" }),
      );
    }

    const group = await createGroup(
      { name: "Temp", type: "custom", currency: "INR", memberIds: ["me"] },
      testDb,
    );
    await softDeleteGroup(group.id, testDb);

    for (const op of [
      () => updateGroup("missing", { name: "X" }, testDb),
      () => updateGroup(group.id, { name: "X" }, testDb),
      () => addMember("missing", "me", testDb),
      () => addMember(group.id, "me", testDb),
      () => removeMember("missing", "me", testDb),
      () => removeMember(group.id, "me", testDb),
      () => softDeleteGroup("missing", testDb),
      () => softDeleteGroup(group.id, testDb),
    ]) {
      await expect(op()).rejects.toThrowError(
        expect.objectContaining({ code: "NOT_FOUND" }),
      );
    }

    const expense = await createExpense(
      {
        description: "Tea",
        totalMinor: 1000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 1000 }],
        shares: [{ memberId: "me", owedMinor: 1000 }],
      },
      testDb,
    );
    await softDeleteExpense(expense.id, testDb);

    for (const op of [
      () => updateExpense("missing", { description: "X" }, testDb),
      () => updateExpense(expense.id, { description: "X" }, testDb),
      () => softDeleteExpense("missing", testDb),
      () => softDeleteExpense(expense.id, testDb),
    ]) {
      await expect(op()).rejects.toThrowError(
        expect.objectContaining({ code: "NOT_FOUND" }),
      );
    }

    const f1 = await createFriend({ name: "F1" }, testDb);
    const settlement = await recordSettlement(
      {
        fromMemberId: f1.id,
        toMemberId: "me",
        amountMinor: 1000,
        currency: "INR",
        method: "cash",
        status: "confirmed",
      },
      testDb,
    );
    await softDeleteSettlement(settlement.id, testDb);

    await expect(softDeleteSettlement("missing", testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "NOT_FOUND" }),
    );
    await expect(softDeleteSettlement(settlement.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "NOT_FOUND" }),
    );
  });

  it("blocks softDeleteFriend when referenced only in payers or only in toMemberId", async () => {
    const payerOnly = await createFriend({ name: "PayerOnly" }, testDb);
    const receiverOnly = await createFriend({ name: "ReceiverOnly" }, testDb);

    const expense = await createExpense(
      {
        description: "Gift",
        totalMinor: 5000,
        currency: "INR",
        category: "other",
        date: "2026-12-10",
        splitMode: "exact",
        payers: [{ memberId: payerOnly.id, paidMinor: 5000 }],
        shares: [{ memberId: "me", owedMinor: 5000 }],
      },
      testDb,
    );

    await expect(softDeleteFriend(payerOnly.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );

    await softDeleteExpense(expense.id, testDb);
    const deletedPayer = await softDeleteFriend(payerOnly.id, testDb);
    expect(deletedPayer.deletedAt).toBeDefined();

    await recordSettlement(
      {
        fromMemberId: "me",
        toMemberId: receiverOnly.id,
        amountMinor: 5000,
        currency: "INR",
        method: "upi",
        status: "confirmed",
      },
      testDb,
    );

    await expect(softDeleteFriend(receiverOnly.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );
  });

  it("blocks softDeleteFriend while friend is a member of an active group and allows after removal", async () => {
    const member = await createFriend({ name: "GroupMember" }, testDb);
    const group = await createGroup(
      {
        name: "Active Group",
        type: "trip",
        currency: "INR",
        memberIds: ["me", member.id],
      },
      testDb,
    );

    await expect(softDeleteFriend(member.id, testDb)).rejects.toThrowError(
      expect.objectContaining({ code: "REFERENCED_ENTITY" }),
    );

    await removeMember(group.id, member.id, testDb);
    const deleted = await softDeleteFriend(member.id, testDb);
    expect(deleted.deletedAt).toBeDefined();
  });

  it("keeps removeMember as a no-op for non-members and rejects blank memberIds", async () => {
    await expect(
      createGroup(
        {
          name: "Bad Group",
          type: "custom",
          currency: "INR",
          memberIds: ["me", "   "],
        },
        testDb,
      ),
    ).rejects.toThrow();

    const group = await createGroup(
      {
        name: "Clean Group",
        type: "custom",
        currency: "INR",
        memberIds: ["me"],
      },
      testDb,
    );
    const logsAfterCreate = await testDb.changeLog.count();

    const unchanged = await removeMember(group.id, "not-a-member", testDb);
    expect(unchanged.memberIds).toEqual(["me"]);
    expect(await testDb.changeLog.count()).toBe(logsAfterCreate);

    await expect(addMember(group.id, "   ", testDb)).rejects.toThrow();
    await expect(removeMember(group.id, "   ", testDb)).rejects.toThrow();
  });

  it("filters listActiveExpenses and listActiveSettlements by groupId and excludes deleted", async () => {
    const f1 = await createFriend({ name: "F1" }, testDb);
    const g1 = await createGroup(
      { name: "G1", type: "trip", currency: "INR", memberIds: ["me", f1.id] },
      testDb,
    );
    const g2 = await createGroup(
      { name: "G2", type: "trip", currency: "INR", memberIds: ["me", f1.id] },
      testDb,
    );

    const e1 = await createExpense(
      {
        groupId: g1.id,
        description: "G1",
        totalMinor: 1000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 1000 }],
        shares: [{ memberId: "me", owedMinor: 1000 }],
      },
      testDb,
    );
    const e2 = await createExpense(
      {
        groupId: g2.id,
        description: "G2",
        totalMinor: 2000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 2000 }],
        shares: [{ memberId: "me", owedMinor: 2000 }],
      },
      testDb,
    );
    await softDeleteExpense(e2.id, testDb);

    expect((await listActiveExpenses(undefined, testDb)).map((e) => e.id)).toEqual([
      e1.id,
    ]);
    expect((await listActiveExpenses(g1.id, testDb)).map((e) => e.id)).toEqual([
      e1.id,
    ]);
    expect(await listActiveExpenses(g2.id, testDb)).toEqual([]);

    const s1 = await recordSettlement(
      {
        groupId: g1.id,
        fromMemberId: f1.id,
        toMemberId: "me",
        amountMinor: 500,
        currency: "INR",
        method: "cash",
        status: "confirmed",
      },
      testDb,
    );
    const s2 = await recordSettlement(
      {
        groupId: g2.id,
        fromMemberId: f1.id,
        toMemberId: "me",
        amountMinor: 500,
        currency: "INR",
        method: "cash",
        status: "confirmed",
      },
      testDb,
    );
    await softDeleteSettlement(s2.id, testDb);

    expect(
      (await listActiveSettlements(undefined, testDb)).map((s) => s.id),
    ).toEqual([s1.id]);
    expect((await listActiveSettlements(g1.id, testDb)).map((s) => s.id)).toEqual([
      s1.id,
    ]);
    expect(await listActiveSettlements(g2.id, testDb)).toEqual([]);
  });

  it("rolls back expense, history, and changeLog when expenseHistory.add fails mid-transaction", async () => {
    const f1 = await createFriend({ name: "F1" }, testDb);
    const created = await createExpense(
      {
        description: "Original",
        totalMinor: 4000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "equal",
        payers: [{ memberId: "me", paidMinor: 4000 }],
        shares: [
          { memberId: "me", owedMinor: 2000 },
          { memberId: f1.id, owedMinor: 2000 },
        ],
      },
      testDb,
    );

    const historyCountBefore = await testDb.expenseHistory.count();
    const changeLogCountBefore = await testDb.changeLog.count();

    const historySpy = vi
      .spyOn(testDb.expenseHistory, "add")
      .mockRejectedValueOnce(new Error("Simulated history failure"));

    await expect(
      updateExpense(
        created.id,
        { description: "Should Rollback" },
        testDb,
      ),
    ).rejects.toThrow("Simulated history failure");

    historySpy.mockRestore();

    expect((await testDb.expenses.get(created.id))?.description).toBe("Original");
    expect(await testDb.expenseHistory.count()).toBe(historyCountBefore);
    expect(await testDb.changeLog.count()).toBe(changeLogCountBefore);
  });
});
