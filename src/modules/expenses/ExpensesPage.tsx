import { Plus, Receipt, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { useLedger } from "../../app/providers/LedgerProvider";
import { restoreExpense } from "../../database/repositories/expenseRepo";
import type { Expense } from "../../database/types";
import { formatCurrencyAmount } from "../../shared/currency/format";
import { ExpenseDetailDrawer } from "./components/ExpenseDetailDrawer";

const CATEGORY_OPTIONS = [
  { id: "food", label: "Food" },
  { id: "travel", label: "Travel" },
  { id: "stay", label: "Stay" },
  { id: "groceries", label: "Groceries" },
  { id: "utilities", label: "Utilities" },
  { id: "entertainment", label: "Entertainment" },
  { id: "other", label: "Other" },
] as const;

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = MONTH_NAMES[monthIdx] ?? "";
  return monthLabel && day ? `${monthLabel} ${day}` : isoDate;
}

function getMyNetInExpense(expense: Expense): {
  involved: boolean;
  netMinor: number;
} {
  let paid = 0;
  let owed = 0;
  let involved = false;

  for (const p of expense.payers) {
    if (p.memberId === "me") {
      paid += p.paidMinor;
      involved = true;
    }
  }
  for (const s of expense.shares) {
    if (s.memberId === "me") {
      owed += s.owedMinor;
      involved = true;
    }
  }

  return { involved, netMinor: paid - owed };
}

interface ExpensesPageProps {
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
}

