import { RotateCcw } from "lucide-react";
import type { Group, GroupType } from "../../../database/types";
import type { CurrencyBalanceBucket } from "../../balances";
import { formatCurrencyAmount } from "../../../shared/currency/format";

export const GROUP_TYPE_LABELS: Readonly<Record<GroupType, string>> = {
  trip: "Trip",
  flat: "Flat",
  dining: "Dining",
  custom: "Custom",
};

interface GroupCardProps {
  group: Group;
  groupBalances: Readonly<Record<string, CurrencyBalanceBucket>>;
  isSelected: boolean;
  onSelect: (group: Group) => void;
  onRestore?: ((group: Group) => void) | undefined;
}

export function GroupCard({
  group,
  groupBalances,
  isSelected,
  onSelect,
  onRestore,
}: GroupCardProps) {
  const isDeleted = group.deletedAt !== undefined;
  const myCurrencyBalances = Object.entries(groupBalances)
    .map(([currency, bucket]) => ({
      currency,
      netMinor: bucket.balances["me"] ?? 0,
    }))
    .filter((entry) => entry.netMinor !== 0);

  return (
    <div
      role="button"
      tabIndex={0}
      className={[
        "group-card",
        isSelected ? "is-selected" : "",
        isDeleted ? "is-deleted" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => onSelect(group)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) {
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(group);
        }
      }}
      aria-pressed={isSelected}
    >
      <div className="group-card-top">
        <span className="group-card-name">{group.name}</span>
        <div className="group-card-badges">
          <span className="neutral-pill">{GROUP_TYPE_LABELS[group.type]}</span>
          {isDeleted && <span className="deleted-pill">Deleted</span>}
        </div>
      </div>

      <div className="group-card-meta tabular-currency">
        <span>
          {group.memberIds.length}{" "}
          {group.memberIds.length === 1 ? "member" : "members"} ·{" "}
          {group.currency}
        </span>
        {group.simplifyDebts && (
          <span className="simplify-tag">Simplify ON</span>
        )}
      </div>

      <div className="group-card-bottom">
        <div className="group-card-balances">
          {myCurrencyBalances.length > 0 ? (
            myCurrencyBalances.map(({ currency, netMinor }) => (
              <span
                key={currency}
                className={
                  netMinor > 0
                    ? "balance-pill is-credit tabular-currency"
                    : "balance-pill is-debit tabular-currency"
                }
              >
                {formatCurrencyAmount(netMinor, currency, { signed: true })}
              </span>
            ))
          ) : (
            <span className="balance-pill is-settled">Settled</span>
          )}
        </div>

        {isDeleted && onRestore && (
          <button
            type="button"
            className="btn-secondary group-restore-btn"
            onClick={(e) => {
              e.stopPropagation();
              onRestore(group);
            }}
          >
            <RotateCcw size={14} strokeWidth={1.75} />
            <span>Restore</span>
          </button>
        )}
      </div>
    </div>
  );
}
