import { formatMinorToMajor } from "./money";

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
