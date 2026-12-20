import { z } from "zod";
import {
  changeLogEntrySchema,
  expenseHistorySchema,
  expenseSchema,
  friendSchema,
  groupSchema,
  localProfileSchema,
  settlementSchema,
} from "./schemas";
import type {
  ChangeLogEntry,
  Expense,
  ExpenseHistory,
  Friend,
  Group,
  LocalProfile,
  Settlement,
} from "./types";

export const BackupEnvelopeSchema = z.object({
  format: z.enum(["untangle-backup", "splitlocal-backup"]),
  schemaVersion: z.literal(1),
  exportedAt: z.string().datetime(),
  data: z.object({
    profile: localProfileSchema.nullable(),
    friends: z.array(
      friendSchema.refine((friend) => friend.id !== "me", {
        message: 'Friend ID cannot be "me".',
      }),
    ),
    groups: z.array(groupSchema),
    expenses: z.array(expenseSchema),
    settlements: z.array(settlementSchema),
    expenseHistory: z.array(expenseHistorySchema),
    changeLog: z.array(changeLogEntrySchema),
  }),
});

export interface SplitLocalBackup {
  format: "untangle-backup" | "splitlocal-backup";
  schemaVersion: 1;
  exportedAt: string;
  data: {
    profile: LocalProfile | null;
    friends: Friend[];
    groups: Group[];
    expenses: Expense[];
    settlements: Settlement[];
    expenseHistory: ExpenseHistory[];
    changeLog: ChangeLogEntry[];
  };
}

export interface BackupRecordCounts {
  friends: number;
  groups: number;
  expenses: number;
  settlements: number;
  expenseHistory: number;
  changeLog: number;
}

export type BackupValidationResult =
  | {
      ok: true;
      backup: SplitLocalBackup;
      counts: BackupRecordCounts;
    }
  | {
      ok: false;
      errors: string[];
    };

function collectDuplicateIds(
  items: ReadonlyArray<Record<string, unknown>>,
  key: string,
  label: string,
  errors: string[],
): Set<string> {
  const seen = new Set<string>();
  for (const item of items) {
    const id = String(item[key] ?? "");
    if (seen.has(id)) {
      errors.push(`Duplicate ${label} "${id}" found in backup.`);
    } else {
      seen.add(id);
    }
  }
  return seen;
}

export function validateBackupPayload(rawJson: unknown): BackupValidationResult {
  const parsed = BackupEnvelopeSchema.safeParse(rawJson);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${path}${issue.message}`;
    });
    return {
      ok: false,
      errors: errors.length > 0 ? errors : ["Invalid backup file structure."],
    };
  }

  const backup = parsed.data as unknown as SplitLocalBackup;
  const { data } = backup;
  const errors: string[] = [];

  const friendIds = collectDuplicateIds(
    data.friends as unknown as ReadonlyArray<Record<string, unknown>>,
    "id",
    "friend ID",
    errors,
  );
  const groupIds = collectDuplicateIds(
    data.groups as unknown as ReadonlyArray<Record<string, unknown>>,
    "id",
    "group ID",
    errors,
  );
  const expenseIds = collectDuplicateIds(
    data.expenses as unknown as ReadonlyArray<Record<string, unknown>>,
    "id",
    "expense ID",
    errors,
  );
  collectDuplicateIds(
    data.settlements as unknown as ReadonlyArray<Record<string, unknown>>,
    "id",
    "settlement ID",
    errors,
  );
  collectDuplicateIds(
    data.expenseHistory as unknown as ReadonlyArray<Record<string, unknown>>,
    "historyId",
    "expenseHistory ID",
    errors,
  );
  collectDuplicateIds(
    data.changeLog as unknown as ReadonlyArray<Record<string, unknown>>,
    "changeId",
    "changeLog ID",
    errors,
  );

  const isKnownMember = (memberId: string): boolean =>
    memberId === "me" || friendIds.has(memberId);

  for (const entry of data.expenseHistory) {
    if (!expenseIds.has(entry.expenseId)) {
      errors.push(`Expense history "${entry.historyId}" references missing expense "${entry.expenseId}".`);
    }
    let snapshotPaid = 0n;
    for (const payer of entry.snapshot.payers) {
      snapshotPaid += BigInt(payer.paidMinor);
    }
    let snapshotOwed = 0n;
    for (const share of entry.snapshot.shares) {
      snapshotOwed += BigInt(share.owedMinor);
    }
    const snapshotTotal = BigInt(entry.snapshot.totalMinor);
    if (snapshotPaid !== snapshotTotal) {
      errors.push(
        `Expense history "${entry.historyId}" snapshot payers sum (${snapshotPaid}) does not match totalMinor (${snapshotTotal}).`,
      );
    }
    if (snapshotOwed !== snapshotTotal) {
      errors.push(
        `Expense history "${entry.historyId}" snapshot shares sum (${snapshotOwed}) does not match totalMinor (${snapshotTotal}).`,
      );
    }
  }

  for (const group of data.groups) {
    for (const memberId of group.memberIds) {
      if (!isKnownMember(memberId)) {
        errors.push(
          `Group "${group.id}" references unknown member "${memberId}".`,
        );
      }
    }
  }

  for (const expense of data.expenses) {
    if (expense.groupId !== undefined && !groupIds.has(expense.groupId)) {
      errors.push(
        `Expense "${expense.id}" references missing group "${expense.groupId}".`,
      );
    }

    let paidSum = 0n;
    for (const payer of expense.payers) {
      if (!isKnownMember(payer.memberId)) {
        errors.push(
          `Expense "${expense.id}" payer references unknown member "${payer.memberId}".`,
        );
      }
      paidSum += BigInt(payer.paidMinor);
    }

    let owedSum = 0n;
    for (const share of expense.shares) {
      if (!isKnownMember(share.memberId)) {
        errors.push(
          `Expense "${expense.id}" share references unknown member "${share.memberId}".`,
        );
      }
      owedSum += BigInt(share.owedMinor);
    }

    const total = BigInt(expense.totalMinor);
    if (paidSum !== total) {
      errors.push(
        `Expense "${expense.id}" payers sum (${paidSum}) does not match totalMinor (${total}).`,
      );
    }
    if (owedSum !== total) {
      errors.push(
        `Expense "${expense.id}" shares sum (${owedSum}) does not match totalMinor (${total}).`,
      );
    }
  }

  for (const settlement of data.settlements) {
    if (settlement.groupId !== undefined && !groupIds.has(settlement.groupId)) {
      errors.push(
        `Settlement "${settlement.id}" references missing group "${settlement.groupId}".`,
      );
    }
    if (!isKnownMember(settlement.fromMemberId)) {
      errors.push(
        `Settlement "${settlement.id}" references unknown fromMemberId "${settlement.fromMemberId}".`,
      );
    }
    if (!isKnownMember(settlement.toMemberId)) {
      errors.push(
        `Settlement "${settlement.id}" references unknown toMemberId "${settlement.toMemberId}".`,
      );
    }
    if (settlement.fromMemberId === settlement.toMemberId) {
      errors.push(
        `Settlement "${settlement.id}" cannot be a self-transfer ("${settlement.fromMemberId}").`,
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    backup,
    counts: {
      friends: data.friends.length,
      groups: data.groups.length,
      expenses: data.expenses.length,
      settlements: data.settlements.length,
      expenseHistory: data.expenseHistory.length,
      changeLog: data.changeLog.length,
    },
  };
}
