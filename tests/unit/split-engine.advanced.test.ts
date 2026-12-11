import { describe, expect, it } from "vitest";
import {
  calculateAdjustmentSplit,
  calculateExpenseShares,
  calculatePercentageSplit,
  calculateSharesSplit,
  SplitValidationError,
} from "../../src/modules/expenses/split-engine";
import {
  MAX_SAFE_FIXED2_WEIGHT,
  parseNonNegativeFixed2ToBigInt,
} from "../../src/modules/expenses/split-engine/validation";

describe("calculatePercentageSplit", () => {
  it("splits 33.33% / 33.33% / 33.34% accurately and preserves inputValue", () => {
    const shares = calculatePercentageSplit(10000, [
      { memberId: "alice", percentage: 33.33 },
      { memberId: "bob", percentage: 33.33 },
      { memberId: "charlie", percentage: 33.34 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 3333, inputValue: 33.33 },
      { memberId: "bob", owedMinor: 3333, inputValue: 33.33 },
      { memberId: "charlie", owedMinor: 3334, inputValue: 33.34 },
    ]);
    expect(shares.reduce((sum, s) => sum + s.owedMinor, 0)).toBe(10000);
  });

  it("allows 0% + 100% and rejects sum != 100%, negative, NaN/Infinity, 1e-7, > 2 decimals, or duplicates", () => {
    expect(
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 0 },
        { memberId: "bob", percentage: 100 },
      ]),
    ).toEqual([
      { memberId: "alice", owedMinor: 0, inputValue: 0 },
      { memberId: "bob", owedMinor: 10000, inputValue: 100 },
    ]);

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 50 },
        { memberId: "bob", percentage: 49.99 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "PERCENTAGE_SUM_MISMATCH" }),
    );

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 60 },
        { memberId: "bob", percentage: 50 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "PERCENTAGE_SUM_MISMATCH" }),
    );

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: -10 },
        { memberId: "bob", percentage: 110 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: Number.NaN },
        { memberId: "bob", percentage: 100 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: Number.POSITIVE_INFINITY },
        { memberId: "bob", percentage: 100 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 1e-7 },
        { memberId: "bob", percentage: 100 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 33.333 },
        { memberId: "bob", percentage: 66.667 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    expect(() =>
      calculatePercentageSplit(10000, [
        { memberId: "alice", percentage: 50 },
        { memberId: " alice ", percentage: 50 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_MEMBER" }));
  });
});

describe("calculateSharesSplit", () => {
  it("splits fractional weights 1.5 : 1 : 0.5 accurately and preserves inputValue", () => {
    const shares = calculateSharesSplit(6000, [
      { memberId: "alice", weight: 1.5 },
      { memberId: "bob", weight: 1 },
      { memberId: "charlie", weight: 0.5 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 3000, inputValue: 1.5 },
      { memberId: "bob", owedMinor: 2000, inputValue: 1 },
      { memberId: "charlie", owedMinor: 1000, inputValue: 0.5 },
    ]);
    expect(shares.reduce((sum, s) => sum + s.owedMinor, 0)).toBe(6000);
  });

  it("supports zero-weight participants and rejects all-zero or invalid weights", () => {
    const shares = calculateSharesSplit(3000, [
      { memberId: "alice", weight: 2 },
      { memberId: "bob", weight: 0 },
      { memberId: "charlie", weight: 1 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 2000, inputValue: 2 },
      { memberId: "bob", owedMinor: 0, inputValue: 0 },
      { memberId: "charlie", owedMinor: 1000, inputValue: 1 },
    ]);

    expect(() =>
      calculateSharesSplit(3000, [
        { memberId: "alice", weight: 0 },
        { memberId: "bob", weight: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));

    expect(() =>
      calculateSharesSplit(3000, [
        { memberId: "alice", weight: -1 },
        { memberId: "bob", weight: 2 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));

    expect(() =>
      calculateSharesSplit(3000, [
        { memberId: "alice", weight: 1.234 },
        { memberId: "bob", weight: 2 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));

    expect(() =>
      calculateSharesSplit(3000, [
        { memberId: "alice", weight: Number.NaN },
        { memberId: "bob", weight: 2 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));

    expect(() =>
      calculateSharesSplit(3000, [
        { memberId: "alice", weight: 1 },
        { memberId: " alice ", weight: 2 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_MEMBER" }));

    // Deterministic fractional tie-breaking: weights 1.25 : 1.25 on 101 -> alice 51, bob 50
    expect(
      calculateSharesSplit(101, [
        { memberId: "bob", weight: 1.25 },
        { memberId: "alice", weight: 1.25 },
      ]),
    ).toEqual([
      { memberId: "bob", owedMinor: 50, inputValue: 1.25 },
      { memberId: "alice", owedMinor: 51, inputValue: 1.25 },
    ]);

    expect(
      parseNonNegativeFixed2ToBigInt(
        MAX_SAFE_FIXED2_WEIGHT,
        "INVALID_WEIGHTS",
        "Max weight",
      ),
    ).toBe(1_000_000_000_000_000n);
    expect(
      parseNonNegativeFixed2ToBigInt(
        MAX_SAFE_FIXED2_WEIGHT - 0.01,
        "INVALID_WEIGHTS",
        "Distinct weight",
      ),
    ).toBe(999_999_999_999_999n);

    expect(
      calculateSharesSplit(1000, [
        { memberId: "alice", weight: MAX_SAFE_FIXED2_WEIGHT },
        { memberId: "bob", weight: 0 },
      ]),
    ).toEqual([
      { memberId: "alice", owedMinor: 1000, inputValue: MAX_SAFE_FIXED2_WEIGHT },
      { memberId: "bob", owedMinor: 0, inputValue: 0 },
    ]);

    expect(() =>
      calculateSharesSplit(1000, [
        { memberId: "alice", weight: MAX_SAFE_FIXED2_WEIGHT + 1 },
        { memberId: "bob", weight: 1 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));

    expect(() =>
      calculateSharesSplit(1000, [
        { memberId: "alice", weight: 1e21 },
        { memberId: "bob", weight: 1 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_WEIGHTS" }));
  });
});

describe("calculateAdjustmentSplit", () => {
  it("handles positive remainder adjustments and preserves inputValue", () => {
    // T = 1000, adjustments +200, 0 -> R = 800 -> base 400, 400 -> final 600, 400
    const shares = calculateAdjustmentSplit(1000, [
      { memberId: "alice", adjustmentMinor: 200 },
      { memberId: "bob", adjustmentMinor: 0 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 600, inputValue: 200 },
      { memberId: "bob", owedMinor: 400, inputValue: 0 },
    ]);
    expect(shares.reduce((sum, s) => sum + s.owedMinor, 0)).toBe(1000);
  });

  it("handles negative remainder adjustments (T=1000, +800/+400 -> R=-200 -> 700/300)", () => {
    const shares = calculateAdjustmentSplit(1000, [
      { memberId: "alice", adjustmentMinor: 800 },
      { memberId: "bob", adjustmentMinor: 400 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 700, inputValue: 800 },
      { memberId: "bob", owedMinor: 300, inputValue: 400 },
    ]);
    expect(shares.reduce((sum, s) => sum + s.owedMinor, 0)).toBe(1000);
  });

  it("throws NEGATIVE_SHARE when an adjustment forces a negative share", () => {
    // T = 1000, adjustments +1500, 0 -> R = -500 -> base -250, -250 -> bob = -250 < 0
    expect(() =>
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: 1500 },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toThrow(SplitValidationError);

    expect(() =>
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: 1500 },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "NEGATIVE_SHARE" }));
  });

  it("handles negative odd remainders, allows final_i === 0, and rejects invalid/overflowing inputs", () => {
    // T = 1000, adjustments +700, +700, +700 -> R = -1100 -> base a:-366, b:-367, c:-367 -> final 334, 333, 333
    expect(
      calculateAdjustmentSplit(1000, [
        { memberId: "a", adjustmentMinor: 700 },
        { memberId: "b", adjustmentMinor: 700 },
        { memberId: "c", adjustmentMinor: 700 },
      ]),
    ).toEqual([
      { memberId: "a", owedMinor: 334, inputValue: 700 },
      { memberId: "b", owedMinor: 333, inputValue: 700 },
      { memberId: "c", owedMinor: 333, inputValue: 700 },
    ]);

    // Boundary final_i === 0 allowed
    expect(
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: 1000 },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toEqual([
      { memberId: "alice", owedMinor: 1000, inputValue: 1000 },
      { memberId: "bob", owedMinor: 0, inputValue: 0 },
    ]);

    expect(() => calculateAdjustmentSplit(1000, [])).toThrowError(
      expect.objectContaining({ code: "EMPTY_PARTICIPANTS" }),
    );
    expect(() =>
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: 0 },
        { memberId: " alice ", adjustmentMinor: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_MEMBER" }));
    expect(() =>
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: 10.5 },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      calculateAdjustmentSplit(1000, [
        { memberId: "alice", adjustmentMinor: Number.NaN },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(
      calculateAdjustmentSplit(Number.MAX_SAFE_INTEGER, [
        { memberId: "alice", adjustmentMinor: -Number.MAX_SAFE_INTEGER },
        { memberId: "bob", adjustmentMinor: 0 },
      ]),
    ).toEqual([
      {
        memberId: "alice",
        owedMinor: 0,
        inputValue: -Number.MAX_SAFE_INTEGER,
      },
      {
        memberId: "bob",
        owedMinor: Number.MAX_SAFE_INTEGER,
        inputValue: 0,
      },
    ]);

    expect(() =>
      calculateAdjustmentSplit(Number.MAX_SAFE_INTEGER, [
        { memberId: "alice", adjustmentMinor: Number.MAX_SAFE_INTEGER },
        { memberId: "bob", adjustmentMinor: -Number.MAX_SAFE_INTEGER },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));
  });

  it("supports single-participant splits across all 5 modes", () => {
    expect(
      calculateExpenseShares({
        mode: "equal",
        totalMinor: 500,
        participantIds: ["me"],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500 }]);

    expect(
      calculateExpenseShares({
        mode: "exact",
        totalMinor: 500,
        entries: [{ memberId: "me", owedMinor: 500 }],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500 }]);

    expect(
      calculateExpenseShares({
        mode: "percentage",
        totalMinor: 500,
        entries: [{ memberId: "me", percentage: 100 }],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500, inputValue: 100 }]);

    expect(
      calculateExpenseShares({
        mode: "shares",
        totalMinor: 500,
        entries: [{ memberId: "me", weight: 2.5 }],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500, inputValue: 2.5 }]);

    expect(
      calculateExpenseShares({
        mode: "adjustment",
        totalMinor: 500,
        entries: [{ memberId: "me", adjustmentMinor: 0 }],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500, inputValue: 0 }]);

    expect(
      calculateExpenseShares({
        mode: "adjustment",
        totalMinor: 500,
        entries: [{ memberId: "me", adjustmentMinor: 200 }],
      }),
    ).toEqual([{ memberId: "me", owedMinor: 500, inputValue: 200 }]);
  });
});

describe("calculateExpenseShares dispatcher", () => {
  it("dispatches all 5 split modes and preserves sum === totalMinor", () => {
    const equal = calculateExpenseShares({
      mode: "equal",
      totalMinor: 1000,
      participantIds: ["alice", "bob"],
    });
    expect(equal.reduce((s, x) => s + x.owedMinor, 0)).toBe(1000);

    const exact = calculateExpenseShares({
      mode: "exact",
      totalMinor: 1000,
      entries: [
        { memberId: "alice", owedMinor: 700 },
        { memberId: "bob", owedMinor: 300 },
      ],
    });
    expect(exact).toEqual([
      { memberId: "alice", owedMinor: 700 },
      { memberId: "bob", owedMinor: 300 },
    ]);
    expect(exact.reduce((s, x) => s + x.owedMinor, 0)).toBe(1000);

    const percentage = calculateExpenseShares({
      mode: "percentage",
      totalMinor: 1000,
      entries: [
        { memberId: "alice", percentage: 60 },
        { memberId: "bob", percentage: 40 },
      ],
    });
    expect(percentage).toEqual([
      { memberId: "alice", owedMinor: 600, inputValue: 60 },
      { memberId: "bob", owedMinor: 400, inputValue: 40 },
    ]);
    expect(percentage.reduce((s, x) => s + x.owedMinor, 0)).toBe(1000);

    const shares = calculateExpenseShares({
      mode: "shares",
      totalMinor: 1000,
      entries: [
        { memberId: "alice", weight: 3 },
        { memberId: "bob", weight: 1 },
      ],
    });
    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 750, inputValue: 3 },
      { memberId: "bob", owedMinor: 250, inputValue: 1 },
    ]);
    expect(shares.reduce((s, x) => s + x.owedMinor, 0)).toBe(1000);

    const adjustment = calculateExpenseShares({
      mode: "adjustment",
      totalMinor: 1000,
      entries: [
        { memberId: "alice", adjustmentMinor: 800 },
        { memberId: "bob", adjustmentMinor: 400 },
      ],
    });
    expect(adjustment).toEqual([
      { memberId: "alice", owedMinor: 700, inputValue: 800 },
      { memberId: "bob", owedMinor: 300, inputValue: 400 },
    ]);
    expect(adjustment.reduce((s, x) => s + x.owedMinor, 0)).toBe(1000);
  });
});
