import { db, type SplitLocalCoreDB } from "../database/db";
import { validateBackupPayload } from "../database/backupSchemas";
import { buildExpensesCsv } from "../modules/dashboard/csvExport";
import { getStorageEstimate, requestPersistentStorage } from "../shared/storage/persistence";
import type { LedgerApi } from "./types";
import { getOrInitProfile, updateProfile, getProfile } from "../database/repositories/profileRepo";
import { createFriend, updateFriend, archiveFriend, unarchiveFriend, softDeleteFriend, listActiveFriends, listArchivedFriends, listAllFriends } from "../database/repositories/friendRepo";
import { createGroup, updateGroup, addMember, removeMember, softDeleteGroup, restoreGroup, listActiveGroups, listDeletedGroups } from "../database/repositories/groupRepo";
import { createExpense, updateExpense, softDeleteExpense, restoreExpense, getExpenseHistory, listActiveExpenses, listDeletedExpenses } from "../database/repositories/expenseRepo";
import { recordSettlement, softDeleteSettlement, listActiveSettlements } from "../database/repositories/settlementRepo";
import { exportLedgerBackup, importLedgerBackup } from "../database/repositories/backupRepo";

export function createLocalLedgerApi(database: SplitLocalCoreDB = db): LedgerApi {
  return {
    async loadSnapshot() {
      const [profile, friends, archivedFriends, allFriends, groups, deletedGroups, expenses, deletedExpenses, settlements] =
        await Promise.all([
          getProfile(database),
          listActiveFriends(database),
          listArchivedFriends(database),
          listAllFriends(database),
          listActiveGroups(database),
          listDeletedGroups(database),
          listActiveExpenses(undefined, database),
          listDeletedExpenses(undefined, database),
          listActiveSettlements(undefined, database),
        ]);
      return { profile: profile ?? null, friends, archivedFriends, allFriends, groups, deletedGroups, expenses, deletedExpenses, settlements };
    },
    getStorageStatus: getStorageEstimate,
    requestPersistence: requestPersistentStorage,
    validateBackup: validateBackupPayload,
    exportExpensesCsv: buildExpensesCsv,
    getOrInitProfile: (defaults) => getOrInitProfile(defaults, database),
    updateProfile: (patch) => updateProfile(patch, database),
    createFriend: (input) => createFriend(input, database),
    updateFriend: (id, patch) => updateFriend(id, patch, database),
    archiveFriend: (id) => archiveFriend(id, database),
    unarchiveFriend: (id) => unarchiveFriend(id, database),
    softDeleteFriend: (id) => softDeleteFriend(id, database),
    createGroup: (input) => createGroup(input, database),
    updateGroup: (id, patch) => updateGroup(id, patch, database),
    addMember: (groupId, memberId) => addMember(groupId, memberId, database),
    removeMember: (groupId, memberId) => removeMember(groupId, memberId, database),
    softDeleteGroup: (id) => softDeleteGroup(id, database),
    restoreGroup: (id) => restoreGroup(id, database),
    createExpense: (input) => createExpense(input, database),
    updateExpense: (id, patch) => updateExpense(id, patch, database),
    softDeleteExpense: (id) => softDeleteExpense(id, database),
    restoreExpense: (id) => restoreExpense(id, database),
    getExpenseHistory: (expenseId) => getExpenseHistory(expenseId, database),
    recordSettlement: (input) => recordSettlement(input, database),
    softDeleteSettlement: (id) => softDeleteSettlement(id, database),
    exportBackup: () => exportLedgerBackup(database),
    importBackup: (rawJson, mode) => importLedgerBackup(rawJson, mode, database),
  };
}

export const localLedgerApi = createLocalLedgerApi();
