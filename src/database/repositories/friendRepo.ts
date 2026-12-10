import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { friendSchema } from "../schemas";
import type { Friend } from "../types";
import { appendChangeLog, resolveActorContext } from "./changeLogHelper";
import { RepositoryError } from "./errors";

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
  const actor = await resolveActorContext(database);
  const now = Date.now();
  const friend = friendSchema.parse({
    id: createId(),
    name: input.name,
    upiVpa: input.upiVpa,
    createdAt: now,
    updatedAt: now,
  });

  await database.transaction(
    "rw",
    [database.friends, database.changeLog],
    async () => {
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
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.friends, database.changeLog],
    async () => {
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
      }

      const now = Date.now();
      const updated = friendSchema.parse({
        ...existing,
        ...patch,
        id: existing.id,
        updatedAt: now,
      });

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

export async function archiveFriend(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.friends, database.changeLog],
    async () => {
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

export async function softDeleteFriend(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Friend> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [
      database.friends,
      database.expenses,
      database.settlements,
      database.changeLog,
    ],
    async () => {
      const existing = await database.friends.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Friend "${id}" not found`);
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
