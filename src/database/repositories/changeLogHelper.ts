import { createId } from "../../shared/id/id";
import type { SplitLocalCoreDB } from "../db";
import { changeLogEntrySchema } from "../schemas";
import type { ChangeLogEntityType, ChangeLogOp } from "../types";

export interface ActorContext {
  actorId: string;
  deviceId: string;
}

export async function resolveActorContext(
  database: SplitLocalCoreDB,
): Promise<ActorContext> {
  const profile = await database.profile.get("me");
  return {
    actorId: profile?.id ?? "me",
    deviceId: profile?.deviceId ?? "local",
  };
}

export async function appendChangeLog(
  database: SplitLocalCoreDB,
  input: {
    entityType: ChangeLogEntityType;
    entityId: string;
    op: ChangeLogOp;
    createdAt: number;
    actor: ActorContext;
  },
): Promise<void> {
  const entry = changeLogEntrySchema.parse({
    changeId: createId(),
    entityType: input.entityType,
    entityId: input.entityId,
    op: input.op,
    actorId: input.actor.actorId,
    deviceId: input.actor.deviceId,
    createdAt: input.createdAt,
  });
  await database.changeLog.add(entry);
}
