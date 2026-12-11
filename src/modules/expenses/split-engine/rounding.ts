import { SplitValidationError } from "./errors";
import {
  assertSafeIntegerTotal,
  compareMemberIds,
  normalizeAndValidateMemberIds,
} from "./validation";

/**
 * Distributes a `bigint` total equally across `memberIds` using BigInt Euclidean
 * division and a deterministic lexicographical tie-breaker.
 */
export function distributeEqualBigInt(
  totalBig: bigint,
  memberIds: string[],
): Map<string, bigint> {
  const normalizedIds = normalizeAndValidateMemberIds(memberIds);
  const sorted = [...normalizedIds].sort(compareMemberIds);

  const n = BigInt(sorted.length);
  let base = totalBig / n;
  let rem = totalBig % n;

  if (rem < 0n) {
    base -= 1n;
    rem += n;
  }

  const result = new Map<string, bigint>();
  for (const [index, memberId] of sorted.entries()) {
    result.set(memberId, BigInt(index) < rem ? base + 1n : base);
  }

  return result;
}

/**
 * Distributes `totalMinor` (positive, zero, or negative safe integer) equally across
 * `memberIds` using Euclidean division and a deterministic lexicographical tie-breaker.
 */
export function distributeEqualMinor(
  totalMinor: number,
  memberIds: string[],
): Map<string, number> {
  assertSafeIntegerTotal(totalMinor);
  const bigMap = distributeEqualBigInt(BigInt(totalMinor), memberIds);
  const result = new Map<string, number>();

  for (const [memberId, shareBig] of bigMap.entries()) {
    if (
      shareBig < BigInt(Number.MIN_SAFE_INTEGER) ||
      shareBig > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      throw new SplitValidationError(
        "INVALID_TOTAL",
        "Distributed share exceeds safe integer range",
      );
    }
    result.set(memberId, Number(shareBig));
  }

  return result;
}

/**
 * Distributes `totalMinor` proportionally across weighted entries using exact BigInt
 * arithmetic and Hamilton's largest-remainder method with deterministic lexicographical
 * tie-breaking on equal remainders.
 */
export function distributeProportionalMinor(
  totalMinor: number,
  entries: Array<{ memberId: string; weight: bigint }>,
): Map<string, number> {
  assertSafeIntegerTotal(totalMinor);
  const normalizedIds = normalizeAndValidateMemberIds(
    entries.map((entry) => entry.memberId),
  );

  let totalWeight = 0n;
  const normalizedEntries = entries.map((entry, index) => {
    const memberId = normalizedIds[index] ?? entry.memberId.trim();
    if (entry.weight < 0n) {
      throw new SplitValidationError(
        "INVALID_WEIGHTS",
        `Weight for member "${memberId}" cannot be negative`,
      );
    }
    totalWeight += entry.weight;
    return { memberId, weight: entry.weight };
  });

  if (totalWeight <= 0n) {
    throw new SplitValidationError(
      "INVALID_WEIGHTS",
      "Total weight must be greater than zero",
    );
  }

  const totalBig = BigInt(totalMinor);
  let allocatedSum = 0n;

  const computed = normalizedEntries.map(({ memberId, weight }) => {
    const numerator = totalBig * weight;
    let base = numerator / totalWeight;
    let rem = numerator % totalWeight;

    if (rem < 0n) {
      base -= 1n;
      rem += totalWeight;
    }

    allocatedSum += base;
    return { memberId, base, rem };
  });

  const remaining = Number(totalBig - allocatedSum);

  const ranked = [...computed].sort((a, b) => {
    if (b.rem !== a.rem) {
      return b.rem > a.rem ? 1 : -1;
    }
    return compareMemberIds(a.memberId, b.memberId);
  });

  const bonusMembers = new Set<string>(
    ranked.slice(0, remaining).map((item) => item.memberId),
  );

  const result = new Map<string, number>();
  for (const item of computed) {
    const baseNum = Number(item.base);
    result.set(item.memberId, bonusMembers.has(item.memberId) ? baseNum + 1 : baseNum);
  }

  return result;
}
