export type CurrencyCode = string;

export interface MemberNetBalance {
  memberId: string;
  netMinor: number;
}

export interface CurrencyBalanceBucket {
  currency: CurrencyCode;
  balances: Record<string, number>;
  totalSpendMinor: number;
}

export interface PairwiseTransfer {
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: CurrencyCode;
}

export type FriendCurrencyBalances = Record<string, Record<CurrencyCode, number>>;
