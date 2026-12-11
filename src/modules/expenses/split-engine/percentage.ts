import type { ExpenseShare } from "../../../database/types";
import { SplitValidationError } from "./errors";
import { distributeProportionalMinor } from "./rounding";
import {
  assertPositiveSafeTotal,
  normalizeAndValidateMemberIds,
  parseNonNegativeFixed2ToBigInt,
} from "./validation";

const TOTAL_BASIS_POINTS = 10000n;

/**
 * Splits `totalMinor` by percentage (0.01% resolution / basis points),
 * asserting the sum equals 100.00% (10000 bps) and preserving raw `percentage`
 * in `inputValue`.
 */
export function calculatePercentageSplit(
  totalMinor: number,
  entries: Array<{ memberId: string; percentage: number }>,
): ExpenseShare[] {
  assertPositiveSafeTotal(totalMinor);
  const normalizedIds = normalizeAndValidateMemberIds(
    entries.map((entry) => entry.memberId),
  );

  let basisPointsSum = 0n;
  const weightedEntries = entries.map((entry, index) => {
    const memberId = normalizedIds[index] ?? entry.memberId.trim();
    const basisPoints = parseNonNegativeFixed2ToBigInt(
      entry.percentage,
      "INVALID_INPUT",
      `Percentage for "${memberId}"`,
    );
    basisPointsSum += basisPoints;
    return {
      memberId,
      weight: basisPoints,
      rawPercentage: entry.percentage,
    };
  });

  if (basisPointsSum !== TOTAL_BASIS_POINTS) {
    throw new SplitValidationError(
      "PERCENTAGE_SUM_MISMATCH",
      `Sum of percentages must equal 100.00% (10000 bps), got ${basisPointsSum} bps`,
    );
  }

  const allocation = distributeProportionalMinor(
    totalMinor,
    weightedEntries.map(({ memberId, weight }) => ({ memberId, weight })),
  );

  return weightedEntries.map(({ memberId, rawPercentage }) => ({
    memberId,
    owedMinor: allocation.get(memberId) ?? 0,
    inputValue: rawPercentage,
  }));
}
