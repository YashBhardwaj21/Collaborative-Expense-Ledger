import { createId } from "../../shared/id/id";
import { db, type SplitLocalCoreDB } from "../db";
import { createSettlementSchema, settlementSchema } from "../schemas";
import type { Settlement, SettlementMethod } from "../types";
import { appendChangeLog, resolveActorContext } from "./changeLogHelper";
import { RepositoryError } from "./errors";
import {
  assertActiveGroupWithMembers,
  assertActiveMembers,
  omitUndefinedFields,
} from "./integrityHelper";

export interface RecordSettlementInput {
  groupId?: string;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
  method: SettlementMethod;
  status: "confirmed";
  upiRef?: string;
  confirmedAt?: number;
}

export async function recordSettlement(
  input: RecordSettlementInput,
  database: SplitLocalCoreDB = db,
): Promise<Settlement> {
  const now = Date.now();
  const rawSettlement = createSettlementSchema.parse({
    id: createId(),
    groupId: input.groupId,
    fromMemberId: input.fromMemberId,
    toMemberId: input.toMemberId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    method: input.method,
    status: input.status,
    upiRef: input.upiRef,
    confirmedAt: input.confirmedAt ?? now,
    updatedAt: now,
  });
  const settlement = omitUndefinedFields(
    rawSettlement as unknown as Record<string, unknown>,
  ) as unknown as Settlement;

  if (settlement.fromMemberId === settlement.toMemberId) {
    throw new RepositoryError(
      "VALIDATION_ERROR",
      "Settlement cannot be a self-transfer",
    );
  }

  await database.transaction(
    "rw",
    [
      database.settlements,
      database.friends,
      database.groups,
      database.profile,
      database.changeLog,
    ],
    async () => {
      const actor = await resolveActorContext(database);
      const members = [settlement.fromMemberId, settlement.toMemberId];
      await assertActiveMembers(database, members);
      if (settlement.groupId !== undefined) {
        await assertActiveGroupWithMembers(database, settlement.groupId, members);
      }

      await database.settlements.add(settlement);
      await appendChangeLog(database, {
        entityType: "settlement",
        entityId: settlement.id,
        op: "CREATE",
        createdAt: now,
        actor,
      });
    },
  );

  return settlement;
}

export async function softDeleteSettlement(
  id: string,
  database: SplitLocalCoreDB = db,
): Promise<Settlement> {
  return database.transaction(
    "rw",
    [database.settlements, database.profile, database.changeLog],
    async () => {
      const actor = await resolveActorContext(database);
      const existing = await database.settlements.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new RepositoryError("NOT_FOUND", `Settlement "${id}" not found`);
      }

      const now = Date.now();
      const deleted = settlementSchema.parse({
        ...existing,
        deletedAt: now,
        updatedAt: now,
      });

      await database.settlements.put(deleted);
      await appendChangeLog(database, {
        entityType: "settlement",
        entityId: deleted.id,
        op: "DELETE",
        createdAt: now,
        actor,
      });

      return deleted;
    },
  );
}

export async function listActiveSettlements(
  groupId?: string,
  database: SplitLocalCoreDB = db,
): Promise<Settlement[]> {
  const all = await database.settlements.toArray();
  return all.filter(
    (settlement) =>
      settlement.deletedAt === undefined &&
      (groupId === undefined || settlement.groupId === groupId),
  );
}
