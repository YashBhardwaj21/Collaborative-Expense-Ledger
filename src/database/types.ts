export type GroupType = "trip" | "flat" | "dining" | "custom";

export type SplitMode = "equal" | "exact" | "percentage" | "shares" | "adjustment";

export type SettlementMethod = "upi" | "cash" | "bank" | "other";

export type ExpenseHistoryReason = "create" | "edit" | "delete" | "restore";

export type ChangeLogEntityType =
  | "profile"
  | "friend"
  | "group"
  | "expense"
  | "settlement";

export type ChangeLogOp = "CREATE" | "EDIT" | "DELETE" | "RESTORE";

export interface LocalProfile {
  id: "me";
  displayName: string;
  upiVpa?: string | undefined;
  deviceId: string;
  defaultCurrency: string;
  createdAt: number;
  updatedAt: number;
}

export interface Friend {
  id: string;
  name: string;
  upiVpa?: string | undefined;
  archivedAt?: number | undefined;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | undefined;
}

export interface Group {
  id: string;
  name: string;
  type: GroupType;
  currency: string;
  simplifyDebts: boolean;
  memberIds: string[];
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | undefined;
}

export interface ExpensePayer {
  memberId: string;
  paidMinor: number;
}

export interface ExpenseShare {
  memberId: string;
  owedMinor: number;
  inputValue?: number | undefined;
}

export interface Expense {
  id: string;
  groupId?: string | undefined;
  description: string;
  totalMinor: number;
  currency: string;
  category: string;
  date: string;
  splitMode: SplitMode;
  payers: ExpensePayer[];
  shares: ExpenseShare[];
  note?: string | undefined;
  isRefund?: boolean | undefined;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | undefined;
}

export interface Settlement {
  id: string;
  groupId?: string | undefined;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
  method: SettlementMethod;
  status: "confirmed";
  upiRef?: string | undefined;
  confirmedAt: number;
  updatedAt: number;
  deletedAt?: number | undefined;
}

export interface ExpenseHistory {
  historyId: string;
  expenseId: string;
  version: number;
  snapshot: Expense;
  changedAt: number;
  reason: ExpenseHistoryReason;
}

export interface ChangeLogEntry {
  changeId: string;
  entityType: ChangeLogEntityType;
  entityId: string;
  op: ChangeLogOp;
  actorId: string;
  deviceId: string;
  createdAt: number;
}
