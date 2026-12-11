import { SplitValidationError, type SplitValidationErrorCode } from "./errors";

export const MAX_SAFE_FIXED2_WEIGHT = 10_000_000_000_000;

export function parseNonNegativeFixed2ToBigInt(
  value: number,
  errorCode: SplitValidationErrorCode,
  label: string,
): bigint {
  if (!Number.isFinite(value)) {
    throw new SplitValidationError(errorCode, `${label} must be a finite number`);
  }
  if (value < 0) {
    throw new SplitValidationError(errorCode, `${label} cannot be negative`);
  }
  if (value > MAX_SAFE_FIXED2_WEIGHT) {
    throw new SplitValidationError(
      errorCode,
      `${label} exceeds maximum safe weight (${MAX_SAFE_FIXED2_WEIGHT}): ${value}`,
    );
  }
  if (value === 0) {
    return 0n;
  }

  const str = value.toString();
  if (!/^\d+(?:\.\d+)?$/.test(str)) {
    throw new SplitValidationError(
      errorCode,
      `${label} has unsupported format or more than 2 decimal places: ${value}`,
    );
  }

  const [whole = "", frac = ""] = str.split(".");
  if (frac.length > 2) {
    throw new SplitValidationError(
      errorCode,
      `${label} cannot have more than 2 decimal places: ${value}`,
    );
  }

  return BigInt(`${whole}${frac.padEnd(2, "0")}`);
}

export function assertPositiveSafeTotal(totalMinor: number): void {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new SplitValidationError(
      "INVALID_TOTAL",
      `Total minor units must be a positive safe integer, got: ${totalMinor}`,
    );
  }
}

export function assertSafeIntegerTotal(totalMinor: number): void {
  if (!Number.isSafeInteger(totalMinor)) {
    throw new SplitValidationError(
      "INVALID_TOTAL",
      `Total minor units must be a safe integer, got: ${totalMinor}`,
    );
  }
}

export function normalizeAndValidateMemberIds(memberIds: string[]): string[] {
  if (memberIds.length === 0) {
    throw new SplitValidationError(
      "EMPTY_PARTICIPANTS",
      "Participant list cannot be empty",
    );
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const rawId of memberIds) {
    if (typeof rawId !== "string") {
      throw new SplitValidationError(
        "INVALID_INPUT",
        "Member ID must be a string",
      );
    }
    const memberId = rawId.trim();
    if (memberId.length === 0) {
      throw new SplitValidationError(
        "INVALID_INPUT",
        "Member ID cannot be empty",
      );
    }
    if (seen.has(memberId)) {
      throw new SplitValidationError(
        "DUPLICATE_MEMBER",
        `Duplicate member ID: "${memberId}"`,
      );
    }
    seen.add(memberId);
    normalized.push(memberId);
  }

  return normalized;
}

export function compareMemberIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
