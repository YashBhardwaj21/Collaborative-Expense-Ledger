import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import {
  BackupValidationError,
  exportLedgerBackup,
  importLedgerBackup,
} from "../../src/database/repositories/backupRepo";
import { createExpense } from "../../src/database/repositories/expenseRepo";
import {
  createFriend,
  listActiveFriends,
  updateFriend,
} from "../../src/database/repositories/friendRepo";
import { createGroup } from "../../src/database/repositories/groupRepo";
import { getOrInitProfile } from "../../src/database/repositories/profileRepo";
import { recordSettlement } from "../../src/database/repositories/settlementRepo";
import { calculateBalancesByCurrency } from "../../src/modules/balances";
import { buildExpensesCsv } from "../../src/modules/dashboard/csvExport";
import { createId } from "../../src/shared/id/id";

let testDb: SplitLocalCoreDB;
let targetDb: SplitLocalCoreDB;

beforeEach(async () => {
  testDb = createDatabase(`untangle-backup-src-${createId()}`);
  targetDb = createDatabase(`untangle-backup-dst-${createId()}`);
  await Promise.all([testDb.open(), targetDb.open()]);
});

afterEach(async () => {
  testDb.close();
  targetDb.close();
  await Promise.all([testDb.delete(), targetDb.delete()]);
});

