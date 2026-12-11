import type { ExpenseShare } from "../../../database/types";
import { calculateAdjustmentSplit } from "./adjustment";
import { calculateEqualSplit } from "./equal";
import { SplitValidationError, type SplitValidationErrorCode } from "./errors";
import { calculateExactSplit } from "./exact";
import { validatePayers } from "./payers";
import { calculatePercentageSplit } from "./percentage";
import { calculateSharesSplit } from "./shares";
import type {
  AdjustmentSplitInput,
  EqualSplitInput,
  ExactSplitInput,
  PayerInput,
  PercentageSplitInput,
  SharesSplitInput,
  SplitAllocation,
  SplitRequest,
} from "./types";

/**
 * Unified dispatcher for all 5 Tally Core v1.0 split modes.
 */
export function calculateExpenseShares(request: SplitRequest): ExpenseShare[] {
  switch (request.mode) {
    case "equal":
      return calculateEqualSplit(request.totalMinor, request.participantIds);
    case "exact":
      return calculateExactSplit(request.totalMinor, request.entries);
    case "percentage":
      return calculatePercentageSplit(request.totalMinor, request.entries);
    case "shares":
      return calculateSharesSplit(request.totalMinor, request.entries);
    case "adjustment":
      return calculateAdjustmentSplit(request.totalMinor, request.entries);
  }
}

export {
  calculateAdjustmentSplit,
  calculateEqualSplit,
  calculateExactSplit,
  calculatePercentageSplit,
  calculateSharesSplit,
  SplitValidationError,
  validatePayers,
};

export type {
  AdjustmentSplitInput,
  EqualSplitInput,
  ExactSplitInput,
  PayerInput,
  PercentageSplitInput,
  SharesSplitInput,
  SplitAllocation,
  SplitRequest,
  SplitValidationErrorCode,
};
