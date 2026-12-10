import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { groupSchema } from "../schemas";
import type { Group, GroupType } from "../types";
import { appendChangeLog, resolveActorContext } from "./changeLogHelper";
import { RepositoryError } from "./errors";

export interface CreateGroupInput {
  name: string;
  type: GroupType;
  currency: string;
  simplifyDebts?: boolean;
  memberIds: string[];
}

export interface UpdateGroupPatch {
  name?: string;
  type?: GroupType;
  currency?: string;
  simplifyDebts?: boolean;
}

function normalizeMemberId(memberId: string): string {
  return groupSchema.shape.memberIds.element.parse(memberId);
}

export async function createGroup(
  input: CreateGroupInput,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  const now = Date.now();
  const group = groupSchema.parse({
    id: createId(),
    name: input.name,
    type: input.type,
    currency: input.currency,
    simplifyDebts: input.simplifyDebts ?? true,
    memberIds: Array.from(new Set(input.memberIds.map(normalizeMemberId))),
    createdAt: now,
    updatedAt: now,
  });

  await database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      await database.groups.add(group);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: group.id,
        op: "CREATE",
        createdAt: now,
        actor,
      });
    },
  );

  return group;
}

export async function updateGroup(
  id: string,
  patch: UpdateGroupPatch,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      const existing = await database.groups.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Group "${id}" not found`);
      }

      const now = Date.now();
      const updated = groupSchema.parse({
        ...existing,
        ...patch,
        id: existing.id,
        updatedAt: now,
      });

      await database.groups.put(updated);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: updated.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return updated;
    },
  );
}

export async function addMember(
  groupId: string,
  memberId: string,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      const existing = await database.groups.get(groupId);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Group "${groupId}" not found`);
      }

      const normalizedMemberId = normalizeMemberId(memberId);

      if (existing.memberIds.includes(normalizedMemberId)) {
        return existing;
      }

      const now = Date.now();
      const updated = groupSchema.parse({
        ...existing,
        memberIds: [...existing.memberIds, normalizedMemberId],
        updatedAt: now,
      });

      await database.groups.put(updated);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: updated.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return updated;
    },
  );
}

export async function removeMember(
  groupId: string,
  memberId: string,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      const existing = await database.groups.get(groupId);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Group "${groupId}" not found`);
      }

      const normalizedMemberId = normalizeMemberId(memberId);

      if (!existing.memberIds.includes(normalizedMemberId)) {
        return existing;
      }

      const now = Date.now();
      const updated = groupSchema.parse({
        ...existing,
        memberIds: existing.memberIds.filter((id) => id !== normalizedMemberId),
        updatedAt: now,
      });

      await database.groups.put(updated);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: updated.id,
        op: "EDIT",
        createdAt: now,
        actor,
      });

      return updated;
    },
  );
}

export async function listActiveGroups(
  database: SplitLocalCoreDB = db,
): Promise<Group[]> {
  const all = await database.groups.toArray();
  return all.filter((group) => group.deletedAt === undefined);
}

export async function softDeleteGroup(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      const existing = await database.groups.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Group "${id}" not found`);
      }

      const now = Date.now();
      const deleted = groupSchema.parse({
        ...existing,
        deletedAt: now,
        updatedAt: now,
      });

      await database.groups.put(deleted);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: deleted.id,
        op: "DELETE",
        createdAt: now,
        actor,
      });

      return deleted;
    },
  );
}

export async function restoreGroup(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Group> {
  const actor = await resolveActorContext(database);
  return database.transaction(
    "rw",
    [database.groups, database.changeLog],
    async () => {
      const existing = await database.groups.get(id);
      if (!existing) {
        throw new RepositoryError("NOT_FOUND", `Group "${id}" not found`);
      }

      if (existing.deletedAt === undefined) {
        return existing;
      }

      const now = Date.now();
      const restored = groupSchema.parse({
        ...existing,
        deletedAt: undefined,
        updatedAt: now,
      });

      await database.groups.put(restored);
      await appendChangeLog(database, {
        entityType: "group",
        entityId: restored.id,
        op: "RESTORE",
        createdAt: now,
        actor,
      });

      return restored;
    },
  );
}
