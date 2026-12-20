import {
  type SplitLocalBackup,
  validateBackupPayload,
} from "../backupSchemas";
import { db, type SplitLocalCoreDB } from "../db";
import type { Expense, Friend, Group, Settlement } from "../types";
import {
  AccountingInvariantError,
  calculateBalancesByCurrency,
  calculateCrossGroupFriendBalances,
} from "../../modules/balances";

function assertActiveReferentialIntegrity(
  friends: Iterable<Friend>,
  groups: Iterable<Group>,
  expenses: Iterable<Expense>,
  settlements: Iterable<Settlement>,
  contextLabel: string,
): void {
  const activeFriendIds = new Set<string>();
  for (const friend of friends) {
    if (friend.deletedAt === undefined) {
      activeFriendIds.add(friend.id);
    }
  }
  const activeGroupsById = new Map<string, Group>();
  for (const group of groups) {
    if (group.deletedAt === undefined) {
      activeGroupsById.set(group.id, group);
    }
  }

  const isActiveMember = (memberId: string): boolean =>
    memberId === "me" || activeFriendIds.has(memberId);

  const errors: string[] = [];

  for (const group of activeGroupsById.values()) {
    for (const memberId of group.memberIds) {
      if (!isActiveMember(memberId)) {
        errors.push(
          `${contextLabel}: active group "${group.id}" references inactive or deleted member "${memberId}".`,
        );
      }
    }
  }

  for (const expense of expenses) {
    if (expense.deletedAt !== undefined) {
      continue;
    }
    const memberIds = [
      ...expense.payers.map((p) => p.memberId),
      ...expense.shares.map((s) => s.memberId),
    ];
    for (const memberId of memberIds) {
      if (!isActiveMember(memberId)) {
        errors.push(
          `${contextLabel}: active expense "${expense.id}" references inactive or deleted member "${memberId}".`,
        );
      }
    }
    if (expense.groupId !== undefined) {
      const group = activeGroupsById.get(expense.groupId);
      if (!group) {
        errors.push(
          `${contextLabel}: active expense "${expense.id}" references inactive or deleted group "${expense.groupId}".`,
        );
      } else {
        for (const memberId of memberIds) {
          if (!group.memberIds.includes(memberId)) {
            errors.push(
              `${contextLabel}: active expense "${expense.id}" references member "${memberId}" removed from group "${group.id}".`,
            );
          }
        }
      }
    }
  }

  for (const settlement of settlements) {
    if (settlement.deletedAt !== undefined) {
      continue;
    }
    const memberIds = [settlement.fromMemberId, settlement.toMemberId];
    for (const memberId of memberIds) {
      if (!isActiveMember(memberId)) {
        errors.push(
          `${contextLabel}: active settlement "${settlement.id}" references inactive or deleted member "${memberId}".`,
        );
      }
    }
    if (settlement.groupId !== undefined) {
      const group = activeGroupsById.get(settlement.groupId);
      if (!group) {
        errors.push(
          `${contextLabel}: active settlement "${settlement.id}" references inactive or deleted group "${settlement.groupId}".`,
        );
      } else {
        for (const memberId of memberIds) {
          if (!group.memberIds.includes(memberId)) {
            errors.push(
              `${contextLabel}: active settlement "${settlement.id}" references member "${memberId}" removed from group "${group.id}".`,
            );
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new BackupValidationError(errors);
  }
}

function assertSafeLedgerBalances(
  groups: Iterable<Group>,
  expenses: Iterable<Expense>,
  settlements: Iterable<Settlement>,
): void {
  const groupRows = Array.from(groups);
  const expenseRows = Array.from(expenses);
  const settlementRows = Array.from(settlements);
  try {
    calculateBalancesByCurrency(expenseRows, settlementRows);
    calculateCrossGroupFriendBalances("me", groupRows, expenseRows, settlementRows);
  } catch (error) {
    if (error instanceof AccountingInvariantError) {
      throw new BackupValidationError([error.message]);
    }
    throw error;
  }
}

export class BackupValidationError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super(errors[0] ?? "Invalid backup payload");
    this.name = "BackupValidationError";
    this.errors = errors;
  }
}

export interface BackupImportResult {
  added: number;
  updated: number;
  skipped: number;
}

/**
 * Exports all 7 IndexedDB stores atomically into a schema-compliant JSON backup envelope.
 */
export async function exportLedgerBackup(
  database: SplitLocalCoreDB = db,
): Promise<SplitLocalBackup> {
  return database.transaction(
    "r",
    [
      database.profile,
      database.friends,
      database.groups,
      database.expenses,
      database.settlements,
      database.expenseHistory,
      database.changeLog,
    ],
    async () => {
      const [
        profile,
        friends,
        groups,
        expenses,
        settlements,
        expenseHistory,
        changeLog,
      ] = await Promise.all([
        database.profile.get("me"),
        database.friends.toArray(),
        database.groups.toArray(),
        database.expenses.toArray(),
        database.settlements.toArray(),
        database.expenseHistory.toArray(),
        database.changeLog.toArray(),
      ]);

      return {
        format: "untangle-backup",
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        data: {
          profile: profile ?? null,
          friends,
          groups,
          expenses,
          settlements,
          expenseHistory,
          changeLog,
        },
      };
    },
  );
}

/**
 * Validates and imports a backup payload atomically in either "merge" or "replace" mode.
 */
export async function importLedgerBackup(
  rawJson: unknown,
  mode: "merge" | "replace",
  database: SplitLocalCoreDB = db,
): Promise<BackupImportResult> {
  const validation = validateBackupPayload(rawJson);
  if (!validation.ok) {
    throw new BackupValidationError(validation.errors);
  }

  const { data } = validation.backup;

  return database.transaction(
    "rw",
    [
      database.profile,
      database.friends,
      database.groups,
      database.expenses,
      database.settlements,
      database.expenseHistory,
      database.changeLog,
    ],
    async () => {
      let added = 0;
      let updated = 0;
      let skipped = 0;

      if (mode === "replace") {
        assertActiveReferentialIntegrity(
          data.friends,
          data.groups,
          data.expenses,
          data.settlements,
          "Replace conflict",
        );

        assertSafeLedgerBalances(data.groups, data.expenses, data.settlements);
        await Promise.all([
          database.profile.clear(),
          database.friends.clear(),
          database.groups.clear(),
          database.expenses.clear(),
          database.settlements.clear(),
          database.expenseHistory.clear(),
          database.changeLog.clear(),
        ]);

        if (data.profile !== null) {
          await database.profile.put(data.profile);
          added += 1;
        }
        if (data.friends.length > 0) {
          await database.friends.bulkPut(data.friends);
          added += data.friends.length;
        }
        if (data.groups.length > 0) {
          await database.groups.bulkPut(data.groups);
          added += data.groups.length;
        }
        if (data.expenses.length > 0) {
          await database.expenses.bulkPut(data.expenses);
          added += data.expenses.length;
        }
        if (data.settlements.length > 0) {
          await database.settlements.bulkPut(data.settlements);
          added += data.settlements.length;
        }
        if (data.expenseHistory.length > 0) {
          await database.expenseHistory.bulkPut(data.expenseHistory);
          added += data.expenseHistory.length;
        }
        if (data.changeLog.length > 0) {
          await database.changeLog.bulkPut(data.changeLog);
          added += data.changeLog.length;
        }

        return { added, updated, skipped };
      }

      // Merge mode (idempotent by primary key, newer updatedAt wins)
      // Compute merged candidate state in memory first so post-merge referential
      // integrity can be verified before writing any entity.
      const [
        existingProfile,
        existingFriends,
        existingGroups,
        existingExpenses,
        existingSettlements,
      ] = await Promise.all([
        database.profile.get("me"),
        database.friends.toArray(),
        database.groups.toArray(),
        database.expenses.toArray(),
        database.settlements.toArray(),
      ]);

      const computeMerged = <T extends { id: string; updatedAt: number }>(
        existingItems: readonly T[],
        incomingItems: readonly T[],
      ): { mergedMap: Map<string, T>; toPut: T[] } => {
        const mergedMap = new Map<string, T>(
          existingItems.map((item) => [item.id, item]),
        );
        const toPut: T[] = [];

        for (const item of incomingItems) {
          const existing = mergedMap.get(item.id);
          if (!existing) {
            mergedMap.set(item.id, item);
            toPut.push(item);
            added += 1;
          } else if (item.updatedAt > existing.updatedAt) {
            mergedMap.set(item.id, item);
            toPut.push(item);
            updated += 1;
          } else {
            skipped += 1;
          }
        }

        return { mergedMap, toPut };
      };

      const mergedFriends = computeMerged(existingFriends, data.friends);
      const mergedGroups = computeMerged(existingGroups, data.groups);
      const mergedExpenses = computeMerged(existingExpenses, data.expenses);
      const mergedSettlements = computeMerged(
        existingSettlements,
        data.settlements,
      );

      // Post-merge referential integrity check across all active merged records
      assertActiveReferentialIntegrity(
        mergedFriends.mergedMap.values(),
        mergedGroups.mergedMap.values(),
        mergedExpenses.mergedMap.values(),
        mergedSettlements.mergedMap.values(),
        "Merge conflict",
      );
      assertSafeLedgerBalances(
        mergedGroups.mergedMap.values(),
        mergedExpenses.mergedMap.values(),
        mergedSettlements.mergedMap.values(),
      );

      if (data.profile !== null) {
        if (!existingProfile) {
          await database.profile.put(data.profile);
          added += 1;
        } else if (data.profile.updatedAt > existingProfile.updatedAt) {
          await database.profile.put(data.profile);
          updated += 1;
        } else {
          skipped += 1;
        }
      }

      if (mergedFriends.toPut.length > 0) {
        await database.friends.bulkPut(mergedFriends.toPut);
      }
      if (mergedGroups.toPut.length > 0) {
        await database.groups.bulkPut(mergedGroups.toPut);
      }
      if (mergedExpenses.toPut.length > 0) {
        await database.expenses.bulkPut(mergedExpenses.toPut);
      }
      if (mergedSettlements.toPut.length > 0) {
        await database.settlements.bulkPut(mergedSettlements.toPut);
      }

      for (const history of data.expenseHistory) {
        const existing = await database.expenseHistory.get(history.historyId);
        if (!existing) {
          await database.expenseHistory.put(history);
          added += 1;
        } else {
          skipped += 1;
        }
      }

      for (const entry of data.changeLog) {
        const existing = await database.changeLog.get(entry.changeId);
        if (!existing) {
          await database.changeLog.put(entry);
          added += 1;
        } else {
          skipped += 1;
        }
      }

      return { added, updated, skipped };
    },
  );
}
