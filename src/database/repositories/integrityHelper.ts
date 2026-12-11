import type { SplitLocalCoreDB } from "../db";
import type { Group } from "../types";
import { RepositoryError } from "./errors";

/**
 * Verifies that every `memberId` (other than `"me"`) exists in `database.friends`
 * and is not soft-deleted (`deletedAt === undefined`).
 */
export async function assertActiveMembers(
  database: SplitLocalCoreDB,
  memberIds: readonly string[],
): Promise<void> {
  const friendIds = Array.from(
    new Set(memberIds.map((id) => id.trim()).filter((id) => id !== "me")),
  );

  if (friendIds.length === 0) {
    return;
  }

  const friends = await database.friends.bulkGet(friendIds);
  for (const [index, friendId] of friendIds.entries()) {
    const friend = friends[index];
    if (!friend || friend.deletedAt !== undefined) {
      throw new RepositoryError(
        "NOT_FOUND",
        `Referenced friend "${friendId}" does not exist or is deleted`,
      );
    }
  }
}

/**
 * Verifies that `groupId` exists and is active (`deletedAt === undefined`),
 * and that every `memberId` in `memberIds` belongs to `group.memberIds`.
 */
export async function assertActiveGroupWithMembers(
  database: SplitLocalCoreDB,
  groupId: string,
  memberIds: readonly string[],
): Promise<Group> {
  const group = await database.groups.get(groupId);
  if (!group || group.deletedAt !== undefined) {
    throw new RepositoryError(
      "NOT_FOUND",
      `Group "${groupId}" not found or is deleted`,
    );
  }

  const memberSet = new Set(group.memberIds);
  for (const rawId of memberIds) {
    const memberId = rawId.trim();
    if (!memberSet.has(memberId)) {
      throw new RepositoryError(
        "VALIDATION_ERROR",
        `Member "${memberId}" is not a member of group "${groupId}"`,
      );
    }
  }

  return group;
}

/**
 * Removes keys whose value is `undefined` so cleared optional fields are
 * omitted from the stored object rather than retained as `{ key: undefined }`.
 */
export function omitUndefinedFields<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}
