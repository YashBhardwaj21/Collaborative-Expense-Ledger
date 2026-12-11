import {
  AlertTriangle,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useLedger } from "../../../app/providers/LedgerProvider";
import { RepositoryError } from "../../../database/repositories/errors";
import {
  getExpenseHistory,
  restoreExpense,
  softDeleteExpense,
} from "../../../database/repositories/expenseRepo";
import type {
  Expense,
  ExpenseHistory,
  ExpenseHistoryReason,
  SplitMode,
} from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";

const SPLIT_MODE_LABELS: Readonly<Record<SplitMode, string>> = {
  equal: "Equal",
  exact: "Exact",
  percentage: "Percentage",
  shares: "Shares",
  adjustment: "Adjustment",
};

const REASON_LABELS: Readonly<Record<ExpenseHistoryReason, string>> = {
  create: "Created",
  edit: "Edited",
  delete: "Deleted",
  restore: "Restored",
};

function formatHistoryTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatSplitHint(
  mode: SplitMode,
  inputValue: number | undefined,
  currency: string,
): string | null {
  if (inputValue === undefined) {
    return null;
  }
  switch (mode) {
    case "percentage":
      return `${inputValue}%`;
    case "shares":
      return `${inputValue} ${inputValue === 1 ? "share" : "shares"}`;
    case "adjustment":
      return inputValue >= 0
        ? `adj +${formatCurrencyAmount(inputValue, currency)}`
        : `adj -${formatCurrencyAmount(Math.abs(inputValue), currency)}`;
    default:
      return null;
  }
}

interface ExpenseDetailDrawerProps {
  expense: Expense;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
}

