import { CURRENCY_EXPONENT, formatMinorToMajor } from "./money";

export const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  CAD: "C$",
  JPY: "¥",
  KRW: "₩",
  CLP: "CLP ",
  KWD: "KD ",
  BHD: "BD ",
  OMR: "OMR ",
  TND: "DT ",
};

function addThousandsGrouping(majorAbs: string): string {
  const [whole = "", frac] = majorAbs.split(".");
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac !== undefined ? `${groupedWhole}.${frac}` : groupedWhole;
}

export function formatCurrencyAmountBigInt(
  minor: bigint,
  currency: string,
  options?: { signed?: boolean },
): string {
  const exponent = CURRENCY_EXPONENT[currency];
  if (exponent === undefined) {
    throw new RangeError(`Unsupported currency code: "${currency}"`);
  }
  const abs = minor < 0n ? -minor : minor;
  let absMajor: string;
  if (exponent === 0) {
    absMajor = abs.toString();
  } else {
    const scale = 10n ** BigInt(exponent);
    const whole = abs / scale;
    const frac = (abs % scale).toString().padStart(exponent, "0");
    absMajor = `${whole}.${frac}`;
  }
  const grouped = addThousandsGrouping(absMajor);
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;

  if (options?.signed) {
    const sign = minor > 0n ? "+" : minor < 0n ? "-" : "";
    return `${sign}${symbol}${grouped}`;
  }

  return minor < 0n ? `-${symbol}${grouped}` : `${symbol}${grouped}`;
}

export function formatCurrencyAmount(
  minor: number,
  currency: string,
  options?: { signed?: boolean },
): string {
  const absMajor = formatMinorToMajor(Math.abs(minor), currency);
  const grouped = addThousandsGrouping(absMajor);
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;

  if (options?.signed) {
    const sign = minor > 0 ? "+" : minor < 0 ? "-" : "";
    return `${sign}${symbol}${grouped}`;
  }

  return minor < 0 ? `-${symbol}${grouped}` : `${symbol}${grouped}`;
}
