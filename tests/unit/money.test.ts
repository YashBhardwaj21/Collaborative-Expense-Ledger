import { describe, expect, it } from "vitest";
import {
  CURRENCY_EXPONENT,
  formatMinorToMajor,
  isValidCurrencyCode,
  parseMajorToMinor,
} from "../../src/shared/currency/money";

describe("CURRENCY_EXPONENT", () => {
  it("defines expected exponents for standard 0, 2, and 3 decimal currencies", () => {
    expect(CURRENCY_EXPONENT["INR"]).toBe(2);
    expect(CURRENCY_EXPONENT["USD"]).toBe(2);
    expect(CURRENCY_EXPONENT["EUR"]).toBe(2);
    expect(CURRENCY_EXPONENT["GBP"]).toBe(2);
    expect(CURRENCY_EXPONENT["CAD"]).toBe(2);
    expect(CURRENCY_EXPONENT["JPY"]).toBe(0);
    expect(CURRENCY_EXPONENT["KRW"]).toBe(0);
    expect(CURRENCY_EXPONENT["CLP"]).toBe(0);
    expect(CURRENCY_EXPONENT["KWD"]).toBe(3);
    expect(CURRENCY_EXPONENT["BHD"]).toBe(3);
    expect(CURRENCY_EXPONENT["OMR"]).toBe(3);
    expect(CURRENCY_EXPONENT["TND"]).toBe(3);
  });
});

describe("isValidCurrencyCode", () => {
  it("accepts 3-letter uppercase ISO 4217 codes", () => {
    expect(isValidCurrencyCode("INR")).toBe(true);
    expect(isValidCurrencyCode("JPY")).toBe(true);
    expect(isValidCurrencyCode("KWD")).toBe(true);
    expect(isValidCurrencyCode("CAD")).toBe(true);
  });

  it("rejects lowercase, wrong length, numeric, symbol, or unsupported codes", () => {
    expect(isValidCurrencyCode("inr")).toBe(false);
    expect(isValidCurrencyCode("IN")).toBe(false);
    expect(isValidCurrencyCode("INRR")).toBe(false);
    expect(isValidCurrencyCode("123")).toBe(false);
    expect(isValidCurrencyCode("US$")).toBe(false);
    expect(isValidCurrencyCode("XYZ")).toBe(false);
    expect(isValidCurrencyCode("")).toBe(false);
  });
});

describe("parseMajorToMinor", () => {
  it("parses float-trap strings accurately without floating-point error", () => {
    expect(parseMajorToMinor("19.99", "INR")).toBe(1999);
    expect(parseMajorToMinor("0.10", "INR")).toBe(10);
    expect(parseMajorToMinor("1000.05", "INR")).toBe(100005);
    expect(parseMajorToMinor("0.1", "INR")).toBe(10);
    expect(parseMajorToMinor("0.2", "USD")).toBe(20);
    expect(parseMajorToMinor("0.30", "USD")).toBe(30);
    expect(parseMajorToMinor("123456.789", "KWD")).toBe(123456789);
  });

  it("handles 0, 2, and 3 decimal exponents and rejects unsupported currencies", () => {
    expect(parseMajorToMinor("500", "JPY")).toBe(500);
    expect(parseMajorToMinor("950", "CLP")).toBe(950);
    expect(parseMajorToMinor("42", "INR")).toBe(4200);
    expect(parseMajorToMinor("42.5", "INR")).toBe(4250);
    expect(parseMajorToMinor("12.34", "CAD")).toBe(1234);
    expect(parseMajorToMinor("1.5", "KWD")).toBe(1500);
    expect(parseMajorToMinor("1.005", "KWD")).toBe(1005);
    expect(parseMajorToMinor("2.345", "TND")).toBe(2345);
    expect(() => parseMajorToMinor("12.34", "XYZ")).toThrow();
    expect(() => formatMinorToMajor(1234, "XYZ")).toThrow();
  });

  it("parses zero values, leading zeros, and trimmed whitespace", () => {
    expect(parseMajorToMinor("0", "INR")).toBe(0);
    expect(parseMajorToMinor("000", "INR")).toBe(0);
    expect(parseMajorToMinor("0.00", "INR")).toBe(0);
    expect(parseMajorToMinor("00019.99", "INR")).toBe(1999);
    expect(parseMajorToMinor("0", "JPY")).toBe(0);
    expect(parseMajorToMinor("0.000", "KWD")).toBe(0);
    expect(parseMajorToMinor("  25.50  ", "INR")).toBe(2550);
  });

  it("rejects negative values", () => {
    expect(() => parseMajorToMinor("-1", "INR")).toThrow();
    expect(() => parseMajorToMinor("-0.01", "INR")).toThrow();
    expect(() => parseMajorToMinor("-0", "JPY")).toThrow();
  });

  it("rejects empty and malformed inputs", () => {
    expect(() => parseMajorToMinor("", "INR")).toThrow();
    expect(() => parseMajorToMinor("   ", "INR")).toThrow();
    expect(() => parseMajorToMinor("abc", "INR")).toThrow();
    expect(() => parseMajorToMinor("12.34.56", "INR")).toThrow();
    expect(() => parseMajorToMinor(".5", "INR")).toThrow();
    expect(() => parseMajorToMinor("10.", "INR")).toThrow();
    expect(() => parseMajorToMinor("1,000.00", "INR")).toThrow();
    expect(() => parseMajorToMinor("1e5", "INR")).toThrow();
    expect(() => parseMajorToMinor("+10.00", "INR")).toThrow();
    expect(() => parseMajorToMinor("10 .00", "INR")).toThrow();
    expect(() => parseMajorToMinor("10. 00", "INR")).toThrow();
    expect(() => parseMajorToMinor("1 000.00", "INR")).toThrow();
  });

  it("rejects extra decimals beyond currency exponent", () => {
    expect(() => parseMajorToMinor("1.234", "INR")).toThrow();
    expect(() => parseMajorToMinor("1.0", "JPY")).toThrow();
    expect(() => parseMajorToMinor("1.2345", "KWD")).toThrow();
  });

  it("handles exact safe-integer boundaries and rejects non-safe integers and invalid currency codes", () => {
    expect(parseMajorToMinor("90071992547409.91", "INR")).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(parseMajorToMinor("9007199254740991", "JPY")).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(() => parseMajorToMinor("90071992547409.92", "INR")).toThrow();
    expect(() => parseMajorToMinor("9007199254740992", "JPY")).toThrow();
    expect(() => parseMajorToMinor("10.00", "inr")).toThrow();
  });
});

