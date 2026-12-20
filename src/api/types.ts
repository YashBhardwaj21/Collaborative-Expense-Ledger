import type { Expense, ExpenseHistory, Friend, Group, LocalProfile, Settlement } from "../database/types";
import type { SplitLocalBackup, validateBackupPayload } from "../database/backupSchemas";
import type { buildExpensesCsv } from "../modules/dashboard/csvExport";
import type { PersistentStorageStatus, StorageEstimateResult } from "../shared/storage/persistence";
import type { ProfileDefaults, ProfilePatch } from "../database/repositories/profileRepo";
import type { CreateFriendInput, UpdateFriendPatch } from "../database/repositories/friendRepo";
import type { CreateGroupInput, UpdateGroupPatch } from "../database/repositories/groupRepo";
import type { CreateExpenseInput, UpdateExpensePatch } from "../database/repositories/expenseRepo";
import type { RecordSettlementInput } from "../database/repositories/settlementRepo";
import type { BackupImportResult } from "../database/repositories/backupRepo";

export type { ProfileDefaults, ProfilePatch, CreateFriendInput, UpdateFriendPatch, CreateGroupInput, UpdateGroupPatch, CreateExpenseInput, UpdateExpensePatch, RecordSettlementInput, BackupImportResult };

export interface LedgerSnapshot {
  profile: LocalProfile | null;
  friends: Friend[];
  archivedFriends: Friend[];
  allFriends: Friend[];
  groups: Group[];
  deletedGroups: Group[];
  expenses: Expense[];
  deletedExpenses: Expense[];
  settlements: Settlement[];
}

export type ApiResult<T> =
  | { committed: true; data: T; refreshError: Error | null }
  | { committed: false; error: unknown };

export interface LedgerApi {
  loadSnapshot(): Promise<LedgerSnapshot>;
  getStorageStatus(): Promise<StorageEstimateResult>;
  requestPersistence(): Promise<PersistentStorageStatus>;
  validateBackup(rawJson: unknown): ReturnType<typeof validateBackupPayload>;
  exportExpensesCsv(input: Parameters<typeof buildExpensesCsv>[0]): string;
  getOrInitProfile(defaults?: ProfileDefaults): Promise<LocalProfile>;
  updateProfile(patch: ProfilePatch): Promise<LocalProfile>;
  createFriend(input: CreateFriendInput): Promise<Friend>;
  updateFriend(id: string, patch: UpdateFriendPatch): Promise<Friend>;
  archiveFriend(id: string): Promise<Friend>;
  unarchiveFriend(id: string): Promise<Friend>;
  softDeleteFriend(id: string): Promise<Friend>;
  createGroup(input: CreateGroupInput): Promise<Group>;
  updateGroup(id: string, patch: UpdateGroupPatch): Promise<Group>;
  addMember(groupId: string, memberId: string): Promise<Group>;
  removeMember(groupId: string, memberId: string): Promise<Group>;
  softDeleteGroup(id: string): Promise<Group>;
  restoreGroup(id: string): Promise<Group>;
  createExpense(input: CreateExpenseInput): Promise<Expense>;
  updateExpense(id: string, patch: UpdateExpensePatch): Promise<Expense>;
  softDeleteExpense(id: string): Promise<Expense>;
  restoreExpense(id: string): Promise<Expense>;
  getExpenseHistory(expenseId: string): Promise<ExpenseHistory[]>;
  recordSettlement(input: RecordSettlementInput): Promise<Settlement>;
  softDeleteSettlement(id: string): Promise<Settlement>;
  exportBackup(): Promise<SplitLocalBackup>;
  importBackup(rawJson: unknown, mode: "merge" | "replace"): Promise<BackupImportResult>;
}
