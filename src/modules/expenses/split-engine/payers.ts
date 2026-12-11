import { SplitValidationError } from "./errors";
import type { PayerInput } from "./types";
import {
  assertPositiveSafeTotal,
  normalizeAndValidateMemberIds,
} from "./validation";

/**
 * Validates that payers are non-empty, unique, have positive safe-integer
 * contributions, and sum exactly to `totalMinor`.
 */
export function validatePayers(totalMinor: number, payers: PayerInput[]): void {
  assertPositiveSafeTotal(totalMinor);
  normalizeAndValidateMemberIds(payers.map((payer) => payer.memberId));

  let paidSum = 0;
  for (const payer of payers) {
    if (!Number.isSafeInteger(payer.paidMinor) || payer.paidMinor <= 0) {
      throw new SplitValidationError(
        "INVALID_INPUT",
        `Payer "${payer.memberId.trim()}" paidMinor must be a positive safe integer, got: ${payer.paidMinor}`,
      );
    }
    paidSum += payer.paidMinor;
  }

  if (paidSum !== totalMinor) {
    throw new SplitValidationError(
      "PAYER_SUM_MISMATCH",
      `Sum of payers (${paidSum}) must equal totalMinor (${totalMinor})`,
    );
  }
}
