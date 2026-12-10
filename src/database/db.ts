import Dexie, { type EntityTable } from "dexie";
import type {
  ChangeLogEntry,
  Expense,
  ExpenseHistory,
  Friend,
  Group,
  LocalProfile,
  Settlement,
} from "./types";

export class SplitLocalCoreDB extends Dexie {
  profile!: EntityTable<LocalProfile, "id">;
  friends!: EntityTable<Friend, "id">;
  groups!: EntityTable<Group, "id">;
  expenses!: EntityTable<Expense, "id">;
  settlements!: EntityTable<Settlement, "id">;
  expenseHistory!: EntityTable<ExpenseHistory, "historyId">;
  changeLog!: EntityTable<ChangeLogEntry, "changeId">;

  constructor(name = "SplitLocalCoreDB") {
    super(name);
    this.version(1).stores({
      profile: "id",
      friends: "id, name, archivedAt, deletedAt, updatedAt",
      groups: "id, type, deletedAt, updatedAt",
      expenses: "id, groupId, date, category, deletedAt, updatedAt",
      settlements:
        "id, groupId, fromMemberId, toMemberId, confirmedAt, deletedAt",
      expenseHistory: "historyId, expenseId, [expenseId+version], changedAt",
      changeLog: "changeId, [entityType+entityId], entityId, createdAt",
    });
  }
}

/**
 * Creates an isolated SplitLocalCoreDB instance (useful for testing).
 */
export function createDatabase(name?: string): SplitLocalCoreDB {
  return new SplitLocalCoreDB(name);
}

export const db = createDatabase();
