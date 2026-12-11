import type { ExpenseShare } from "../../../database/types";
import { SplitValidationError } from "./errors";
import { distributeProportionalMinor } from "./rounding";
import {
  assertPositiveSafeTotal,
  normalizeAndValidateMemberIds,
  parseNonNegativeFixed2ToBigInt,
} from "./validation";

/**
 * Splits `totalMinor` proportionally by non-negative share weights (up to 2 decimal places),
 * requiring `sum(weights) > 0` and preserving raw `weight` in `inputValue`.
 */
export function calculateSharesSplit(
  totalMinor: number,
  entries: Array<{ memberId: string; weight: number }>,
): ExpenseShare[] {
  assertPositiveSafeTotal(totalMinor);
  const normalizedIds = normalizeAndValidateMemberIds(
    entries.map((entry) => entry.memberId),
  );

  let totalWeight = 0n;
  const weightedEntries = entries.map((entry, index) => {
    const memberId = normalizedIds[index] ?? entry.memberId.trim();
    const scaledWeight = parseNonNegativeFixed2ToBigInt(
      entry.weight,
      "INVALID_WEIGHTS",
      `Weight for "${memberId}"`,
    );
    totalWeight += scaledWeight;
    return {
      memberId,
      weight: scaledWeight,
      rawWeight: entry.weight,
    };
  });

  if (totalWeight <= 0n) {
    throw new SplitValidationError(
      "INVALID_WEIGHTS",
      "Sum of share weights must be greater than zero",
    );
  }

  const allocation = distributeProportionalMinor(
    totalMinor,
    weightedEntries.map(({ memberId, weight }) => ({ memberId, weight })),
  );

  return weightedEntries.map(({ memberId, rawWeight }) => ({
    memberId,
    owedMinor: allocation.get(memberId) ?? 0,
    inputValue: rawWeight,
  }));
}
