import type { ExpenseShare } from "../../../database/types";
import { SplitValidationError } from "./errors";
import { distributeEqualBigInt } from "./rounding";
import {
  assertPositiveSafeTotal,
  normalizeAndValidateMemberIds,
} from "./validation";

/**
 * Splits `totalMinor` by first applying per-participant adjustments (`adjustmentMinor`),
 * dividing the remaining `totalMinor - sum(adjustmentMinor)` equally via `distributeEqualMinor`,
 * and asserting that every participant's final share is `>= 0`.
 */
export function calculateAdjustmentSplit(
  totalMinor: number,
  entries: Array<{ memberId: string; adjustmentMinor: number }>,
): ExpenseShare[] {
  assertPositiveSafeTotal(totalMinor);
  const normalizedIds = normalizeAndValidateMemberIds(
    entries.map((entry) => entry.memberId),
  );

  let adjustmentSum = 0n;
  const normalizedEntries = entries.map((entry, index) => {
    const memberId = normalizedIds[index] ?? entry.memberId.trim();
    if (!Number.isSafeInteger(entry.adjustmentMinor)) {
      throw new SplitValidationError(
        "INVALID_INPUT",
        `Adjustment for "${memberId}" must be a safe integer, got: ${entry.adjustmentMinor}`,
      );
    }
    adjustmentSum += BigInt(entry.adjustmentMinor);
    return {
      memberId,
      adjustmentMinor: entry.adjustmentMinor,
    };
  });

  const remainderBig = BigInt(totalMinor) - adjustmentSum;
  const baseAllocation = distributeEqualBigInt(remainderBig, normalizedIds);

  return normalizedEntries.map(({ memberId, adjustmentMinor }) => {
    const baseBig = baseAllocation.get(memberId) ?? 0n;
    const owedBig = baseBig + BigInt(adjustmentMinor);

    if (owedBig < 0n) {
      throw new SplitValidationError(
        "NEGATIVE_SHARE",
        `Adjustment results in negative share (${owedBig}) for "${memberId}"`,
      );
    }
    if (owedBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new SplitValidationError(
        "INVALID_INPUT",
        `Adjustment results in share exceeding safe integer range for "${memberId}"`,
      );
    }

    return {
      memberId,
      owedMinor: Number(owedBig),
      inputValue: adjustmentMinor,
    };
  });
}
