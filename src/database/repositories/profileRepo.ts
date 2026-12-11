import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { localProfileSchema } from "../schemas";
import type { LocalProfile } from "../types";
import { appendChangeLog } from "./changeLogHelper";
import { RepositoryError } from "./errors";
import { omitUndefinedFields } from "./integrityHelper";

export interface ProfileDefaults {
  displayName?: string;
  upiVpa?: string;
  defaultCurrency?: string;
}

export interface ProfilePatch {
  displayName?: string;
  upiVpa?: string | undefined;
  defaultCurrency?: string;
}

export async function getProfile(
  database: SplitLocalCoreDB = db,
): Promise<LocalProfile | undefined> {
  return database.profile.get("me");
}

export async function getOrInitProfile(
  defaults?: ProfileDefaults,
  database: SplitLocalCoreDB = db,
): Promise<LocalProfile> {
  return database.transaction(
    "rw",
    [database.profile, database.changeLog],
    async () => {
      const existing = await database.profile.get("me");
      if (existing) {
        return existing;
      }

      const now = Date.now();
      const rawProfile = localProfileSchema.parse({
        id: "me",
        displayName: defaults?.displayName ?? "Me",
        upiVpa: defaults?.upiVpa,
        deviceId: createId(),
        defaultCurrency: defaults?.defaultCurrency ?? "INR",
        createdAt: now,
        updatedAt: now,
      });
      const profile = omitUndefinedFields(
        rawProfile as unknown as Record<string, unknown>,
      ) as unknown as LocalProfile;

      await database.profile.put(profile);
      await appendChangeLog(database, {
        entityType: "profile",
        entityId: profile.id,
        op: "CREATE",
        createdAt: now,
        actor: { actorId: profile.id, deviceId: profile.deviceId },
      });

      return profile;
    },
  );
}

export async function updateProfile(
  patch: ProfilePatch,
  database: SplitLocalCoreDB = db,
): Promise<LocalProfile> {
  return database.transaction(
    "rw",
    [database.profile, database.changeLog],
    async () => {
      const existing = await database.profile.get("me");
      if (!existing) {
        throw new RepositoryError("NOT_FOUND", "Local profile is not initialized");
      }

      const now = Date.now();
      const merged: Record<string, unknown> = {
        ...existing,
        ...patch,
        id: "me",
        updatedAt: now,
      };
      if (Object.hasOwn(patch, "upiVpa") && patch.upiVpa === undefined) {
        delete merged["upiVpa"];
      }
      const rawUpdated = localProfileSchema.parse(merged);
      const updated = omitUndefinedFields(
        rawUpdated as unknown as Record<string, unknown>,
      ) as unknown as LocalProfile;

      await database.profile.put(updated);
      await appendChangeLog(database, {
        entityType: "profile",
        entityId: updated.id,
        op: "EDIT",
        createdAt: now,
        actor: { actorId: updated.id, deviceId: updated.deviceId },
      });

      return updated;
    },
  );
}
