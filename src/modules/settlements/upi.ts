import { formatMinorToMajor } from "../../shared/currency/money";

export type UpiUriErrorCode =
  | "INVALID_CURRENCY"
  | "INVALID_AMOUNT"
  | "INVALID_VPA"
  | "INVALID_PAYEE_NAME";

export class UpiUriError extends Error {
  readonly code: UpiUriErrorCode;

  constructor(code: UpiUriErrorCode, message: string) {
    super(message);
    this.name = "UpiUriError";
    this.code = code;
  }
}

const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$/;
const UNSAFE_NOTE_CHARS_REGEX = /[\u0000-\u001F\u007F&=?#/\\]/g;
const MAX_UPI_NOTE_LENGTH = 50;

/**
 * Validates basic NPCI UPI VPA syntax (trimmed, no internal whitespace).
 */
export function isValidUpiVpa(vpa: string): boolean {
  const trimmed = vpa.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) {
    return false;
  }
  return UPI_VPA_REGEX.test(trimmed);
}

/**
 * Sanitizes a UPI transaction note by removing control and URI-unsafe characters,
 * collapsing whitespace, trimming, and capping at 50 characters.
 */
export function sanitizeUpiNote(note: string): string {
  const cleaned = note
    .replace(UNSAFE_NOTE_CHARS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(cleaned).slice(0, MAX_UPI_NOTE_LENGTH).join("").trim();
}

export interface BuildUpiPayUriParams {
  payeeVpa: string;
  payeeName: string;
  amountMinor: number;
  currency: string;
  note?: string | undefined;
}

/**
 * Builds a P2P-safe NPCI `upi://pay` redirect URI using RFC-3986 percent-encoding
 * (`%20` for spaces) and omitting merchant-only parameters (`mc`, `tr`, `sign`, `orgid`).
 */
export function buildUpiPayUri(params: BuildUpiPayUriParams): string {
  if (params.currency !== "INR") {
    throw new UpiUriError(
      "INVALID_CURRENCY",
      `UPI payments only support INR, got: "${params.currency}"`,
    );
  }

  if (!Number.isSafeInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new UpiUriError(
      "INVALID_AMOUNT",
      `UPI amountMinor must be a positive safe integer, got: ${params.amountMinor}`,
    );
  }

  const pa = params.payeeVpa.trim();
  if (!isValidUpiVpa(pa)) {
    throw new UpiUriError(
      "INVALID_VPA",
      `Invalid UPI VPA: "${params.payeeVpa}"`,
    );
  }

  const pn = params.payeeName.trim();
  if (pn.length === 0) {
    throw new UpiUriError("INVALID_PAYEE_NAME", "Payee name cannot be empty");
  }

  const am = formatMinorToMajor(params.amountMinor, "INR");

  const queryParts = [
    `pa=${encodeURIComponent(pa)}`,
    `pn=${encodeURIComponent(pn)}`,
    `am=${encodeURIComponent(am)}`,
    "cu=INR",
  ];

  if (params.note !== undefined) {
    const tn = sanitizeUpiNote(params.note);
    if (tn.length > 0) {
      queryParts.push(`tn=${encodeURIComponent(tn)}`);
    }
  }

  return `upi://pay?${queryParts.join("&")}`;
}
