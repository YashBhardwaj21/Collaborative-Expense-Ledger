export type CurrencyExponent = 0 | 2 | 3;

export const CURRENCY_EXPONENT: Readonly<Record<string, CurrencyExponent>> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  JPY: 0,
  KRW: 0,
  CLP: 0,
  KWD: 3,
  BHD: 3,
  OMR: 3,
  TND: 3,
};

const ISO_4217_REGEX = /^[A-Z]{3}$/;
const POSITIVE_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;

/**
 * Validates that a currency code is a supported 3-letter uppercase ISO 4217 code.
 */
export function isValidCurrencyCode(code: string): boolean {
  return ISO_4217_REGEX.test(code) && Object.hasOwn(CURRENCY_EXPONENT, code);
}

function getCurrencyExponent(currency: string): CurrencyExponent {
  if (!isValidCurrencyCode(currency)) {
    throw new Error(`Invalid currency code: "${currency}"`);
  }
  const exponent = CURRENCY_EXPONENT[currency];
  if (exponent === undefined) {
    throw new Error(`Unsupported currency: "${currency}"`);
  }
  return exponent;
}

/**
 * Parses a non-negative major currency string (e.g. "19.99") into integer minor units
 * using pure string manipulation to avoid floating-point precision loss.
 */
export function parseMajorToMinor(input: string, currency: string): number {
  const exponent = getCurrencyExponent(currency);
  const trimmed = input.trim();
  if (trimmed.length > 64) {
    throw new Error("Amount cannot exceed 64 characters");
  }

  if (trimmed.length === 0) {
    throw new Error("Amount cannot be empty");
  }

  if (!POSITIVE_DECIMAL_REGEX.test(trimmed)) {
    throw new Error(`Invalid amount format: "${input}"`);
  }

  const [wholePart = "", fracPart = ""] = trimmed.split(".");

  if (fracPart.length > exponent) {
    throw new Error(
      `Too many decimal places for ${currency}: expected at most ${exponent}, got ${fracPart.length}`,
    );
  }

  const paddedFrac = fracPart.padEnd(exponent, "0");
  const minorBigInt = BigInt(`${wholePart}${paddedFrac}`);

  if (minorBigInt > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Amount exceeds safe integer range");
  }

  return Number(minorBigInt);
}

/**
 * Formats an integer minor-unit amount into a major-unit string with exact
 * decimal places for the currency's exponent (0, 2, or 3).
 */
export function formatMinorToMajor(minor: number, currency: string): string {
  const exponent = getCurrencyExponent(currency);

  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Minor amount must be a safe integer, got: ${minor}`);
  }

  const normalizedMinor = minor === 0 ? 0 : minor;
  const minorBig = BigInt(normalizedMinor);
  const sign = minorBig < 0n ? "-" : "";
  const absMinor = minorBig < 0n ? -minorBig : minorBig;

  if (exponent === 0) {
    return `${sign}${absMinor.toString()}`;
  }

  const raw = absMinor.toString().padStart(exponent + 1, "0");
  const splitIndex = raw.length - exponent;
  const whole = raw.slice(0, splitIndex);
  const frac = raw.slice(splitIndex);

  return `${sign}${whole}.${frac}`;
}
