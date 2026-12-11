import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { friendSchema } from "../schemas";
import type { Friend } from "../types";
import { appendChangeLog, resolveActorContext } from "./changeLogHelper";
import { RepositoryError } from "./errors";
import { omitUndefinedFields } from "./integrityHelper";

export interface CreateFriendInput {
  name: string;
  upiVpa?: string;
}

export interface UpdateFriendPatch {
  name?: string;
  upiVpa?: string | undefined;
}

export async function createFriend(
  input: CreateFriendInput,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  const now = Date.now();
  const rawFriend = friendSchema.parse({
    id: createId(),
    name: input.name,
    upiVpa: input.upiVpa,
    createdAt: now,
    updatedAt: now,
  });
  const friend = omitUndefinedFields(
    rawFriend as unknown as Record<string, unknown>,
  ) as unknown as Friend;

  await database.transaction(
    "rw",
    [database.friends, database.profile, database.changeLog],
    async () => {
      const actor = await resolveActorContext(database);
      await database.friends.add(friend);
      await appendChangeLog(database, {
        entityType: "friend",
        entityId: friend.id,
        op: "CREATE",
        createdAt: now,
        actor,
      });
    },
  );

  return friend;
}

export async function updateFriend(
  id: string,
  patch: UpdateFriendPatch,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  return database.transaction(
    "rw",
    [database.friends, database.profile, database.changeLog],
    async () => {
      const actor = await resolveActorContext(database);
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
      }

      const now = Date.now();
      const merged: Record<string, unknown> = {
        ...existing,
        ...patch,
        id: existing.id,
        updatedAt: now,
      };
      if (Object.hasOwn(patch, "upiVpa") && patch.upiVpa === undefined) {
        delete merged["upiVpa"];
      }
      const rawUpdated = friendSchema.parse(merged);
      const updated = omitUndefinedFields(
        rawUpdated as unknown as Record<string, unknown>,
      ) as unknown as Friend;

      await database.friends.put(updated);
      await appendChangeLog(database, {
        entityType: "friend",
        entityId: updated.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return updated;
    },
  );
}

export async function listActiveFriends(
  database: SplitLocalCoreDB = db,
): Promise<Friend[]> {
  const all = await database.friends.toArray();
  return all.filter(
    (friend) => friend.deletedAt === undefined && friend.archivedAt === undefined,
  );
}

export async function listArchivedFriends(
  database: SplitLocalCoreDB = db,
): Promise<Friend[]> {
  const all = await database.friends.toArray();
  return all.filter(
    (friend) => friend.deletedAt === undefined && friend.archivedAt !== undefined,
  );
}

export async function listAllFriends(
  database: SplitLocalCoreDB = db,
): Promise<Friend[]> {
  return database.friends.toArray();
}

export async function archiveFriend(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  return database.transaction(
    "rw",
    [database.friends, database.profile, database.changeLog],
    async () => {
      const actor = await resolveActorContext(database);
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
      }

      const now = Date.now();
      const archived = friendSchema.parse({
        ...existing,
        archivedAt: existing.archivedAt ?? now,
        updatedAt: now,
      });

      await database.friends.put(archived);
      await appendChangeLog(database, {
        entityType: "friend",
        entityId: archived.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return archived;
    },
  );
}

export async function unarchiveFriend(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  return database.transaction(
    "rw",
    [database.friends, database.profile, database.changeLog],
    async () => {
      const actor = await resolveActorContext(database);
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
      }

      if (existing.archivedAt === undefined) {
        return existing;
      }

      const now = Date.now();
      const rawUnarchived = friendSchema.parse({
        ...existing,
        archivedAt: undefined,
        updatedAt: now,
      });
      const unarchived = omitUndefinedFields(
        rawUnarchived as unknown as Record<string, unknown>,
      ) as unknown as Friend;

      await database.friends.put(unarchived);
      await appendChangeLog(database, {
        entityType: "friend",
        entityId: unarchived.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return unarchived;
    },
  );
}

/**
 * Soft-deletes a friend if they are not referenced by any active (non-deleted)
 * expense (`payers` or `shares`) or active settlement (`fromMemberId` or `toMemberId`).
 * Soft-deleted expenses/settlements do not block friend deletion so a mistaken
 * friend can be removed after deleting the expense, while the soft-deleted friend
 * record remains available for lookup if an expense is later restored.
 */
export async function softDeleteFriend(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  return database.transaction(
    "rw",
    [
      database.friends,
      database.groups,
      database.expenses,
      database.settlements,
      database.profile,
      database.changeLog,
    ],
    async () => {
      const actor = await resolveActorContext(database);
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
      }

      const activeGroups = (await database.groups.toArray()).filter(
        (group) => group.deletedAt === undefined,
      );
      const referencedInGroups = activeGroups.some((group) =>
        group.memberIds.includes(id),
      );
      if (referencedInGroups) {
        throw new RepositoryError(
          "REFERENCED_ENTITY",
          `Cannot delete friend "${id}" while they belong to an active group; remove them from the group first`,
        );
      }

      const activeExpenses = (await database.expenses.toArray()).filter(
        (expense) => expense.deletedAt === undefined,
      );
      const referencedInExpenses = activeExpenses.some(
        (expense) =>
          expense.payers.some((payer) => payer.memberId === id) ||
          expense.shares.some((share) => share.memberId === id),
      );

      if (referencedInExpenses) {
        throw new RepositoryError(
          "REFERENCED_ENTITY",
          `Cannot delete friend "${id}" while referenced by active expenses; archive instead`,
        );
      }

      const activeSettlements = (await database.settlements.toArray()).filter(
        (settlement) => settlement.deletedAt === undefined,
      );
      const referencedInSettlements = activeSettlements.some(
        (settlement) =>
          settlement.fromMemberId === id || settlement.toMemberId === id,
      );

      if (referencedInSettlements) {
        throw new RepositoryError(
          "REFERENCED_ENTITY",
          `Cannot delete friend "${id}" while referenced by active settlements; archive instead`,
        );
      }

      const now = Date.now();
      const deleted = friendSchema.parse({
        ...existing,
        deletedAt: now,
        updatedAt: now,
      });

      await database.friends.put(deleted);
      await appendChangeLog(database, {
        entityType: "friend",
        entityId: deleted.id,
        op: "DELETE",
        createdAt: now,
        actor,
      });

      return deleted;
    },
  );
}
