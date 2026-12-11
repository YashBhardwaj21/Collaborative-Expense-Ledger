import type { ExpenseShare } from "../../../database/types";
import { distributeEqualMinor } from "./rounding";
import { assertPositiveSafeTotal } from "./validation";

/**
 * Splits `totalMinor` equally across `participantIds` using deterministic
 * Euclidean rounding so `sum(shares.owedMinor) === totalMinor`.
 */
export function calculateEqualSplit(
  totalMinor: number,
  participantIds: string[],
): ExpenseShare[] {
  assertPositiveSafeTotal(totalMinor);
  const allocation = distributeEqualMinor(totalMinor, participantIds);
  return Array.from(allocation.entries(), ([memberId, owedMinor]) => ({
    memberId,
    owedMinor,
  }));
}
