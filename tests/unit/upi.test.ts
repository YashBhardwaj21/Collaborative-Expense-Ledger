import { describe, expect, it } from "vitest";
import {
  UpiUriError,
  buildUpiPayUri,
  isValidUpiVpa,
  sanitizeUpiNote,
} from "../../src/modules/settlements/upi";

describe("UPI VPA validation", () => {
  it("accepts standard trimmed VPA addresses", () => {
    expect(isValidUpiVpa("priya@okicici")).toBe(true);
    expect(isValidUpiVpa("  aarav.patel-01@okhdfcbank  ")).toBe(true);
    expect(isValidUpiVpa("user_name@ybl")).toBe(true);
  });

  it("rejects malformed VPAs with spaces, missing @, or short parts", () => {
    expect(isValidUpiVpa("")).toBe(false);
    expect(isValidUpiVpa("priya")).toBe(false);
    expect(isValidUpiVpa("a@okicici")).toBe(false);
    expect(isValidUpiVpa("priya@x")).toBe(false);
    expect(isValidUpiVpa("priya sharma@okicici")).toBe(false);
    expect(isValidUpiVpa("priya@okicici.bank")).toBe(false);
  });
});

describe("sanitizeUpiNote", () => {
  it("strips unsafe URI/control characters, collapses whitespace, and caps at 50 chars", () => {
    expect(sanitizeUpiNote("  Goa   Trip & Dinner? #1 / = test \n\t ")).toBe(
      "Goa Trip Dinner 1 test",
    );

    const longNote = "A".repeat(65);
    expect(sanitizeUpiNote(longNote)).toHaveLength(50);
    expect(sanitizeUpiNote(longNote)).toBe("A".repeat(50));

    // Surrogate-pair emoji at boundary must not leave an unpaired surrogate
    const emojiBoundary = "A".repeat(49) + "🎉" + "B".repeat(5);
    const sanitizedEmoji = sanitizeUpiNote(emojiBoundary);
    expect(Array.from(sanitizedEmoji)).toHaveLength(50);
    expect(sanitizedEmoji).toBe("A".repeat(49) + "🎉");
    expect(encodeURIComponent(sanitizedEmoji)).toContain("%F0%9F%8E%89");
  });
});

describe("buildUpiPayUri", () => {
  it("builds a valid P2P INR URI with exact 2-decimal am and %20 space encoding", () => {
    const uri = buildUpiPayUri({
      payeeVpa: "priya@okicici",
      payeeName: "Priya Sharma",
      amountMinor: 120000,
      currency: "INR",
      note: "Goa Road Trip",
    });

    expect(uri).toBe(
      "upi://pay?pa=priya%40okicici&pn=Priya%20Sharma&am=1200.00&cu=INR&tn=Goa%20Road%20Trip",
    );
    expect(uri).not.toContain("+");
    expect(uri).not.toMatch(/[?&](mc|tr|sign|orgid)=/);
  });

  it("truncates sanitized notes to 50 characters and omits tn when empty after sanitization", () => {
    const withLongNote = buildUpiPayUri({
      payeeVpa: "rahul@ybl",
      payeeName: "Rahul Verma",
      amountMinor: 85050,
      currency: "INR",
      note: "   Weekend   Getaway & Stay #2026 = " + "X".repeat(40),
    });

    const parsed = new URL(withLongNote);
    const tn = parsed.searchParams.get("tn");
    expect(tn).not.toBeNull();
    expect(tn!.length).toBeLessThanOrEqual(50);
    expect(withLongNote).not.toContain("+");

    const withUnsafeOnlyNote = buildUpiPayUri({
      payeeVpa: "rahul@ybl",
      payeeName: "Rahul Verma",
      amountMinor: 500,
      currency: "INR",
      note: " &?=#/\\ ",
    });

    expect(withUnsafeOnlyNote).not.toContain("tn=");

    const emojiUri = buildUpiPayUri({
      payeeVpa: "rahul@ybl",
      payeeName: "Rahul Verma",
      amountMinor: 500,
      currency: "INR",
      note: "A".repeat(49) + "🎉",
    });
    expect(new URL(emojiUri).searchParams.get("tn")).toBe("A".repeat(49) + "🎉");
  });

  it("rejects non-INR currencies", () => {
    expect(() =>
      buildUpiPayUri({
        payeeVpa: "priya@okicici",
        payeeName: "Priya Sharma",
        amountMinor: 1000,
        currency: "USD",
      }),
    ).toThrowError(UpiUriError);

    expect(() =>
      buildUpiPayUri({
        payeeVpa: "priya@okicici",
        payeeName: "Priya Sharma",
        amountMinor: 1000,
        currency: "JPY",
      }),
    ).toThrowError(UpiUriError);
  });

  it("rejects zero, negative, and non-integer amounts", () => {
    for (const amountMinor of [0, -100, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        buildUpiPayUri({
          payeeVpa: "priya@okicici",
          payeeName: "Priya Sharma",
          amountMinor,
          currency: "INR",
        }),
      ).toThrowError(UpiUriError);
    }
  });

  it("rejects invalid VPAs and empty payee names", () => {
    expect(() =>
      buildUpiPayUri({
        payeeVpa: "not-a-vpa",
        payeeName: "Priya Sharma",
        amountMinor: 1000,
        currency: "INR",
      }),
    ).toThrowError(UpiUriError);

    expect(() =>
      buildUpiPayUri({
        payeeVpa: "priya@okicici",
        payeeName: "   ",
        amountMinor: 1000,
        currency: "INR",
      }),
    ).toThrowError(UpiUriError);
  });
});
