import type { Group, SettlementMethod } from "../../database/types";

export type PaymentMethod = SettlementMethod;

export interface DashboardKpiBucket {
  currency: string;
  owedToMeMinor: number;
  iOweMinor: number;
  netMinor: number;
}

export interface DashboardGroupCard {
  group: Group;
  memberCount: number;
  myBalancesByCurrency: Record<string, number>;
}

export interface DashboardActivityExpenseItem {
  kind: "expense";
  id: string;
  date: string;
  sortTimestamp: number;
  title: string;
  subtitle: string;
  currency: string;
  amountMinor: number;
  myImpactMinor: number | null;
  groupId?: string | undefined;
  isRefund?: boolean | undefined;
}

export interface DashboardActivitySettlementItem {
  kind: "settlement";
  id: string;
  date: string;
  sortTimestamp: number;
  title: string;
  subtitle: string;
  currency: string;
  amountMinor: number;
  myImpactMinor: number | null;
  groupId?: string | undefined;
  method: PaymentMethod;
}

export type DashboardActivityItem =
  | DashboardActivityExpenseItem
  | DashboardActivitySettlementItem;

export interface DashboardViewModel {
  kpis: DashboardKpiBucket[];
  activeGroupCards: DashboardGroupCard[];
  groupsOwedToMeCount: number;
  groupsIOweCount: number;
  settledGroupCount: number;
  recentActivity: DashboardActivityItem[];
}
