export class AccountingInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountingInvariantError";
  }
}

export function toSafeNumber(value: bigint, label: string): number {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new AccountingInvariantError(
      `${label} exceeds safe integer range: ${value}`,
    );
  }
  const num = Number(value);
  return num === 0 ? 0 : num;
}