export function ExpenseDetailDrawer({
  expense,
  onClose,
  onEdit,
}: ExpenseDetailDrawerProps) {
  const { profile, allFriends, groups, deletedGroups, refreshLedger } =
    useLedger();

  const [history, setHistory] = useState<ExpenseHistory[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [integrityError, setIntegrityError] = useState<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const isDeleted = expense.deletedAt !== undefined;
  const friendsById = new Map(allFriends.map((f) => [f.id, f]));
  const allGroups = [...groups, ...deletedGroups];
  const groupName = expense.groupId
    ? (allGroups.find((g) => g.id === expense.groupId)?.name ?? "Unknown Group")
    : "1-to-1 Expense";

  useEffect(() => {
    let active = true;
    setConfirmDelete(false);
    setIntegrityError(null);

    void getExpenseHistory(expense.id).then((entries) => {
      if (active) {
        setHistory(entries);
      }
    });

    return () => {
      active = false;
    };
  }, [expense.id, expense.updatedAt]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function resolveMemberName(memberId: string): string {
    if (memberId === "me") {
      return `You (${profile?.displayName ?? "Me"})`;
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  }

  async function handleSoftDelete(): Promise<void> {
    setIntegrityError(null);
    setIsMutating(true);
    try {
      await softDeleteExpense(expense.id);
      await refreshLedger();
      onClose();
    } catch (error) {
      setIntegrityError(
        error instanceof Error ? error.message : "Unable to delete expense.",
      );
      setIsMutating(false);
    }
  }

  async function handleRestore(): Promise<void> {
    setIntegrityError(null);
    setIsMutating(true);
    try {
      await restoreExpense(expense.id);
      await refreshLedger();
    } catch (error) {
      if (error instanceof RepositoryError) {
        setIntegrityError(error.message);
      } else {
        setIntegrityError(
          error instanceof Error ? error.message : "Unable to restore expense.",
        );
      }
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="expense-detail-drawer">
        {/* Header */}
        <header className="drawer-header">
          <div className="drawer-header-top">
            <div className="drawer-badges">
              <span className="neutral-pill">
                {expense.category.charAt(0).toUpperCase() +
                  expense.category.slice(1)}
              </span>
              {expense.isRefund && <span className="refund-pill">Refund</span>}
              {isDeleted && <span className="deleted-pill">Deleted</span>}
            </div>
            <button
              type="button"
              className="expense-close-btn"
              onClick={onClose}
              aria-label="Close detail drawer"
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>

          <h2 id="expense-drawer-title" className="drawer-title">
            {expense.description}
          </h2>
          <div className="drawer-total tabular-currency">
            {formatCurrencyAmount(expense.totalMinor, expense.currency)}
          </div>
          <p className="drawer-subtitle tabular-currency">
            {expense.date} · {groupName}
          </p>
        </header>

        {/* Scrollable Body */}
        <div className="drawer-body">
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

          {expense.note && (
            <div className="drawer-note-box">
              <span className="drawer-note-label">Note</span>
              <p className="drawer-note-text">{expense.note}</p>
            </div>
          )}

          {/* Paid By Breakdown */}
          <section className="drawer-section">
            <h3 className="drawer-section-heading">Paid By</h3>
            <div className="drawer-rows-card">
              {expense.payers.map((payer) => (
                <div key={payer.memberId} className="drawer-member-row">
                  <span className="drawer-member-name">
                    {resolveMemberName(payer.memberId)}
                  </span>
                  <span className="drawer-member-amount tabular-currency">
                    {formatCurrencyAmount(payer.paidMinor, expense.currency)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Split Breakdown */}
          <section className="drawer-section">
            <div className="section-header-row">
              <h3 className="drawer-section-heading">Split Breakdown</h3>
              <span className="neutral-pill">
                {SPLIT_MODE_LABELS[expense.splitMode]}
              </span>
            </div>
            <div className="drawer-rows-card">
              {expense.shares.map((share) => {
                const hint = formatSplitHint(
                  expense.splitMode,
                  share.inputValue,
                  expense.currency,
                );
                return (
                  <div key={share.memberId} className="drawer-member-row">
                    <div className="drawer-member-left">
                      <span className="drawer-member-name">
                        {resolveMemberName(share.memberId)}
                      </span>
                      {hint && (
                        <span className="drawer-member-hint tabular-currency">
                          {hint}
                        </span>
                      )}
                    </div>
                    <span className="drawer-member-amount tabular-currency">
                      {formatCurrencyAmount(share.owedMinor, expense.currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Version History Timeline */}
          <section className="drawer-section">
            <h3 className="drawer-section-heading">Version History</h3>
            {history.length === 0 ? (
              <p className="muted-copy">No history entries available.</p>
            ) : (
              <ol className="history-timeline">
                {history.map((entry) => (
                  <li key={entry.historyId} className="history-item">
                    <span className="history-dot" aria-hidden="true" />
                    <div className="history-content">
                      <div className="history-top-row">
                        <span className="history-version-label">
                          v{entry.version} · {REASON_LABELS[entry.reason]}
                        </span>
                        <span className="history-amount tabular-currency">
                          {formatCurrencyAmount(
                            entry.snapshot.totalMinor,
                            entry.snapshot.currency,
                          )}
                        </span>
                      </div>
                      <div className="history-meta-row">
                        <span>{formatHistoryTimestamp(entry.changedAt)}</span>
                        <span>·</span>
                        <span>
                          {SPLIT_MODE_LABELS[entry.snapshot.splitMode]}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* Sticky Footer */}
        <footer className="drawer-footer">
          {isDeleted ? (
            <button
              type="button"
              className="btn-primary drawer-restore-btn"
              onClick={() => void handleRestore()}
              disabled={isMutating}
            >
              <RotateCcw size={15} strokeWidth={1.75} />
              <span>{isMutating ? "Restoring..." : "Restore Expense"}</span>
            </button>
          ) : confirmDelete ? (
            <div className="drawer-confirm-delete">
              <span className="drawer-confirm-label">
                Soft-delete this expense?
              </span>
              <div className="drawer-confirm-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setConfirmDelete(false)}
                  disabled={isMutating}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger-solid"
                  onClick={() => void handleSoftDelete()}
                  disabled={isMutating}
                >
                  {isMutating ? "Deleting..." : "Confirm Delete"}
                </button>
              </div>
            </div>
          ) : (
            <div className="drawer-footer-actions">
              <button
                type="button"
                className="btn-secondary drawer-edit-btn"
                onClick={() => onEdit(expense)}
              >
                <Pencil size={15} strokeWidth={1.75} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                className="btn-danger-outline drawer-delete-btn"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={15} strokeWidth={1.75} />
                <span>Delete</span>
              </button>
            </div>
          )}
        </footer>
      </aside>
    </div>
  );
}
