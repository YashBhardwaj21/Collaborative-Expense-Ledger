import type { ExpenseShare } from "../../../database/types";
import { SplitValidationError } from "./errors";
import {
  assertPositiveSafeTotal,
  normalizeAndValidateMemberIds,
} from "./validation";

/**
 * Validates and constructs exact-amount splits where each participant's
 * `owedMinor` is a non-negative safe integer and their sum equals `totalMinor`.
 */
export function calculateExactSplit(
  totalMinor: number,
  entries: Array<{ memberId: string; owedMinor: number }>,
): ExpenseShare[] {
  assertPositiveSafeTotal(totalMinor);
  const normalizedIds = normalizeAndValidateMemberIds(
    entries.map((entry) => entry.memberId),
  );

  let owedSum = 0;
  const shares: ExpenseShare[] = entries.map((entry, index) => {
    const memberId = normalizedIds[index] ?? entry.memberId.trim();
    if (!Number.isSafeInteger(entry.owedMinor)) {
      throw new SplitValidationError(
        "INVALID_INPUT",
        `Exact share for "${memberId}" must be a safe integer, got: ${entry.owedMinor}`,
      );
    }
    if (entry.owedMinor < 0) {
      throw new SplitValidationError(
        "NEGATIVE_SHARE",
        `Exact share for "${memberId}" cannot be negative, got: ${entry.owedMinor}`,
      );
    }
    owedSum += entry.owedMinor;
    return {
      memberId,
      owedMinor: entry.owedMinor === 0 ? 0 : entry.owedMinor,
    };
  });

  if (owedSum !== totalMinor) {
    throw new SplitValidationError(
      "EXACT_SUM_MISMATCH",
      `Sum of exact shares (${owedSum}) must equal totalMinor (${totalMinor})`,
    );
  }

  return shares;
}