describe("backupRepo export & import", () => {
  it("preserves all 7 tables and exact balances across export -> replace import round-trip", async () => {
    await getOrInitProfile(
      { displayName: "Aarav Patel", defaultCurrency: "INR", upiVpa: "aarav@okhdfcbank" },
      testDb,
    );
    const priya = await createFriend(
      { name: "Priya Sharma", upiVpa: "priya@okicici" },
      testDb,
    );
    const group = await createGroup(
      {
        name: "Goa Trip",
        type: "trip",
        currency: "INR",
        simplifyDebts: true,
        memberIds: ["me", priya.id],
      },
      testDb,
    );
    await createExpense(
      {
        groupId: group.id,
        description: "Beach Shack",
        totalMinor: 120000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "exact",
        payers: [{ memberId: priya.id, paidMinor: 120000 }],
        shares: [
          { memberId: "me", owedMinor: 60000 },
          { memberId: priya.id, owedMinor: 60000 },
        ],
      },
      testDb,
    );
    await recordSettlement(
      {
        groupId: group.id,
        fromMemberId: "me",
        toMemberId: priya.id,
        amountMinor: 20000,
        currency: "INR",
        method: "upi",
        status: "confirmed",
      },
      testDb,
    );

    const backup = await exportLedgerBackup(testDb);
    expect(backup.format).toBe("untangle-backup");
    expect(backup.schemaVersion).toBe(1);
    expect(backup.data.friends).toHaveLength(1);
    expect(backup.data.groups).toHaveLength(1);
    expect(backup.data.expenses).toHaveLength(1);
    expect(backup.data.settlements).toHaveLength(1);
    expect(backup.data.expenseHistory).toHaveLength(1);
    expect(backup.data.changeLog.length).toBeGreaterThanOrEqual(4);

    // Seed targetDb with unrelated data to confirm replace clears it
    await getOrInitProfile({ displayName: "Old User", defaultCurrency: "USD" }, targetDb);
    await createFriend({ name: "Stale Friend" }, targetDb);

    const result = await importLedgerBackup(backup, "replace", targetDb);
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.added).toBeGreaterThanOrEqual(9);

    const targetFriends = await listActiveFriends(targetDb);
    expect(targetFriends.map((f) => f.name)).toEqual(["Priya Sharma"]);

    const srcBalances = calculateBalancesByCurrency(
      await testDb.expenses.toArray(),
      await testDb.settlements.toArray(),
    );
    const dstBalances = calculateBalancesByCurrency(
      await targetDb.expenses.toArray(),
      await targetDb.settlements.toArray(),
    );
    expect(dstBalances).toEqual(srcBalances);
  });

  it("is idempotent in merge mode and preserves newer local edits", async () => {
    await getOrInitProfile({ displayName: "Aarav Patel", defaultCurrency: "INR" }, testDb);
    const priya = await createFriend({ name: "Priya Sharma" }, testDb);
    const backup = await exportLedgerBackup(testDb);

    // First merge into empty targetDb
    const firstMerge = await importLedgerBackup(backup, "merge", targetDb);
    expect(firstMerge.added).toBeGreaterThan(0);
    expect(firstMerge.updated).toBe(0);

    // Second merge of identical backup -> 0 added, 0 updated, zero duplicates
    const secondMerge = await importLedgerBackup(backup, "merge", targetDb);
    expect(secondMerge.added).toBe(0);
    expect(secondMerge.updated).toBe(0);
    expect(secondMerge.skipped).toBe(firstMerge.added);
    expect(await targetDb.friends.count()).toBe(1);

    // Local edit makes targetDb's Priya newer than backup
    await new Promise((r) => setTimeout(r, 15));
    await updateFriend(priya.id, { name: "Priya Updated Locally" }, targetDb);

    const thirdMerge = await importLedgerBackup(backup, "merge", targetDb);
    expect(thirdMerge.updated).toBe(0);
    const localPriya = await targetDb.friends.get(priya.id);
    expect(localPriya?.name).toBe("Priya Updated Locally");

    // Newer incoming record updates older local record
    await new Promise((r) => setTimeout(r, 15));
    await updateFriend(priya.id, { name: "Priya Newer In Backup" }, testDb);
    const newerBackup = await exportLedgerBackup(testDb);

    const fourthMerge = await importLedgerBackup(newerBackup, "merge", targetDb);
    expect(fourthMerge.updated).toBeGreaterThanOrEqual(1);
    const updatedPriya = await targetDb.friends.get(priya.id);
    expect(updatedPriya?.name).toBe("Priya Newer In Backup");
  });

  it("rejects invalid payloads before writing and leaves existing DB intact", async () => {
    await getOrInitProfile({ displayName: "Aarav", defaultCurrency: "INR" }, testDb);
    const priya = await createFriend({ name: "Priya" }, testDb);
    const validBackup = await exportLedgerBackup(testDb);

    // 1. Corrupted / non-object JSON
    await expect(
      importLedgerBackup("not-an-object", "replace", testDb),
    ).rejects.toThrowError(BackupValidationError);

    // 2. Wrong schemaVersion
    await expect(
      importLedgerBackup({ ...validBackup, schemaVersion: 2 }, "replace", testDb),
    ).rejects.toThrowError(BackupValidationError);

    // 3. Broken payer sum
    const brokenSumBackup = structuredClone(validBackup);
    brokenSumBackup.data.expenses.push({
      id: createId(),
      description: "Bad Sum",
      totalMinor: 1000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: "me", paidMinor: 900 }],
      shares: [{ memberId: priya.id, owedMinor: 1000 }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await expect(
      importLedgerBackup(brokenSumBackup, "replace", testDb),
    ).rejects.toThrowError(BackupValidationError);

    // 4. Orphaned group/friend ID
    const orphanBackup = structuredClone(validBackup);
    orphanBackup.data.expenses.push({
      id: createId(),
      groupId: "missing-group",
      description: "Orphan",
      totalMinor: 1000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: "me", paidMinor: 1000 }],
      shares: [{ memberId: "missing-friend", owedMinor: 1000 }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await expect(
      importLedgerBackup(orphanBackup, "replace", testDb),
    ).rejects.toThrowError(BackupValidationError);

    // Verify original DB remained 100% intact
    const intactFriends = await listActiveFriends(testDb);
    expect(intactFriends).toHaveLength(1);
    expect(intactFriends[0]?.name).toBe("Priya");
  });

  it("enforces post-merge referential integrity across all conflict directions and preserves local profile when incoming profile is null", async () => {
    await getOrInitProfile({ displayName: "Aarav Local", defaultCurrency: "INR" }, targetDb);
    const priya = await createFriend({ name: "Priya" }, targetDb);
    const group = await createGroup(
      {
        name: "Goa Trip",
        type: "trip",
        currency: "INR",
        simplifyDebts: true,
        memberIds: ["me", priya.id],
      },
      targetDb,
    );
    const exp = await createExpense(
      {
        groupId: group.id,
        description: "Dinner",
        totalMinor: 1000,
        currency: "INR",
        category: "food",
        date: "2026-12-10",
        splitMode: "exact",
        payers: [{ memberId: "me", paidMinor: 1000 }],
        shares: [{ memberId: priya.id, owedMinor: 1000 }],
      },
      targetDb,
    );

    const baseBackup = await exportLedgerBackup(targetDb);

    // 1. Incoming newer soft-deleted friend conflicts with active local expense
    const deletedFriendBackup = structuredClone(baseBackup);
    deletedFriendBackup.data.friends[0]!.deletedAt = Date.now() + 10_000;
    deletedFriendBackup.data.friends[0]!.updatedAt = Date.now() + 10_000;
    deletedFriendBackup.data.expenses = [];
    await expect(
      importLedgerBackup(deletedFriendBackup, "merge", targetDb),
    ).rejects.toThrowError(BackupValidationError);
    expect((await targetDb.friends.get(priya.id))?.deletedAt).toBeUndefined();

    // 2. Incoming newer group with member removed conflicts with active local group expense
    const removedMemberGroupBackup = structuredClone(baseBackup);
    removedMemberGroupBackup.data.groups[0]!.memberIds = ["me"];
    removedMemberGroupBackup.data.groups[0]!.updatedAt = Date.now() + 10_000;
    removedMemberGroupBackup.data.expenses = [];
    await expect(
      importLedgerBackup(removedMemberGroupBackup, "merge", targetDb),
    ).rejects.toThrowError(BackupValidationError);
    expect((await targetDb.groups.get(group.id))?.memberIds).toEqual([
      "me",
      priya.id,
    ]);

    // 3. Incoming active expense referencing a newer locally soft-deleted friend
    const bob = await createFriend({ name: "Bob" }, targetDb);
    await targetDb.friends.update(bob.id, {
      deletedAt: Date.now() + 20_000,
      updatedAt: Date.now() + 20_000,
    });
    const activeExpOldFriendBackup = structuredClone(baseBackup);
    activeExpOldFriendBackup.data.friends.push({
      id: bob.id,
      name: "Bob",
      createdAt: 1000,
      updatedAt: 1000,
    });
    activeExpOldFriendBackup.data.expenses = [
      {
        ...exp,
        id: createId(),
        groupId: undefined,
        payers: [{ memberId: "me", paidMinor: 500 }],
        shares: [{ memberId: bob.id, owedMinor: 500 }],
        totalMinor: 500,
        updatedAt: Date.now() + 5_000,
      },
    ];
    await expect(
      importLedgerBackup(activeExpOldFriendBackup, "merge", targetDb),
    ).rejects.toThrowError(BackupValidationError);
    expect(await targetDb.expenses.count()).toBe(1);

    // 4. Incoming profile: null in merge mode preserves existing local profile
    const nullProfileBackup = structuredClone(baseBackup);
    nullProfileBackup.data.profile = null;
    nullProfileBackup.format = "splitlocal-backup"; // also verify legacy format acceptance
    await importLedgerBackup(nullProfileBackup, "merge", targetDb);
    const localProfile = await targetDb.profile.get("me");
    expect(localProfile?.displayName).toBe("Aarav Local");
  });
});

describe("buildExpensesCsv", () => {
  it("escapes commas, quotes, newlines, and formula-injection prefixes per RFC-4180", () => {
    const csv = buildExpensesCsv({
      meId: "me",
      meName: "Aarav",
      friends: [
        {
          id: "f1",
          name: "Priya",
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      groups: [
        {
          id: "g1",
          name: "Goa, 2026",
          type: "trip",
          currency: "INR",
          simplifyDebts: true,
          memberIds: ["me", "f1"],
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      expenses: [
        {
          id: "e1",
          groupId: "g1",
          description: '=CMD("calc")',
          totalMinor: 150000,
          currency: "INR",
          category: "food",
          date: "2026-12-10",
          splitMode: "exact",
          payers: [{ memberId: "me", paidMinor: 150000 }],
          shares: [{ memberId: "f1", owedMinor: 150000 }],
          note: 'Line 1\nLine "2"',
          createdAt: 1000,
          updatedAt: 1000,
        },
        {
          id: "e2",
          description: "+123",
          totalMinor: 5000,
          currency: "USD",
          category: "other",
          date: "2026-12-09",
          splitMode: "equal",
          payers: [{ memberId: "f1", paidMinor: 5000 }],
          shares: [{ memberId: "me", owedMinor: 5000 }],
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    expect(csv).toContain('"\'=CMD(""calc"")"');
    expect(csv).toContain("'+123");
    expect(csv).toContain('"Goa, 2026"');
    expect(csv).toContain('"Line 1\nLine ""2"""');
  });
});
