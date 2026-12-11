import { describe, expect, it } from "vitest";
import { calculateEqualSplit } from "../../src/modules/expenses/split-engine/equal";
import { SplitValidationError } from "../../src/modules/expenses/split-engine/errors";
import { calculateExactSplit } from "../../src/modules/expenses/split-engine/exact";
import { validatePayers } from "../../src/modules/expenses/split-engine/payers";
import {
  distributeEqualMinor,
  distributeProportionalMinor,
} from "../../src/modules/expenses/split-engine/rounding";

describe("distributeEqualMinor & calculateEqualSplit", () => {
  it("splits 10000 across 3 participants as 3334, 3333, 3333", () => {
    const shares = calculateEqualSplit(10000, ["alice", "bob", "charlie"]);
    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 3334 },
      { memberId: "bob", owedMinor: 3333 },
      { memberId: "charlie", owedMinor: 3333 },
    ]);
    expect(shares.reduce((sum, s) => sum + s.owedMinor, 0)).toBe(10000);
  });

  it("produces identical allocations regardless of participantIds order", () => {
    const first = calculateEqualSplit(10001, ["charlie", "alice", "bob"]);
    const second = calculateEqualSplit(10001, ["bob", "charlie", "alice"]);
    const third = calculateEqualSplit(10001, ["alice", "bob", "charlie"]);

    expect(first).toEqual([
      { memberId: "alice", owedMinor: 3334 },
      { memberId: "bob", owedMinor: 3334 },
      { memberId: "charlie", owedMinor: 3333 },
    ]);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it("supports negative totals with Euclidean division in distributeEqualMinor", () => {
    const allocation = distributeEqualMinor(-10, ["charlie", "alice", "bob"]);
    expect(Array.from(allocation.entries())).toEqual([
      ["alice", -3],
      ["bob", -3],
      ["charlie", -4],
    ]);
    const sum = Array.from(allocation.values()).reduce((a, b) => a + b, 0);
    expect(sum).toBe(-10);
  });

  it("supports zero, single participant, minimum positive total, and negative odd remainders", () => {
    const zeroAlloc = distributeEqualMinor(0, ["alice", "bob", "charlie"]);
    expect(Array.from(zeroAlloc.values())).toEqual([0, 0, 0]);

    const negOneAlloc = distributeEqualMinor(-1, ["alice", "bob", "charlie"]);
    expect(Array.from(negOneAlloc.entries())).toEqual([
      ["alice", 0],
      ["bob", 0],
      ["charlie", -1],
    ]);

    expect(calculateEqualSplit(500, ["alice"])).toEqual([
      { memberId: "alice", owedMinor: 500 },
    ]);

    expect(calculateEqualSplit(1, ["c", "a", "b"])).toEqual([
      { memberId: "a", owedMinor: 1 },
      { memberId: "b", owedMinor: 0 },
      { memberId: "c", owedMinor: 0 },
    ]);

    for (const n of [2, 3, 5, 7]) {
      const members = Array.from({ length: n }, (_, i) => `m${i}`);
      const alloc = distributeEqualMinor(Number.MIN_SAFE_INTEGER, members);
      const values = Array.from(alloc.values());
      const sumBig = values.reduce((acc, v) => acc + BigInt(v), 0n);
      expect(sumBig).toBe(BigInt(Number.MIN_SAFE_INTEGER));
      const min = Math.min(...values);
      const max = Math.max(...values);
      expect(max - min).toBeLessThanOrEqual(1);
    }
  });

  it("rejects invalid totals, empty participants, and duplicate members", () => {
    expect(() => calculateEqualSplit(0, ["alice"])).toThrow(SplitValidationError);
    expect(() => calculateEqualSplit(-100, ["alice"])).toThrow(
      SplitValidationError,
    );
    expect(() => calculateEqualSplit(10.5, ["alice"])).toThrow(
      SplitValidationError,
    );
    expect(() => calculateEqualSplit(100, [])).toThrow(SplitValidationError);
    expect(() => calculateEqualSplit(100, ["alice", " alice "])).toThrow(
      SplitValidationError,
    );
    expect(() =>
      calculateEqualSplit(100, [undefined as unknown as string]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      calculateEqualSplit(100, [123 as unknown as string]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));
  });
});

describe("calculateExactSplit", () => {
  it("accepts exact splits including 0-share entries when sum matches totalMinor", () => {
    const shares = calculateExactSplit(5000, [
      { memberId: "alice", owedMinor: 3500 },
      { memberId: "bob", owedMinor: 1500 },
      { memberId: "charlie", owedMinor: 0 },
    ]);

    expect(shares).toEqual([
      { memberId: "alice", owedMinor: 3500 },
      { memberId: "bob", owedMinor: 1500 },
      { memberId: "charlie", owedMinor: 0 },
    ]);
  });

  it("rejects sum mismatches, negative shares, non-integers, and duplicates", () => {
    expect(() =>
      calculateExactSplit(5000, [
        { memberId: "alice", owedMinor: 3000 },
        { memberId: "bob", owedMinor: 1500 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "EXACT_SUM_MISMATCH" }),
    );

    expect(() =>
      calculateExactSplit(5000, [
        { memberId: "alice", owedMinor: 5100 },
        { memberId: "bob", owedMinor: -100 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "NEGATIVE_SHARE" }),
    );

    expect(() =>
      calculateExactSplit(5000, [
        { memberId: "alice", owedMinor: 2500.5 },
        { memberId: "bob", owedMinor: 2499.5 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_INPUT" }),
    );

    expect(() =>
      calculateExactSplit(5000, [
        { memberId: "alice", owedMinor: 2500 },
        { memberId: " alice ", owedMinor: 2500 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "DUPLICATE_MEMBER" }),
    );
  });
});

describe("validatePayers", () => {
  it("accepts valid single and multi-payer contributions", () => {
    expect(() =>
      validatePayers(10000, [{ memberId: "me", paidMinor: 10000 }]),
    ).not.toThrow();

    expect(() =>
      validatePayers(10000, [
        { memberId: "me", paidMinor: 6000 },
        { memberId: "alice", paidMinor: 4000 },
      ]),
    ).not.toThrow();
  });

  it("rejects empty, duplicate, non-positive, non-integer, or mismatched payers", () => {
    expect(() => validatePayers(10000, [])).toThrowError(
      expect.objectContaining({ code: "EMPTY_PARTICIPANTS" }),
    );

    expect(() =>
      validatePayers(10000, [
        { memberId: "me", paidMinor: 5000 },
        { memberId: " me ", paidMinor: 5000 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "DUPLICATE_MEMBER" }),
    );

    expect(() =>
      validatePayers(10000, [{ memberId: "me", paidMinor: 100.5 }]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_INPUT" }),
    );

    expect(() =>
      validatePayers(10000, [{ memberId: "me", paidMinor: -100 }]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_INPUT" }),
    );

    expect(() =>
      validatePayers(10000, [{ memberId: "me", paidMinor: 12000 }]),
    ).toThrowError(
      expect.objectContaining({ code: "PAYER_SUM_MISMATCH" }),
    );

    expect(() =>
      validatePayers(10000, [
        { memberId: "me", paidMinor: 10000 },
        { memberId: "alice", paidMinor: 0 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_INPUT" }),
    );

    expect(() =>
      validatePayers(10000, [
        { memberId: "me", paidMinor: 5000 },
        { memberId: "alice", paidMinor: 4000 },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "PAYER_SUM_MISMATCH" }),
    );
  });
});

describe("distributeProportionalMinor", () => {
  it("breaks equal remainders deterministically by lexicographical memberId", () => {
    const result = distributeProportionalMinor(100, [
      { memberId: "charlie", weight: 1n },
      { memberId: "alice", weight: 1n },
      { memberId: "bob", weight: 1n },
    ]);

    expect(result.get("alice")).toBe(34);
    expect(result.get("bob")).toBe(33);
    expect(result.get("charlie")).toBe(33);
  });

  it("allocates remainders by largest remainder using exact BigInt arithmetic", () => {
    // 100 split across weights 1, 2, 4 (total 7):
    // 100/7 = 14 r 2, 200/7 = 28 r 4, 400/7 = 57 r 1 -> remaining = 1 -> bob gets +1 (29)
    const result = distributeProportionalMinor(100, [
      { memberId: "alice", weight: 1n },
      { memberId: "bob", weight: 2n },
      { memberId: "charlie", weight: 4n },
    ]);

    expect(result.get("alice")).toBe(14);
    expect(result.get("bob")).toBe(29);
    expect(result.get("charlie")).toBe(57);
  });

  it("handles near-MAX_SAFE_INTEGER totals and large BigInt weights without precision loss", () => {
    const result = distributeProportionalMinor(Number.MAX_SAFE_INTEGER, [
      { memberId: "alice", weight: 10n ** 12n },
      { memberId: "bob", weight: 2n * 10n ** 12n },
    ]);

    const sum = (result.get("alice") ?? 0) + (result.get("bob") ?? 0);
    expect(sum).toBe(Number.MAX_SAFE_INTEGER);
    expect(result.get("alice")).toBe(3002399751580330);
    expect(result.get("bob")).toBe(6004799503160661);
  });

  it("rejects negative or zero total weights", () => {
    expect(() =>
      distributeProportionalMinor(100, [
        { memberId: "alice", weight: 0n },
        { memberId: "bob", weight: 0n },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_WEIGHTS" }),
    );

    expect(() =>
      distributeProportionalMinor(100, [
        { memberId: "alice", weight: -1n },
        { memberId: "bob", weight: 2n },
      ]),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_WEIGHTS" }),
    );
  });
});
