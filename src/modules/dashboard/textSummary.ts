import type {
  Expense,
  Friend,
  Group,
  Settlement,
} from "../../database/types";
import { formatCurrencyAmount } from "../../shared/currency/format";
import { calculateGroupBalances } from "../balances";
import { buildSettlementTransferQueue } from "../settlements/transferQueue";
import { isValidUpiVpa } from "../settlements/upi";

/**
 * Builds a WhatsApp-ready plain-text summary for a group's spend and pending transfers.
 */
export function buildGroupTextSummary(params: {
  group: Group;
  meId: string;
  meName: string;
  meUpiVpa?: string | undefined;
  friends: readonly Friend[];
  expenses: readonly Expense[];
  settlements: readonly Settlement[];
}): string {
  const { group, meId, meName, meUpiVpa, friends, expenses, settlements } =
    params;

  const activeExpenses = expenses.filter((e) => e.deletedAt === undefined);
  const activeSettlements = settlements.filter(
    (s) => s.deletedAt === undefined && s.status === "confirmed",
  );

  const friendsById = new Map(friends.map((f) => [f.id, f]));

  const resolveName = (memberId: string): string => {
    if (memberId === meId) {
      return meName.trim() || "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const resolveUpiVpa = (memberId: string): string | undefined => {
    if (memberId === meId) {
      return meUpiVpa;
    }
    return friendsById.get(memberId)?.upiVpa;
  };

  const lines: string[] = [`${group.name} — Untangle Summary`];

  const buckets = calculateGroupBalances(
    group.id,
    activeExpenses,
    activeSettlements,
  );
  const spendCurrencies = Object.keys(buckets).sort((a, b) => {
    if (a === group.currency && b !== group.currency) {
      return -1;
    }
    if (b === group.currency && a !== group.currency) {
      return 1;
    }
    return a.localeCompare(b);
  });

  if (spendCurrencies.length === 0) {
    lines.push(`Total Spend: ${formatCurrencyAmount(0, group.currency)}`);
  } else {
    for (const currency of spendCurrencies) {
      const bucket = buckets[currency]!;
      lines.push(
        `Total Spend: ${formatCurrencyAmount(bucket.totalSpendMinor, currency)}`,
      );
    }
  }

  const queue = buildSettlementTransferQueue({
    scope: { type: "group", groupId: group.id },
    meId,
    groups: [group],
    expenses: activeExpenses,
    settlements: activeSettlements,
  });

  const transferCurrencies = Object.keys(queue.transfersByCurrency).sort(
    (a, b) => {
      if (a === group.currency && b !== group.currency) {
        return -1;
      }
      if (b === group.currency && a !== group.currency) {
        return 1;
      }
      return a.localeCompare(b);
    },
  );

  const allTransfers = transferCurrencies.flatMap(
    (currency) => queue.transfersByCurrency[currency] ?? [],
  );

  lines.push("");
  if (allTransfers.length === 0) {
    lines.push("All settled up!");
  } else {
    lines.push("Pending Transfers:");
    for (const transfer of allTransfers) {
      const fromName = resolveName(transfer.fromMemberId);
      const toName = resolveName(transfer.toMemberId);
      const formattedAmount = formatCurrencyAmount(
        transfer.amountMinor,
        transfer.currency,
      );
      const payeeVpa = resolveUpiVpa(transfer.toMemberId);
      const upiSuffix =
        transfer.currency === "INR" &&
        payeeVpa !== undefined &&
        isValidUpiVpa(payeeVpa)
          ? ` (UPI: ${payeeVpa.trim()})`
          : "";
      lines.push(
        `- ${fromName} owes ${toName}: ${formattedAmount}${upiSuffix}`,
      );
    }
  }

  lines.push("");
  lines.push("Tracked offline with Untangle (no account required).");

  return lines.join("\n");
}
