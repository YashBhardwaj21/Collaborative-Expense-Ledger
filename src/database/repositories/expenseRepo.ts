import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { expenseHistorySchema, expenseSchema } from "../schemas";
import type {
  ChangeLogOp,
  Expense,
  ExpenseHistory,
  ExpenseHistoryReason,
  ExpensePayer,
  ExpenseShare,
  SplitMode,
} from "../types";
import { appendChangeLog, resolveActorContext } from "./changeLogHelper";
import { RepositoryError } from "./errors";

export interface CreateExpenseInput {
  groupId?: string | undefined;
  description: string;
  totalMinor: number;
  currency: string;
  category: string;
  date: string;
  splitMode: SplitMode;
  payers: ExpensePayer[];
  shares: ExpenseShare[];
  note?: string | undefined;
  isRefund?: boolean | undefined;
}

export interface UpdateExpensePatch {
  groupId?: string | undefined;
  description?: string;
  totalMinor?: number;
  currency?: string;
  category?: string;
  date?: string;
  splitMode?: SplitMode;
  payers?: ExpensePayer[];
  shares?: ExpenseShare[];
  note?: string | undefined;
  isRefund?: boolean | undefined;
}

function assertBalancedExpense(expense: Expense): void {
  const paidSum = expense.payers.reduce(
    (sum, payer) => sum + payer.paidMinor,
    0,
  );
  if (paidSum !== expense.totalMinor) {
    throw new RepositoryError(
      "VALIDATION_ERROR",
      `Sum of payers (${paidSum}) must equal totalMinor (${expense.totalMinor})`,
    );
  }

  const owedSum = expense.shares.reduce(
    (sum, share) => sum + share.owedMinor,
    0,
  );
  if (owedSum !== expense.totalMinor) {
    throw new RepositoryError(
      "VALIDATION_ERROR",
      `Sum of shares (${owedSum}) must equal totalMinor (${expense.totalMinor})`,
    );
  }
}

const REASON_TO_CHANGELOG_OP: Readonly<Record<ExpenseHistoryReason, ChangeLogOp>> =
  {
    create: "CREATE",
    edit: "EDIT",
    delete: "DELETE",
    restore: "RESTORE",
  };

async function recordExpenseMutation(
  database: SplitLocalCoreDB,
  expense: Expense,
  reason: ExpenseHistoryReason,
  now: number,
  actor: { actorId: string; deviceId: string },
): Promise<void> {
  const existingHistory = await database.expenseHistory
    .where("expenseId")
    .equals(expense.id)
    .toArray();
  const nextVersion =
    existingHistory.reduce((max, entry) => Math.max(max, entry.version), 0) + 1;

  const historyEntry = expenseHistorySchema.parse({
    historyId: createId(),
    expenseId: expense.id,
    version: nextVersion,
    snapshot: expense,
    changedAt: now,
    reason,
  });

  await database.expenses.put(expense);
  await database.expenseHistory.add(historyEntry);
  await appendChangeLog(database, {
    entityType: "expense",
    entityId: expense.id,
    op: REASON_TO_CHANGELOG_OP[reason],
    createdAt: now,
    actor,
  });
}

export async function createExpense(
  input: CreateExpenseInput,
  database: SplitLocalCoreDB = db,
): Promise<Expense> {
  const actor = await resolveActorContext(database);
  const now = Date.now();
  const expense = expenseSchema.parse({
    ...input,
    id: createId(),
    createdAt: now,
    updatedAt: now,
  });
  assertBalancedExpense(expense);

  await database.transaction(
    "rw",
    [database.expenses, database.expenseHistory, database.changeLog],
    async () => {
      await recordExpenseMutation(database, expense, "create", now, actor);
    },
  );

  return expense;
}

export async function updateExpense(
  id: string,
  patch: UpdateExpensePatch,
  database: SplitLocalCoreDB = db,
): Promise<Expense> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.expenses, database.expenseHistory, database.changeLog],
    async () => {
      const existing = await database.expenses.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Expense "${id}" not found`);
      }

      const now = Date.now();
      const updated = expenseSchema.parse({
        ...existing,
        ...patch,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: now,
      });
      assertBalancedExpense(updated);

      await recordExpenseMutation(database, updated, "edit", now, actor);
      return updated;
    },
  );
}

export async function softDeleteExpense(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Expense> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.expenses, database.expenseHistory, database.changeLog],
    async () => {
      const existing = await database.expenses.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Expense "${id}" not found`);
      }

      const now = Date.now();
      const deleted = expenseSchema.parse({
        ...existing,
        deletedAt: now,
        updatedAt: now,
      });

      await recordExpenseMutation(database, deleted, "delete", now, actor);
      return deleted;
    },
  );
}

export async function restoreExpense(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Expense> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [
      database.expenses,
      database.expenseHistory,
      database.changeLog,
      database.friends,
    ],
    async () => {
      const existing = await database.expenses.get(id);
      if (!existing) {
        throw new RepositoryError("NOT_FOUND", `Expense "${id}" not found`);
      }
      if (existing.deletedAt === undefined) {
        return existing;
      }

      const referencedFriendIds = Array.from(
        new Set([
          ...existing.payers.map((payer) => payer.memberId),
          ...existing.shares.map((share) => share.memberId),
        ]),
      ).filter((memberId) => memberId !== "me");

      if (referencedFriendIds.length > 0) {
        const friends = await database.friends.bulkGet(referencedFriendIds);
        const deletedFriend = friends.find(
          (friend) => friend !== undefined && friend.deletedAt !== undefined,
        );
        if (deletedFriend) {
          throw new RepositoryError(
            "REFERENCED_ENTITY",
            `Cannot restore expense "${id}" while referenced friend "${deletedFriend.id}" is deleted`,
          );
        }
      }

      const now = Date.now();
      const restored = expenseSchema.parse({
        ...existing,
        deletedAt: undefined,
        updatedAt: now,
      });

      await recordExpenseMutation(database, restored, "restore", now, actor);
      return restored;
    },
  );
}

export async function getExpenseHistory(
  expenseId: string,
  database: SplitLocalCoreDB = db,
): Promise<ExpenseHistory[]> {
  const entries = await database.expenseHistory
    .where("expenseId")
    .equals(expenseId)
    .toArray();
  return entries.sort((a, b) => a.version - b.version);
}

export async function listActiveExpenses(
  groupId?: string,
  database: SplitLocalCoreDB = db,
): Promise<Expense[]> {
  const all = await database.expenses.toArray();
  return all.filter(
    (expense) =>
      expense.deletedAt === undefined &&
      (groupId === undefined || expense.groupId === groupId),
  );
}