describe("formatMinorToMajor", () => {
  it("formats 0, 2, and 3 exponent currencies with exact decimal places", () => {
    expect(formatMinorToMajor(0, "INR")).toBe("0.00");
    expect(formatMinorToMajor(5, "INR")).toBe("0.05");
    expect(formatMinorToMajor(1999, "INR")).toBe("19.99");
    expect(formatMinorToMajor(100005, "INR")).toBe("1000.05");

    expect(formatMinorToMajor(0, "JPY")).toBe("0");
    expect(formatMinorToMajor(1500, "JPY")).toBe("1500");

    expect(formatMinorToMajor(0, "KWD")).toBe("0.000");
    expect(formatMinorToMajor(5, "KWD")).toBe("0.005");
    expect(formatMinorToMajor(1500, "KWD")).toBe("1.500");
  });

  it("formats -0 as zero and handles MIN_SAFE_INTEGER without overflow", () => {
    expect(formatMinorToMajor(-0, "INR")).toBe("0.00");
    expect(formatMinorToMajor(-0, "JPY")).toBe("0");
    expect(formatMinorToMajor(Number.MIN_SAFE_INTEGER, "INR")).toBe(
      "-90071992547409.91",
    );
  });

  it("formats negative minor amounts cleanly", () => {
    expect(formatMinorToMajor(-5, "INR")).toBe("-0.05");
    expect(formatMinorToMajor(-1999, "USD")).toBe("-19.99");
    expect(formatMinorToMajor(-500, "JPY")).toBe("-500");
    expect(formatMinorToMajor(-5, "KWD")).toBe("-0.005");
  });

  it("rejects non-safe integers and invalid currency codes", () => {
    expect(() => formatMinorToMajor(12.5, "INR")).toThrow();
    expect(() => formatMinorToMajor(Number.NaN, "INR")).toThrow();
    expect(() => formatMinorToMajor(Number.POSITIVE_INFINITY, "INR")).toThrow();
    expect(() => formatMinorToMajor(Number.MAX_SAFE_INTEGER + 1, "JPY")).toThrow();
    expect(() => formatMinorToMajor(100, "usd")).toThrow();
  });
});

describe("round-trip parse -> format equality", () => {
  it("preserves exact string representation across INR, JPY, and KWD", () => {
    const cases: ReadonlyArray<[string, string, string]> = [
      ["0.00", "INR", "0.00"],
      ["0.10", "INR", "0.10"],
      ["19.99", "INR", "19.99"],
      ["1000.05", "INR", "1000.05"],
      ["42.5", "INR", "42.50"],
      ["0", "JPY", "0"],
      ["12500", "JPY", "12500"],
      ["0.000", "KWD", "0.000"],
      ["0.005", "KWD", "0.005"],
      ["1.5", "KWD", "1.500"],
      ["123456.789", "KWD", "123456.789"],
    ];

    for (const [input, currency, expected] of cases) {
      const minor = parseMajorToMinor(input, currency);
      expect(formatMinorToMajor(minor, currency)).toBe(expected);
    }
  });
});
