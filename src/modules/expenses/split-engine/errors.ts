export type SplitValidationErrorCode =
  | "INVALID_TOTAL"
  | "EMPTY_PARTICIPANTS"
  | "DUPLICATE_MEMBER"
  | "PAYER_SUM_MISMATCH"
  | "EXACT_SUM_MISMATCH"
  | "PERCENTAGE_SUM_MISMATCH"
  | "INVALID_WEIGHTS"
  | "NEGATIVE_SHARE"
  | "INVALID_INPUT";

export class SplitValidationError extends Error {
  readonly code: SplitValidationErrorCode;

  constructor(code: SplitValidationErrorCode, message: string) {
    super(message);
    this.name = "SplitValidationError";
    this.code = code;
  }
}
