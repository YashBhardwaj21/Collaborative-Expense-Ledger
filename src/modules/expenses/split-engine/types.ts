export interface SplitAllocation {
  memberId: string;
  owedMinor: number;
  inputValue?: number | undefined;
}

export interface PayerInput {
  memberId: string;
  paidMinor: number;
}

export interface EqualSplitInput {
  mode: "equal";
  totalMinor: number;
  participantIds: string[];
}

export interface ExactSplitInput {
  mode: "exact";
  totalMinor: number;
  entries: Array<{
    memberId: string;
    owedMinor: number;
  }>;
}

export interface PercentageSplitInput {
  mode: "percentage";
  totalMinor: number;
  entries: Array<{
    memberId: string;
    percentage: number;
  }>;
}

export interface SharesSplitInput {
  mode: "shares";
  totalMinor: number;
  entries: Array<{
    memberId: string;
    weight: number;
  }>;
}

export interface AdjustmentSplitInput {
  mode: "adjustment";
  totalMinor: number;
  entries: Array<{
    memberId: string;
    adjustmentMinor: number;
  }>;
}

export type SplitRequest =
  | EqualSplitInput
  | ExactSplitInput
  | PercentageSplitInput
  | SharesSplitInput
  | AdjustmentSplitInput;
