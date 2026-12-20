import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Friend, Group, LocalProfile } from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";
import { getInitials } from "../../../shared/ui/avatar";
import type { CurrencyBalanceBucket } from "../../balances";
import { GROUP_TYPE_LABELS } from "./GroupCard";

interface GroupDetailPaneProps {
  group: Group;
  profile: LocalProfile | null;
  activeFriends: readonly Friend[];
  allFriends: readonly Friend[];
  groupBalances: Readonly<Record<string, CurrencyBalanceBucket>>;
  integrityError: string | null;
  onBack?: (() => void) | undefined;
  onAddExpense: () => void;
  onSettleUp?: (() => void) | undefined;
  onEdit: (group: Group) => void;
  onDelete: (group: Group) => void;
  onRestore: (group: Group) => void;
  onAddMember: (groupId: string, memberId: string) => Promise<void>;
  onRemoveMember: (groupId: string, memberId: string) => Promise<void>;
  onToggleSimplify: (group: Group) => Promise<void>;
}

export function GroupDetailPane({
  group,
  profile,
  activeFriends,
  allFriends,
  groupBalances,
  integrityError,
  onBack,
  onAddExpense,
  onSettleUp,
  onEdit,
  onDelete,
  onRestore,
  onAddMember,
  onRemoveMember,
  onToggleSimplify,
}: GroupDetailPaneProps) {
  const isDeleted = group.deletedAt !== undefined;
  const friendsById = new Map(allFriends.map((f) => [f.id, f]));

  const addableCandidates: Array<{ id: string; label: string }> = [];
  if (!group.memberIds.includes("me")) {
    addableCandidates.push({
      id: "me",
      label: `You (${profile?.displayName ?? "Me"})`,
    });
  }
  for (const friend of activeFriends) {
    if (!group.memberIds.includes(friend.id)) {
      addableCandidates.push({ id: friend.id, label: friend.name });
    }
  }

  const [selectedCandidateId, setSelectedCandidateId] = useState(
    addableCandidates[0]?.id ?? "",
  );
  const [isMutating, setIsMutating] = useState(false);

  useEffect(() => {
    setSelectedCandidateId(addableCandidates[0]?.id ?? "");
  }, [group.id, group.memberIds.length, activeFriends.length]);

  const balanceBuckets = Object.values(groupBalances);

  async function handleAddMemberClick(): Promise<void> {
    if (!selectedCandidateId || isMutating) {
      return;
    }
    setIsMutating(true);
    try {
      await onAddMember(group.id, selectedCandidateId);
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <section
      className="surface-card group-detail-pane"
      aria-label={`${group.name} details`}
    >
      {onBack && (
        <button
          type="button"
          className="btn-secondary group-back-btn"
          onClick={onBack}
        >
          <ArrowLeft size={16} strokeWidth={1.75} />
          <span>Back to Groups</span>
        </button>
      )}

      {/* Header */}
      <header className="group-detail-header">
        <div className="group-detail-title-wrap">
          <h2 className="group-detail-title">{group.name}</h2>
          <div className="group-detail-badges">
            <span className="neutral-pill">
              {GROUP_TYPE_LABELS[group.type]}
            </span>
            <span className="neutral-pill">{group.currency}</span>
            {isDeleted && <span className="deleted-pill">Deleted</span>}
          </div>
        </div>

        <div className="group-detail-actions">
          {isDeleted ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onRestore(group)}
            >
              <RotateCcw size={15} strokeWidth={1.75} />
              <span>Restore Group</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary group-add-expense-btn"
                onClick={onAddExpense}
              >
                <Plus size={15} strokeWidth={2} />
                <span>Add Expense</span>
              </button>
              {onSettleUp && (
                <button
                  type="button"
                  className="btn-coral-outline"
                  onClick={onSettleUp}
                >
                  <ArrowLeftRight size={15} strokeWidth={1.75} />
                  <span>Settle Up</span>
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onEdit(group)}
              >
                <Pencil size={14} strokeWidth={1.75} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                className="btn-danger-outline"
                onClick={() => onDelete(group)}
              >
                <Trash2 size={14} strokeWidth={1.75} />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Inline Integrity Alert */}
      {integrityError && (
        <div className="integrity-alert-card" role="alert">
          <div className="integrity-alert-body">
            <AlertTriangle
              size={18}
              strokeWidth={1.75}
              className="integrity-alert-icon"
              aria-hidden="true"
            />
            <p className="integrity-alert-text">{integrityError}</p>
          </div>
        </div>
      )}

      {/* Section 1: Group Balance Summary */}
      <div className="group-section">
        <h3 className="group-section-title">Group Balance Summary</h3>
        {balanceBuckets.length === 0 ? (
          <div className="group-summary-grid">
            <div className="summary-stat-card">
              <span className="summary-stat-label">
                Total Spend ({group.currency})
              </span>
              <span className="summary-stat-value tabular-currency">
                {formatCurrencyAmount(0, group.currency)}
              </span>
            </div>
            <div className="summary-stat-card">
              <span className="summary-stat-label">
                Your Net ({group.currency})
              </span>
              <span className="summary-stat-value">Settled</span>
            </div>
          </div>
        ) : (
          <div className="group-summary-stack">
            {balanceBuckets.map((bucket) => {
              const myNet = bucket.balances["me"] ?? 0;
              return (
                <div key={bucket.currency} className="group-summary-grid">
                  <div className="summary-stat-card">
                    <span className="summary-stat-label">
                      Total Spend ({bucket.currency})
                    </span>
                    <span className="summary-stat-value tabular-currency">
                      {formatCurrencyAmount(
                        bucket.totalSpendMinor,
                        bucket.currency,
                      )}
                    </span>
                  </div>
                  <div className="summary-stat-card">
                    <span className="summary-stat-label">
                      Your Net ({bucket.currency})
                    </span>
                    <span
                      className={[
                        "summary-stat-value",
                        "tabular-currency",
                        myNet > 0 ? "is-credit-text" : "",
                        myNet < 0 ? "is-debit-text" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {myNet === 0
                        ? "Settled"
                        : formatCurrencyAmount(myNet, bucket.currency, {
                            signed: true,
                          })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: Members & Net Balances */}
      <div className="group-section">
        <div className="group-members-header">
          <h3 className="group-section-title">
            Members ({group.memberIds.length})
          </h3>

          {!isDeleted && addableCandidates.length > 0 && (
            <div className="add-member-inline">
              <select
                aria-label="Select member to add"
                className="form-select add-member-select"
                value={selectedCandidateId}
                onChange={(e) => setSelectedCandidateId(e.target.value)}
                disabled={isMutating}
              >
                {addableCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary add-member-btn"
                onClick={() => void handleAddMemberClick()}
                disabled={isMutating || !selectedCandidateId}
              >
                Add
              </button>
            </div>
          )}
        </div>

        <div className="group-members-list">
          {group.memberIds.map((memberId) => {
            const isMe = memberId === "me";
            const friend = isMe ? undefined : friendsById.get(memberId);
            const displayName = isMe
              ? `You (${profile?.displayName ?? "Me"})`
              : (friend?.name ?? "Unknown Member");
            const upiVpa = isMe ? profile?.upiVpa : friend?.upiVpa;

            const memberBalances = balanceBuckets
              .map((bucket) => ({
                currency: bucket.currency,
                netMinor: bucket.balances[memberId] ?? 0,
              }))
              .filter((entry) => entry.netMinor !== 0);

            return (
              <div key={memberId} className="group-member-row">
                <div className="group-member-left">
                  <div className="avatar-circle group-member-avatar" aria-hidden="true">
                    {getInitials(
                      isMe ? (profile?.displayName ?? "Me") : displayName,
                    )}
                  </div>
                  <div className="group-member-meta">
                    <div className="group-member-name-row">
                      <span className="group-member-name">{displayName}</span>
                      {upiVpa && <span className="neutral-pill">UPI Added</span>}
                      {friend?.archivedAt !== undefined && (
                        <span className="neutral-pill">Archived</span>
                      )}
                      {friend?.deletedAt !== undefined && (
                        <span className="deleted-pill">Deleted</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="group-member-right">
                  <div className="group-member-balances">
                    {memberBalances.length > 0 ? (
                      memberBalances.map(({ currency, netMinor }) => (
                        <span
                          key={currency}
                          className={
                            netMinor > 0
                              ? "balance-pill is-credit tabular-currency"
                              : "balance-pill is-debit tabular-currency"
                          }
                        >
                          {formatCurrencyAmount(netMinor, currency, {
                            signed: true,
                          })}
                        </span>
                      ))
                    ) : (
                      <span className="balance-pill is-settled">Settled</span>
                    )}
                  </div>

                  {!isDeleted && (
                    <button
                      type="button"
                      className="btn-subtle-remove"
                      onClick={() => void onRemoveMember(group.id, memberId)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 3: Group Preferences */}
      <div className="group-preferences-card">
        <div className="group-switch-row">
          <div>
            <span id={`simplify-pref-${group.id}`} className="form-label">
              Simplify Debts
            </span>
            <p className="form-helper">
              Minimize total repayments inside each currency without changing
              anyone&apos;s net balance.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={group.simplifyDebts}
            aria-labelledby={`simplify-pref-${group.id}`}
            className={
              group.simplifyDebts ? "toggle-switch is-on" : "toggle-switch"
            }
            onClick={() => void onToggleSimplify(group)}
            disabled={isDeleted}
          >
            <span className="toggle-thumb" />
          </button>
        </div>
      </div>
    </section>
  );
}