export function ExpensesPage({
  onAddExpense,
  onEditExpense,
}: ExpensesPageProps) {
  const {
    expenses,
    deletedExpenses,
    groups,
    deletedGroups,
    allFriends,
    refreshLedger,
  } = useLedger();

  const [scopeFilter, setScopeFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [showDeleted, setShowDeleted] = useState(false);
  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(
    null,
  );
  const [rowError, setRowError] = useState<string | null>(null);

  const friendsById = useMemo(
    () => new Map(allFriends.map((f) => [f.id, f])),
    [allFriends],
  );
  const allGroupsById = useMemo(
    () => new Map([...groups, ...deletedGroups].map((g) => [g.id, g])),
    [groups, deletedGroups],
  );

  const combinedExpenses = useMemo(() => {
    const source = showDeleted
      ? [...expenses, ...deletedExpenses]
      : expenses;

    return source
      .filter((exp) => {
        if (scopeFilter === "non-group" && exp.groupId !== undefined) {
          return false;
        }
        if (
          scopeFilter !== "all" &&
          scopeFilter !== "non-group" &&
          exp.groupId !== scopeFilter
        ) {
          return false;
        }
        if (categoryFilter !== "all" && exp.category !== categoryFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) {
          return a.date > b.date ? -1 : 1;
        }
        return b.updatedAt - a.updatedAt;
      });
  }, [expenses, deletedExpenses, showDeleted, scopeFilter, categoryFilter]);

  const selectedExpense =
    combinedExpenses.find((e) => e.id === selectedExpenseId) ??
    [...expenses, ...deletedExpenses].find(
      (e) => e.id === selectedExpenseId,
    ) ??
    null;

  function resolvePaidByLabel(expense: Expense): string {
    const first = expense.payers[0];
    if (!first) {
      return "Unknown";
    }
    const firstName =
      first.memberId === "me"
        ? "You"
        : (friendsById.get(first.memberId)?.name ?? "Unknown");
    if (expense.payers.length === 1) {
      return `Paid by ${firstName}`;
    }
    return `Paid by ${firstName} + ${expense.payers.length - 1}`;
  }

  async function handleQuickRestore(expense: Expense): Promise<void> {
    setRowError(null);
    try {
      await restoreExpense(expense.id);
      await refreshLedger();
    } catch (error) {
      setRowError(
        error instanceof Error ? error.message : "Unable to restore expense.",
      );
    }
  }

  const hasFilters = scopeFilter !== "all" || categoryFilter !== "all";

  return (
    <div className="expenses-page">
      {/* Filter & Control Bar */}
      <div className="expenses-toolbar">
        <div className="expenses-filters">
          <select
            aria-label="Filter by scope"
            className="form-select expenses-filter-select"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
          >
            <option value="all">All Expenses</option>
            <option value="non-group">1-to-1 Only</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            className="form-select expenses-filter-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="archive-toggle-wrap">
          <span id="show-deleted-exp-label" className="archive-toggle-label">
            Show deleted
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={showDeleted}
            aria-labelledby="show-deleted-exp-label"
            className={showDeleted ? "toggle-switch is-on" : "toggle-switch"}
            onClick={() => setShowDeleted((prev) => !prev)}
          >
            <span className="toggle-thumb" />
          </button>
        </div>
      </div>

      {rowError && (
        <p className="form-error" role="alert">
          {rowError}
        </p>
      )}

      {/* Expenses List */}
      {combinedExpenses.length === 0 ? (
        <section className="surface-card friends-empty-card">
          <div className="friends-empty-icon" aria-hidden="true">
            <Receipt size={26} strokeWidth={1.5} />
          </div>
          <h2 className="placeholder-title">
            {hasFilters
              ? "No expenses match these filters"
              : "No expenses yet — add your first shared expense"}
          </h2>
          <p className="placeholder-copy">
            Track group bills or 1-to-1 splits with deterministic integer
            accounting.
          </p>
          <button
            type="button"
            className="btn-primary empty-add-btn"
            onClick={onAddExpense}
          >
            <Plus size={16} strokeWidth={2} />
            <span>Add Expense</span>
          </button>
        </section>
      ) : (
        <div className="expenses-list-card">
          {combinedExpenses.map((expense) => {
            const isDeleted = expense.deletedAt !== undefined;
            const isSelected = selectedExpense?.id === expense.id;
            const groupLabel = expense.groupId
              ? (allGroupsById.get(expense.groupId)?.name ?? "Group")
              : "1-to-1";
            const { involved, netMinor } = getMyNetInExpense(expense);

            return (
              <div
                key={expense.id}
                role="button"
                tabIndex={0}
                className={[
                  "expense-row",
                  isSelected ? "is-selected" : "",
                  isDeleted ? "is-deleted" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => setSelectedExpenseId(expense.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) {
                    return;
                  }
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedExpenseId(expense.id);
                  }
                }}
              >
                <div className="expense-row-left">
                  <span className="expense-date-pill tabular-currency">
                    {formatShortDate(expense.date)}
                  </span>

                  <div className="expense-row-info">
                    <span
                      className={
                        isDeleted
                          ? "expense-row-title is-strikethrough"
                          : "expense-row-title"
                      }
                    >
                      {expense.description}
                    </span>

                    <div className="expense-row-meta">
                      <span className="neutral-pill">
                        {expense.category.charAt(0).toUpperCase() +
                          expense.category.slice(1)}
                      </span>
                      {expense.isRefund && (
                        <span className="refund-pill">Refund</span>
                      )}
                      {isDeleted && (
                        <span className="deleted-pill">Deleted</span>
                      )}
                      <span>{groupLabel}</span>
                      <span>·</span>
                      <span>{resolvePaidByLabel(expense)}</span>
                    </div>
                  </div>
                </div>

                <div className="expense-row-right">
                  <div className="expense-row-amounts">
                    <span className="expense-row-total tabular-currency">
                      {formatCurrencyAmount(
                        expense.totalMinor,
                        expense.currency,
                      )}
                    </span>

                    {!involved ? (
                      <span className="balance-pill is-settled">
                        Not involved
                      </span>
                    ) : netMinor === 0 ? (
                      <span className="balance-pill is-settled">Settled</span>
                    ) : (
                      <span
                        className={
                          netMinor > 0
                            ? "balance-pill is-credit tabular-currency"
                            : "balance-pill is-debit tabular-currency"
                        }
                      >
                        {formatCurrencyAmount(netMinor, expense.currency, {
                          signed: true,
                        })}
                      </span>
                    )}
                  </div>

                  {isDeleted && (
                    <button
                      type="button"
                      className="btn-secondary group-restore-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleQuickRestore(expense);
                      }}
                    >
                      <RotateCcw size={13} strokeWidth={1.75} />
                      <span>Restore</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedExpense && (
        <ExpenseDetailDrawer
          expense={selectedExpense}
          onClose={() => setSelectedExpenseId(null)}
          onEdit={(exp) => {
            setSelectedExpenseId(null);
            onEditExpense(exp);
          }}
        />
      )}
    </div>
  );
}
