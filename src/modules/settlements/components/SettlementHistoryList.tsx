import { useMemo, useState } from "react";
import { softDeleteSettlement } from "../../../database/repositories/settlementRepo";
import type {
  Friend,
  Group,
  Settlement,
  SettlementMethod,
} from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";
import type { SettlementScope } from "../transferQueue";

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

const METHOD_LABELS: Readonly<Record<SettlementMethod, string>> = {
  upi: "UPI",
  cash: "Cash",
  bank: "Bank",
  other: "Other",
};

function formatShortTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const month = MONTH_NAMES[date.getMonth()] ?? "";
  const day = date.getDate();
  return `${month} ${day}`;
}

export interface SettlementHistoryListProps {
  scope: SettlementScope;
  settlements: readonly Settlement[];
  meId: string;
  friendsById: ReadonlyMap<string, Friend>;
  groupsById: ReadonlyMap<string, Group>;
  onRefresh: () => Promise<void>;
}

export function SettlementHistoryList({
  scope,
  settlements,
  meId,
  friendsById,
  groupsById,
  onRefresh,
}: SettlementHistoryListProps) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);

  const scopedSettlements = useMemo(() => {
    const filtered = settlements.filter((s) => {
      if (s.deletedAt !== undefined) {
        return false;
      }
      if (scope.type === "group") {
        return s.groupId === scope.groupId;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (b.confirmedAt !== a.confirmedAt) {
        return b.confirmedAt - a.confirmedAt;
      }
      return b.id.localeCompare(a.id);
    });
  }, [settlements, scope]);

  const resolveName = (memberId: string): string => {
    if (memberId === meId) {
      return "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  async function handleConfirmUndo(settlementId: string): Promise<void> {
    if (deletingId !== null) {
      return;
    }

    setUndoError(null);
    setDeletingId(settlementId);
    try {
      await softDeleteSettlement(settlementId);
      setConfirmingId(null);
      await onRefresh();
    } catch (err) {
      setUndoError(
        err instanceof Error ? err.message : "Could not undo settlement.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      className="settlement-history-section"
      aria-label="Settlement History"
    >
      <div className="settlement-history-header">
        <h2 className="settlements-currency-heading">
          {`Settlement History (${scopedSettlements.length})`}
        </h2>
      </div>

      <div className="settlement-history-card">
        {scopedSettlements.length === 0 ? (
          <div className="settlement-history-empty">
            No recorded settlements yet.
          </div>
        ) : (
          scopedSettlements.map((settlement) => {
            const fromName = resolveName(settlement.fromMemberId);
            const toName = resolveName(settlement.toMemberId);
            const groupName = settlement.groupId
              ? groupsById.get(settlement.groupId)?.name
              : undefined;
            const isConfirming = confirmingId === settlement.id;
            const isDeleting = deletingId === settlement.id;

            return (
              <div key={settlement.id} className="settlement-history-row">
                <div className="settlement-history-main">
                  <div className="settlement-history-left">
                    <span className="history-date-pill tabular-currency">
                      {formatShortTimestamp(settlement.confirmedAt)}
                    </span>

                    <div className="settlement-history-meta">
                      <span className="settlement-history-title">
                        {`${fromName} paid ${toName}`}
                      </span>
                      <div className="settlement-history-pills">
                        <span className="neutral-pill">
                          {METHOD_LABELS[settlement.method]}
                        </span>
                        {settlement.upiRef && (
                          <span className="neutral-pill tabular-currency">
                            {`RRN: ${settlement.upiRef}`}
                          </span>
                        )}
                        {scope.type === "all-friends" && groupName && (
                          <span className="neutral-pill">{groupName}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="settlement-history-right">
                    <span className="settlement-history-amount tabular-currency">
                      {formatCurrencyAmount(
                        settlement.amountMinor,
                        settlement.currency,
                      )}
                    </span>

                    {!isConfirming && (
                      <button
                        type="button"
                        className="btn-undo-subtle"
                        onClick={() => {
                          setUndoError(null);
                          setConfirmingId(settlement.id);
                        }}
                        disabled={deletingId !== null}
                      >
                        Undo
                      </button>
                    )}
                  </div>
                </div>

                {isConfirming && (
                  <div className="settlement-undo-confirm">
                    <span className="settlement-undo-text">
                      Remove this settlement and restore the balance?
                    </span>
                    <div className="settlement-undo-actions">
                      <button
                        type="button"
                        className="btn-danger-solid settlement-undo-btn"
                        onClick={() => void handleConfirmUndo(settlement.id)}
                        disabled={isDeleting}
                      >
                        {isDeleting ? "Undoing..." : "Confirm Undo"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary settlement-undo-cancel"
                        onClick={() => {
                          setUndoError(null);
                          setConfirmingId(null);
                        }}
                        disabled={isDeleting}
                      >
                        Cancel
                      </button>
                    </div>
                    {undoError && (
                      <p className="upi-confirm-error" role="alert">
                        {undoError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
